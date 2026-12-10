const WORK_ITEM_FIELDS = [
  'ID',
  'name',
  'status',
  'approvalProcessID',
  'currentApprovalStepID',
  'approvalStartDate',
  'approvalCompletionDate',
  'approversString',
  'approverStatuses:ID',
  'approverStatuses:status',
  'approverStatuses:lastUpdateDate',
  'approverStatuses:approvedBy:name',
  'approverStatuses:stepApprover:name',
  'approverStatuses:approvalStep:ID',
  'approverStatuses:approvalStep:name',
  'approverStatuses:delegateUser:name',
  'awaitingApprovals:ID',
  'awaitingApprovals:approverID',
  'awaitingApprovals:entryDate',
].join(',');

function mapApproverStatus(code) {
  const c = String(code || '').toUpperCase();
  if (c === 'AA' || c === 'APP' || c === 'APPROVED') return 'approved';
  if (c === 'AR' || c === 'REJ' || c === 'REJECTED') return 'needs work';
  if (c === 'NA' || c === 'NOT_APPLICABLE') return 'not required';
  return 'pending review';
}

function summarizeWorkItemApproval(obj, typeLabel, url) {
  const hasApproval =
    Boolean(obj?.approvalProcessID) ||
    (Array.isArray(obj?.approverStatuses) && obj.approverStatuses.length > 0) ||
    (Array.isArray(obj?.awaitingApprovals) && obj.awaitingApprovals.length > 0);

  if (!hasApproval) return null;

  const statuses = Array.isArray(obj.approverStatuses) ? obj.approverStatuses : [];
  const stagesById = new Map();

  for (const st of statuses) {
    const stepId = st.approvalStep?.ID || 'step-1';
    const stepName = st.approvalStep?.name || `${typeLabel} Approval`;
    if (!stagesById.has(stepId)) {
      stagesById.set(stepId, {
        id: stepId,
        name: stepName,
        isActive: obj.currentApprovalStepID === stepId,
        isLocked: false,
        deadlineDate: null,
        decisionDate: null,
        participants: [],
      });
    }
    const normStatus = mapApproverStatus(st.status);
    const actor =
      st.approvedBy?.name ||
      st.delegateUser?.name ||
      st.stepApprover?.name ||
      'Approver';

    stagesById.get(stepId).participants.push({
      id: st.ID,
      type: 'USER',
      name: actor,
      role: 'approver',
      status: normStatus,
      decision: normStatus === 'pending review' || normStatus === 'not required' ? null : normStatus,
      decisionDate: normStatus === 'pending review' ? null : st.lastUpdateDate || null,
      notifiedAt: obj.approvalStartDate || null,
      openedAt: null,
      activities:
        normStatus !== 'pending review' && st.lastUpdateDate
          ? [{ userId: st.ID, userName: actor, decision: normStatus, decisionDate: st.lastUpdateDate }]
          : [],
    });
  }

  const stages = Array.from(stagesById.values()).map((stage) => {
    const pStatuses = stage.participants.map((p) => p.status);
    let stageStatus = 'pending review';
    if (pStatuses.includes('needs work')) stageStatus = 'needs work';
    else if (pStatuses.includes('pending review')) stageStatus = stage.isActive ? 'in review' : 'pending review';
    else if (pStatuses.some((s) => s === 'approved')) stageStatus = 'approved';

    const dates = stage.participants.map((p) => p.decisionDate).filter(Boolean).sort();
    return {
      ...stage,
      status: stageStatus,
      decisionDate: dates[dates.length - 1] || null,
    };
  });

  const allStageStatuses = stages.map((s) => s.status);
  let overallStatus = 'pending review';
  if (obj.approvalCompletionDate && !allStageStatuses.includes('needs work')) {
    overallStatus = 'approved';
  } else if (allStageStatuses.includes('needs work')) {
    overallStatus = 'needs work';
  } else if (allStageStatuses.includes('in review') || obj.currentApprovalStepID) {
    overallStatus = 'in review';
  } else if (allStageStatuses.length > 0 && allStageStatuses.every((s) => s === 'approved')) {
    overallStatus = 'approved';
  }

  return {
    model: 'work-item',
    modelLabel: `${typeLabel} Approval`,
    workItemType: typeLabel,
    workItemName: obj.name || typeLabel,
    versionId: null,
    versionNumber: null,
    status: overallStatus,
    decisionDate: obj.approvalCompletionDate || null,
    deadlineDate: null,
    createdAt: obj.approvalStartDate || null,
    updatedAt: obj.approvalCompletionDate || obj.approvalStartDate || null,
    isLocked: false,
    stages,
    paths: [],
    url,
  };
}

async function fetchWorkItemApprovals({ wfClient, document, urls }) {
  const targets = [];
  if (document?.task?.ID) {
    targets.push({ objCode: 'task', id: document.task.ID, label: 'Task', url: urls.task });
  }
  if (document?.opTask?.ID) {
    targets.push({ objCode: 'optask', id: document.opTask.ID, label: 'Issue', url: urls.issue });
  }
  if (document?.project?.ID) {
    targets.push({ objCode: 'proj', id: document.project.ID, label: 'Project', url: urls.project });
  }
  if (targets.length === 0) {
    return { approvals: [], warnings: [] };
  }

  const results = await Promise.all(
    targets.map(async (t) => {
      try {
        const res = await wfClient.attaskGet(`/${t.objCode}/${encodeURIComponent(t.id)}`, {
          fields: WORK_ITEM_FIELDS,
        });
        if (!res.ok || !res.data?.data) return null;
        return summarizeWorkItemApproval(res.data.data, t.label, t.url);
      } catch (e) {
        return null;
      }
    })
  );

  return {
    approvals: results.filter(Boolean),
    warnings: [],
  };
}

module.exports = {
  fetchWorkItemApprovals,
  summarizeWorkItemApproval,
};
