function mapProofStatus(decision, proofStatus) {
  const d = String(decision || '').toLowerCase();
  if (d.includes('approved with changes') || d.includes('changes required')) {
    return 'approved with changes';
  }
  if (d.includes('approved')) return 'approved';
  if (d.includes('not approved') || d.includes('rejected') || d.includes('needs work') || d.includes('changes')) {
    return 'needs work';
  }
  if (d.includes('pending') || d.includes('awaiting')) return 'pending review';

  const s = String(proofStatus || '').toLowerCase();
  if (s === 'inprogress' || s === 'queued') return 'in review';
  if (s === 'failed' || s === 'failoncreate' || s === 'timeout') return 'error';
  if (s === 'success') return 'in review';
  return 'pending review';
}

async function fetchProofApprovals({ wfClient, versions = [], documentUrl }) {
  const proofVersions = versions.filter(
    (v) => v.proofID || v.proofStatus || v.proofDecision
  );
  if (proofVersions.length === 0) {
    return { approvals: [], warnings: [] };
  }

  const userIds = proofVersions.map((v) => v.proofedByUserID).filter(Boolean);
  const userMap = await wfClient.resolveUserNames(userIds);

  const approvals = proofVersions.map((v) => {
    const status = mapProofStatus(v.proofDecision, v.proofStatus);
    const proofOwner = v.proofedByUserID ? userMap[v.proofedByUserID]?.name : null;

    return {
      model: 'proof',
      modelLabel: 'Workfront Proof',
      versionId: v.ID,
      versionNumber: v.version || '1',
      status,
      rawDecision: v.proofDecision || null,
      rawProofStatus: v.proofStatus || null,
      proofId: v.proofID || null,
      decisionDate: v.proofStatusDate || null,
      deadlineDate: null,
      createdAt: v.entryDate || null,
      updatedAt: v.proofStatusDate || v.entryDate || null,
      isLocked: false,
      stages: [
        {
          id: v.proofStageID || `proof-${v.ID}`,
          name: 'Proof Review',
          status,
          isActive: status === 'in review' || status === 'pending review',
          isLocked: false,
          deadlineDate: null,
          decisionDate: v.proofStatusDate || null,
          participants: proofOwner
            ? [
                {
                  id: v.proofedByUserID,
                  type: 'USER',
                  name: proofOwner,
                  role: 'approver',
                  status,
                  decision: v.proofDecision || null,
                  decisionDate: v.proofStatusDate || null,
                  notifiedAt: v.entryDate || null,
                  openedAt: null,
                  activities: [],
                },
              ]
            : [],
        },
      ],
      paths: [],
      url: documentUrl,
    };
  });

  return { approvals, warnings: [] };
}

module.exports = {
  fetchProofApprovals,
  mapProofStatus,
};
