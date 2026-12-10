function mapDocApprovalStatus(code) {
  const c = String(code || '').toUpperCase();
  if (c === 'AA' || c === 'APP' || c === 'APPROVED') return 'approved';
  if (c === 'AWC' || c === 'APPROVED_WITH_CHANGES') return 'approved with changes';
  if (c === 'AR' || c === 'REJ' || c === 'REJECTED') return 'needs work';
  if (c === 'NEW' || c === 'PEN' || c === 'PENDING') return 'pending review';
  return 'pending review';
}

function rollupStatuses(statuses) {
  if (statuses.includes('needs work')) return 'needs work';
  if (statuses.includes('pending review') || statuses.includes('in review')) return 'pending review';
  if (statuses.includes('approved with changes')) return 'approved with changes';
  if (statuses.every((s) => s === 'approved')) return 'approved';
  return 'pending review';
}

async function fetchLegacyDocApprovals({ wfClient, document, currentVersionId, documentUrl }) {
  const rawApprovals = Array.isArray(document?.approvals) ? document.approvals : [];
  if (rawApprovals.length === 0) {
    return { approvals: [], warnings: [] };
  }

  const userIds = [];
  for (const a of rawApprovals) {
    if (a.approverID) userIds.push(a.approverID);
    if (a.requestorID) userIds.push(a.requestorID);
  }
  const userMap = await wfClient.resolveUserNames(userIds);

  const participants = rawApprovals.map((a) => {
    const status = mapDocApprovalStatus(a.status);
    return {
      id: a.approverID || a.ID,
      type: 'USER',
      name: (a.approverID && userMap[a.approverID]?.name) || 'Approver',
      role: 'approver',
      status,
      decision: status === 'pending review' ? null : status,
      decisionDate: a.approvalDate || null,
      notifiedAt: a.requestDate || null,
      openedAt: null,
      requestedBy: (a.requestorID && userMap[a.requestorID]?.name) || null,
      activities: [
        ...(a.requestDate
          ? [{ userId: a.requestorID, userName: userMap[a.requestorID]?.name || 'Requester', notifiedAt: a.requestDate }]
          : []),
        ...(a.approvalDate
          ? [
              {
                userId: a.approverID,
                userName: userMap[a.approverID]?.name || 'Approver',
                decision: status,
                decisionDate: a.approvalDate,
              },
            ]
          : []),
      ],
    };
  });

  const overallStatus = rollupStatuses(participants.map((p) => p.status));
  const decisionDates = participants.map((p) => p.decisionDate).filter(Boolean).sort();
  const requestDates = participants.map((p) => p.notifiedAt).filter(Boolean).sort();

  return {
    approvals: [
      {
        model: 'doc-approval',
        modelLabel: 'Document Approval (Legacy)',
        versionId: currentVersionId || null,
        versionNumber: null,
        status: overallStatus,
        decisionDate: decisionDates[decisionDates.length - 1] || null,
        deadlineDate: null,
        createdAt: requestDates[0] || null,
        updatedAt: decisionDates[decisionDates.length - 1] || requestDates[0] || null,
        isLocked: false,
        stages: [
          {
            id: `docapl-${document.ID}`,
            name: 'Document Approval',
            status: overallStatus,
            isActive: overallStatus === 'pending review',
            isLocked: false,
            deadlineDate: null,
            decisionDate: decisionDates[decisionDates.length - 1] || null,
            participants,
          },
        ],
        paths: [],
        url: documentUrl,
      },
    ],
    warnings: [],
  };
}

module.exports = {
  fetchLegacyDocApprovals,
  mapDocApprovalStatus,
};
