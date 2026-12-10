const {
  validateAemHost,
  validateWfHost,
  extractBearerToken,
  extractImsOrg,
  assertExpectedOrg,
  parseAssetIdentity,
  safeErrorMessage,
} = require('../lib/security');
const { createAuthProvider } = require('../lib/auth');
const { createWorkfrontClient } = require('../lib/workfront-client');
const { findWorkfrontLinks } = require('../lib/linkage');
const { fetchUnifiedApprovals } = require('../lib/providers/unified');
const { fetchProofApprovals } = require('../lib/providers/proof');
const { fetchLegacyDocApprovals } = require('../lib/providers/docApproval');
const { fetchWorkItemApprovals } = require('../lib/providers/workItem');
const { normalizeDocumentLink } = require('../lib/normalize');

function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body,
  };
}

async function main(params, { fetchImpl = fetch } = {}) {
  try {
    const userToken = extractBearerToken(params);
    const callerOrg = extractImsOrg(params);

    if (!userToken && !(params.WF_CLIENT_ID && params.WF_CLIENT_SECRET)) {
      return jsonResponse(401, { error: 'Missing Authorization Bearer token.' });
    }

    assertExpectedOrg(callerOrg, params.EXPECTED_IMS_ORG);

    const wfHost = validateWfHost(params.WF_HOST);
    const aemHost = validateAemHost(params.aemHost, params.AEM_HOST);
    const asset = parseAssetIdentity(params.assetId, params.assetPath);

    if (!asset.canonicalId && !asset.uuid && !asset.assetPath) {
      return jsonResponse(400, { error: 'Missing assetId or assetPath.' });
    }

    const authProvider = createAuthProvider({
      userToken,
      callerApiKey: params.apiKey || params.__ow_headers?.['x-api-key'] || '',
      wfApiKey: params.WF_API_KEY || '',
      wfClientId: params.WF_CLIENT_ID || '',
      wfClientSecret: params.WF_CLIENT_SECRET || '',
      fetchImpl,
    });

    const wfClient = createWorkfrontClient({
      wfHost,
      wfSubdomain: params.WF_SUBDOMAIN || '',
      wfExperienceBase: params.WF_EXPERIENCE_BASE || '',
      apiVersion: params.WF_API_VERSION || 'v22.0',
      authProvider,
      fetchImpl,
    });

    const linkage = await findWorkfrontLinks({
      wfClient,
      asset,
      aemHost,
      userToken,
      fetchImpl,
    });

    if (!linkage.ok) {
      const code = linkage.status === 401 || linkage.status === 403 ? linkage.status : 502;
      return jsonResponse(code, {
        error: linkage.error || 'Could not reach Workfront.',
        authMode: wfClient.getActiveAuthMode(),
      });
    }

    const warnings = [...linkage.warnings];

    if (linkage.links.length === 0) {
      return jsonResponse(200, {
        linked: false,
        asset: { id: asset.canonicalId || asset.rawId, path: asset.assetPath },
        wfHost,
        authMode: wfClient.getActiveAuthMode(),
        matchMethod: null,
        aemHint: linkage.aemHint || null,
        links: [],
        warnings,
        fetchedAt: new Date().toISOString(),
      });
    }

    // Fetch all 4 approval providers for each linked Workfront document in parallel
    const normalizedLinks = await Promise.all(
      linkage.links.map(async ({ document, matchedVersions }) => {
        const allVersions =
          Array.isArray(document.versions) && document.versions.length > 0
            ? document.versions
            : matchedVersions;

        const currentVersionId =
          document.currentVersionID || matchedVersions[0]?.ID || allVersions[0]?.ID;

        const urls = wfClient.buildLinks({
          documentId: document.ID,
          versionId: currentVersionId,
          projectId: document.project?.ID,
          taskId: document.task?.ID,
          issueId: document.opTask?.ID,
        });

        const [unifiedRes, proofRes, docApprRes, workItemRes] = await Promise.all([
          fetchUnifiedApprovals({
            wfClient,
            versions: allVersions,
            documentUrl: urls.document,
          }),
          fetchProofApprovals({
            wfClient,
            versions: allVersions,
            documentUrl: urls.document,
          }),
          fetchLegacyDocApprovals({
            wfClient,
            document,
            currentVersionId,
            documentUrl: urls.document,
          }),
          fetchWorkItemApprovals({
            wfClient,
            document,
            urls,
          }),
        ]);

        warnings.push(
          ...unifiedRes.warnings,
          ...proofRes.warnings,
          ...docApprRes.warnings,
          ...workItemRes.warnings
        );

        const approvals = [
          ...unifiedRes.approvals,
          ...proofRes.approvals,
          ...docApprRes.approvals,
          ...workItemRes.approvals,
        ];

        return normalizeDocumentLink({
          document,
          matchedVersions,
          approvals,
          urls,
        });
      })
    );

    // Sort links: those with approvals first, then newest version upload
    normalizedLinks.sort((a, b) => {
      const aHas = a.approvals.length > 0 ? 1 : 0;
      const bHas = b.approvals.length > 0 ? 1 : 0;
      if (bHas !== aHas) return bHas - aHas;
      const aTs = a.history[0]?.ts || '';
      const bTs = b.history[0]?.ts || '';
      return String(bTs).localeCompare(String(aTs));
    });

    return jsonResponse(200, {
      linked: true,
      asset: { id: asset.canonicalId || asset.rawId, path: asset.assetPath },
      wfHost,
      authMode: wfClient.getActiveAuthMode(),
      matchMethod: linkage.matchMethod,
      links: normalizedLinks,
      warnings: Array.from(new Set(warnings)),
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return jsonResponse(statusCode, { error: safeErrorMessage(err) });
  }
}

exports.main = main;
