const IMS_TOKEN_URL = 'https://ims-na1.adobelogin.com/ims/token/v3';
const DEFAULT_S2S_SCOPES =
  'openid,AdobeID,additional_info.projectedProductContext,session,read_organizations,additional_info.roles,profile';

let cachedS2SToken = null;
let cachedS2SExpiry = 0;

function clearS2SCache() {
  cachedS2SToken = null;
  cachedS2SExpiry = 0;
}

async function fetchS2SToken({ clientId, clientSecret, scopes, fetchImpl = fetch }) {
  const now = Date.now();
  if (cachedS2SToken && now < cachedS2SExpiry - 300_000) {
    return cachedS2SToken;
  }
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    scope: scopes || DEFAULT_S2S_SCOPES,
  });
  const res = await fetchImpl(IMS_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`IMS S2S token exchange failed (HTTP ${res.status})`);
  }
  const ttlMs = (Number(data.expires_in) || 3600) * 1000;
  cachedS2SToken = data.access_token;
  cachedS2SExpiry = now + ttlMs;
  return cachedS2SToken;
}

/**
 * AuthProvider encapsulates user-token passthrough (S1) with optional
 * OAuth Server-to-Server fallback when configured.
 */
function createAuthProvider({
  userToken,
  callerApiKey,
  wfApiKey,
  wfClientId,
  wfClientSecret,
  wfScopes,
  fetchImpl = fetch,
}) {
  const hasS2S = Boolean(wfClientId && wfClientSecret);

  return {
    hasS2S,

    async getToken({ preferS2S = false } = {}) {
      if (preferS2S && hasS2S) {
        const token = await fetchS2SToken({
          clientId: wfClientId,
          clientSecret: wfClientSecret,
          scopes: wfScopes,
          fetchImpl,
        });
        return { token, mode: 's2s' };
      }
      if (userToken) {
        return { token: userToken, mode: 'user-passthrough' };
      }
      if (hasS2S) {
        const token = await fetchS2SToken({
          clientId: wfClientId,
          clientSecret: wfClientSecret,
          scopes: wfScopes,
          fetchImpl,
        });
        return { token, mode: 's2s' };
      }
      throw new Error('No IMS access token available for Workfront request.');
    },

    getUnifiedApiKey(mode) {
      if (mode === 's2s' && wfClientId) return wfClientId;
      return wfApiKey || wfClientId || callerApiKey || '';
    },
  };
}

module.exports = {
  createAuthProvider,
  clearS2SCache,
};
