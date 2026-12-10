const AEM_HOST_RE = /^https:\/\/author-[a-z0-9-]+\.adobeaemcloud\.com$/i;
const WF_HOST_RE = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.workfront\.com$/i;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function normalizeOrigin(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function validateAemHost(candidate, fallback) {
  const url = normalizeOrigin(candidate || fallback);
  if (!url) return '';
  if (!AEM_HOST_RE.test(url)) {
    throw createHttpError(400, 'Invalid AEM author host.');
  }
  return url;
}

function validateWfHost(candidate) {
  const url = normalizeOrigin(candidate);
  if (!url || !WF_HOST_RE.test(url)) {
    throw createHttpError(500, 'Workfront host is not configured or invalid.');
  }
  return url;
}

function extractBearerToken(params) {
  const headers = params.__ow_headers || {};
  const auth = headers.authorization || headers.Authorization || '';
  const match = String(auth).match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function extractImsOrg(params) {
  const headers = params.__ow_headers || {};
  return String(
    headers['x-gw-ims-org-id'] ||
      headers['X-Gw-Ims-Org-Id'] ||
      params.imsOrg ||
      ''
  ).trim();
}

function assertExpectedOrg(callerOrg, expectedOrg) {
  if (!expectedOrg) return;
  if (!callerOrg || callerOrg.toLowerCase() !== String(expectedOrg).trim().toLowerCase()) {
    throw createHttpError(403, 'Caller IMS Org is not authorized for this extension.');
  }
}

function parseAssetIdentity(assetId, assetPath) {
  const rawId = String(assetId || '').trim();
  const rawPath = String(assetPath || '').trim();
  const uuidMatch = rawId.match(UUID_RE);
  const uuid = uuidMatch ? uuidMatch[0].toLowerCase() : '';
  const canonicalId = uuid
    ? `urn:aaid:aem:${uuid}`
    : rawId.startsWith('urn:aaid:aem:')
    ? rawId
    : '';
  const fileName = rawPath ? rawPath.split('/').pop() : '';
  return {
    rawId,
    uuid,
    canonicalId,
    assetPath: rawPath,
    fileName,
  };
}

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function safeErrorMessage(err) {
  if (!err) return 'Unexpected error';
  const msg = String(err.message || err);
  return msg
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer <redacted>')
    .slice(0, 300);
}

module.exports = {
  normalizeOrigin,
  validateAemHost,
  validateWfHost,
  extractBearerToken,
  extractImsOrg,
  assertExpectedOrg,
  parseAssetIdentity,
  createHttpError,
  safeErrorMessage,
};
