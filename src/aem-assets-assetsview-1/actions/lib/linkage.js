const DOCV_FIELDS = [
  'ID',
  'fileName',
  'version',
  'entryDate',
  'enteredBy:name',
  'externalStorageID',
  'documentProviderID',
  'esmVersionID',
  'proofID',
  'proofStatus',
  'proofDecision',
  'proofStatusDate',
  'proofStageID',
  'activeProofStages',
  'proofedByUserID',
  'docStatus',
  'isProofAutomated',
  'document:ID',
  'document:name',
  'document:description',
  'document:currentVersionID',
  'document:project:ID',
  'document:project:name',
  'document:project:status',
  'document:project:plannedCompletionDate',
  'document:project:owner:name',
  'document:project:program:name',
  'document:project:portfolio:name',
  'document:task:ID',
  'document:task:name',
  'document:task:status',
  'document:task:plannedCompletionDate',
  'document:task:assignedTo:name',
  'document:opTask:ID',
  'document:opTask:name',
  'document:opTask:status',
  'document:opTask:plannedCompletionDate',
  'document:opTask:assignedTo:name',
  'document:approvals:*',
  'document:awaitingApprovals:*',
  'document:versions:ID',
  'document:versions:version',
  'document:versions:fileName',
  'document:versions:entryDate',
  'document:versions:enteredBy:name',
  'document:versions:proofID',
  'document:versions:proofStatus',
  'document:versions:proofDecision',
  'document:versions:proofStatusDate',
  'document:versions:proofedByUserID',
  'document:versions:docStatus',
  'document:versions:externalStorageID',
].join(',');

function buildExternalStorageId(aemHost, canonicalAssetId) {
  if (!aemHost || !canonicalAssetId) return '';
  const hostOnly = aemHost.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return `urn:workfront:documents:aem:${hostOnly}:${encodeURIComponent(canonicalAssetId)}`;
}

async function fetchAemWorkfrontHint({ aemHost, canonicalId, userToken, fetchImpl = fetch }) {
  if (!aemHost || !canonicalId || !userToken) return null;
  const url = `${aemHost.replace(/\/+$/, '')}/adobe/assets/${encodeURIComponent(canonicalId)}/metadata`;
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${userToken}`, Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const body = await res.json();
    const am = body?.assetMetadata || {};
    const rm = body?.repositoryMetadata || {};
    const projectId = am['workfront:projectId'] || null;
    const projectName = am['workfront:projectName'] || null;
    const programName = am['workfront:programName'] || null;
    const portfolioName = am['workfront:portfolioName'] || null;
    const documentDescription = am['workfront:documentDescription'] || null;
    const fileName = rm['repo:name'] || null;
    if (!projectId && !projectName) return null;
    return {
      projectId,
      projectName,
      programName,
      portfolioName,
      documentDescription,
      fileName,
    };
  } catch (e) {
    return null;
  }
}

function groupVersionsByDocument(docvRows = []) {
  const byDoc = new Map();
  for (const row of docvRows) {
    const doc = row.document;
    const docId = doc?.ID || row.documentID || row.ID;
    if (!byDoc.has(docId)) {
      byDoc.set(docId, {
        document: doc || { ID: docId, name: row.fileName, currentVersionID: row.ID },
        matchedVersions: [],
      });
    }
    byDoc.get(docId).matchedVersions.push(row);
  }
  return Array.from(byDoc.values());
}

/**
 * Resolves an AEM asset to all linked Workfront documents & versions.
 * Strategy:
 *  1. Exact externalStorageID match on DOCV
 *  2. Case-insensitive contains match on the asset UUID (handles host/encoding differences)
 *  3. AEM metadata fallback: if asset has workfront:projectId, search DOCV in that project by filename
 */
async function findWorkfrontLinks({
  wfClient,
  asset,
  aemHost,
  userToken,
  fetchImpl = fetch,
}) {
  const warnings = [];
  let docvRows = [];
  let matchMethod = null;
  let aemHint = null;

  // 1. Exact externalStorageID match
  const exactExtId = buildExternalStorageId(aemHost, asset.canonicalId);
  if (exactExtId) {
    const res = await wfClient.attaskGet('/docv/search', {
      externalStorageID: exactExtId,
      fields: DOCV_FIELDS,
      $$LIMIT: 50,
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: res.data?.error?.message || `Workfront lookup failed (HTTP ${res.status})`,
        links: [],
        warnings,
        aemHint: null,
        matchMethod: null,
      };
    }
    if (Array.isArray(res.data?.data) && res.data.data.length > 0) {
      docvRows = res.data.data;
      matchMethod = 'exact-externalStorageID';
    }
  }

  // 2. UUID cicontains fallback
  if (docvRows.length === 0 && asset.uuid) {
    const res = await wfClient.attaskGet('/docv/search', {
      externalStorageID: asset.uuid,
      externalStorageID_Mod: 'cicontains',
      fields: DOCV_FIELDS,
      $$LIMIT: 50,
    });
    if (res.ok && Array.isArray(res.data?.data) && res.data.data.length > 0) {
      docvRows = res.data.data;
      matchMethod = 'uuid-cicontains';
    }
  }

  // 3. AEM metadata fallback (e.g., WF-native document pushed via "Send to AEM")
  if (docvRows.length === 0) {
    aemHint = await fetchAemWorkfrontHint({
      aemHost,
      canonicalId: asset.canonicalId,
      userToken,
      fetchImpl,
    });
    const baseName = (aemHint?.fileName || asset.fileName || '').replace(/\.[^.]+$/, '');
    if (aemHint?.projectId && baseName) {
      const res = await wfClient.attaskGet('/docv/search', {
        'document:projectID': aemHint.projectId,
        fileName: baseName,
        fileName_Mod: 'cicontains',
        fields: DOCV_FIELDS,
        $$LIMIT: 25,
      });
      if (res.ok && Array.isArray(res.data?.data) && res.data.data.length > 0) {
        docvRows = res.data.data;
        matchMethod = 'aem-metadata-project-filename';
        warnings.push(
          'Matched by Workfront project metadata and filename (no direct externalStorageID link).'
        );
      }
    }
  }

  const grouped = groupVersionsByDocument(docvRows);
  if (grouped.length > 1) {
    warnings.push(`This asset is linked to ${grouped.length} Workfront documents.`);
  }

  return {
    ok: true,
    status: 200,
    links: grouped,
    warnings,
    aemHint,
    matchMethod,
  };
}

module.exports = {
  DOCV_FIELDS,
  buildExternalStorageId,
  findWorkfrontLinks,
};
