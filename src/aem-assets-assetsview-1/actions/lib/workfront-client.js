const crypto = require('crypto');

async function fetchWithTimeout(url, options, timeoutMs, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithRetry(url, options, { timeoutMs = 10000, retries = 1, fetchImpl = fetch } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchWithTimeout(url, options, timeoutMs, fetchImpl);
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch (e) {
        data = { raw: text.slice(0, 300) };
      }
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }
  throw lastErr || new Error('Workfront request failed');
}

function deriveSubdomain(wfHost, explicitSubdomain) {
  if (explicitSubdomain && String(explicitSubdomain).trim()) {
    return String(explicitSubdomain).trim();
  }
  try {
    const hostname = new URL(wfHost).hostname;
    return hostname.split('.')[0] || '';
  } catch (e) {
    return '';
  }
}

function deriveLane(wfHost, explicitLane) {
  if (explicitLane && String(explicitLane).trim()) {
    return String(explicitLane).trim();
  }
  try {
    const parts = new URL(wfHost).hostname.split('.');
    // e.g. myorg.testdrive.workfront.com -> testdrive ; myorg.my.workfront.com -> prod
    const env = (parts[1] || '').toLowerCase();
    if (env === 'my' || env === 'workfront') return 'prod';
    return env || 'prod';
  } catch (e) {
    return 'prod';
  }
}

function createWorkfrontClient({
  wfHost,
  wfSubdomain,
  wfLane,
  wfExperienceBase,
  apiVersion = 'v22.0',
  authProvider,
  fetchImpl = fetch,
}) {
  const baseApi = `${wfHost.replace(/\/+$/, '')}/attask/api/${apiVersion}`;
  const subdomain = deriveSubdomain(wfHost, wfSubdomain);
  const lane = deriveLane(wfHost, wfLane);
  const userNameCache = new Map();
  const teamNameCache = new Map();
  let activeAuthMode = null;
  let currentWfUser = null;

  async function attaskGet(path, query = {}) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') {
        qs.set(k, String(v));
      }
    }
    const url = `${baseApi}${path}${qs.toString() ? `?${qs.toString()}` : ''}`;

    let { token, mode } = await authProvider.getToken();
    let res = await fetchJsonWithRetry(
      url,
      { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
      { fetchImpl }
    );

    if ((res.status === 401 || res.status === 403) && mode === 'user-passthrough' && authProvider.hasS2S) {
      ({ token, mode } = await authProvider.getToken({ preferS2S: true }));
      res = await fetchJsonWithRetry(
        url,
        { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
        { fetchImpl }
      );
    }

    activeAuthMode = mode;
    return { ...res, authMode: mode };
  }

  async function getCurrentWfUser() {
    if (currentWfUser !== null) return currentWfUser;
    try {
      const res = await attaskGet('/user/search', {
        ID: '$$USER.ID',
        fields: 'ID,customerID',
        $$LIMIT: 1,
      });
      if (res.ok && Array.isArray(res.data?.data) && res.data.data[0]) {
        currentWfUser = {
          id: res.data.data[0].ID,
          customerId: res.data.data[0].customerID || null,
        };
        return currentWfUser;
      }
    } catch (e) {
      // ignore
    }
    currentWfUser = {};
    return currentWfUser;
  }

  async function unifiedGet(assetType, assetId) {
    // Direct instance path works across all Workfront lanes (my, preview, testdrive)
    const url = `${wfHost.replace(/\/+$/, '')}/unified-approvals-connector/api/v1/approvals/${encodeURIComponent(assetType)}/${encodeURIComponent(assetId)}`;

    // Per the Unified Approvals OpenAPI spec, the connector requires a technical account (S2S) token.
    const preferS2S = authProvider.hasS2S;
    const { token, mode } = await authProvider.getToken({ preferS2S });
    const apiKey = authProvider.getUnifiedApiKey(mode);
    if (!apiKey) {
      return { ok: false, status: 403, data: { message: 'Missing Workfront API key' }, authMode: mode };
    }

    const wfUser = await getCurrentWfUser();
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'x-api-key': apiKey,
      'x-gw-subdomain': subdomain,
      'wf-lane': lane,
      'x-request-id': crypto.randomUUID(),
    };
    if (wfUser?.id) headers['wf-userid'] = wfUser.id;
    if (wfUser?.customerId) headers['wf-customerid'] = wfUser.customerId;

    const res = await fetchJsonWithRetry(
      url,
      { method: 'GET', headers },
      { fetchImpl, retries: 0 }
    );
    return { ...res, authMode: mode };
  }

  async function resolveUserNames(ids = []) {
    const missing = Array.from(new Set(ids.filter((id) => id && !userNameCache.has(id))));
    if (missing.length > 0) {
      // Workfront GUIDs are 32-char hex; IMS IDs contain '@'. Query GUIDs in batch.
      const wfGuids = missing.filter((id) => /^[0-9a-f]{32}$/i.test(id));
      if (wfGuids.length > 0) {
        const res = await attaskGet('/user/search', {
          ID: wfGuids.join(','),
          ID_Mod: 'in',
          fields: 'ID,name,title',
          $$LIMIT: Math.min(wfGuids.length, 100),
        });
        if (res.ok && Array.isArray(res.data?.data)) {
          for (const u of res.data.data) {
            userNameCache.set(u.ID, { name: u.name, title: u.title || null });
          }
        }
      }
    }
    const out = {};
    for (const id of ids) {
      if (id && userNameCache.has(id)) out[id] = userNameCache.get(id);
    }
    return out;
  }

  async function resolveTeamNames(ids = []) {
    const missing = Array.from(new Set(ids.filter((id) => id && !teamNameCache.has(id))));
    if (missing.length > 0) {
      const wfGuids = missing.filter((id) => /^[0-9a-f]{32}$/i.test(id));
      if (wfGuids.length > 0) {
        const res = await attaskGet('/team/search', {
          ID: wfGuids.join(','),
          ID_Mod: 'in',
          fields: 'ID,name',
          $$LIMIT: Math.min(wfGuids.length, 100),
        });
        if (res.ok && Array.isArray(res.data?.data)) {
          for (const team of res.data.data) {
            teamNameCache.set(team.ID, { name: team.name });
          }
        }
      }
    }
    const out = {};
    for (const id of ids) {
      if (id && teamNameCache.has(id)) out[id] = teamNameCache.get(id);
    }
    return out;
  }

  function buildLinks({ documentId, versionId, projectId, taskId, issueId }) {
    const origin = (wfExperienceBase && String(wfExperienceBase).trim().replace(/\/+$/, '')) || wfHost.replace(/\/+$/, '');
    return {
      document:
        documentId && versionId
          ? `${origin}/document/${documentId}/${versionId}/approvals`
          : documentId
          ? `${origin}/document/${documentId}/details`
          : null,
      project: projectId ? `${origin}/project/${projectId}/overview` : null,
      task: taskId ? `${origin}/task/${taskId}/overview` : null,
      issue: issueId ? `${origin}/issue/${issueId}/overview` : null,
    };
  }

  return {
    wfHost: wfHost.replace(/\/+$/, ''),
    subdomain,
    getActiveAuthMode: () => activeAuthMode,
    attaskGet,
    unifiedGet,
    resolveUserNames,
    resolveTeamNames,
    buildLinks,
  };
}

module.exports = {
  createWorkfrontClient,
  deriveSubdomain,
};
