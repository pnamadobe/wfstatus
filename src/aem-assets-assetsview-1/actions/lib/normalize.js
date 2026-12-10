const STATUS_LABELS = {
  PLN: 'Planning',
  CUR: 'Current',
  CPL: 'Complete',
  APR: 'Approved',
  REJ: 'Rejected',
  ONH: 'On Hold',
  DED: 'Dead',
  IDA: 'Idea',
  REQ: 'Requested',
  SDB: 'Analysis',
  NEW: 'New',
  INP: 'In Progress',
  REV: 'Review',
  RVW: 'Review',
  XIV: 'Approval',
  CLS: 'Closed',
  RLV: 'Resolved',
  AWF: 'Awaiting Feedback',
};

function labelStatusCode(code) {
  if (!code) return null;
  return STATUS_LABELS[String(code).toUpperCase()] || code;
}

function sortVersionsDesc(versions = []) {
  return [...versions].sort((a, b) => {
    const na = Number(a.version) || 0;
    const nb = Number(b.version) || 0;
    if (nb !== na) return nb - na;
    return String(b.entryDate || '').localeCompare(String(a.entryDate || ''));
  });
}

function buildHistory({ versions = [], approvals = [] }) {
  const events = [];

  for (const v of versions) {
    if (v.entryDate) {
      events.push({
        ts: v.entryDate,
        type: 'version',
        actor: v.enteredBy?.name || null,
        event: `Version ${v.version || '1'} uploaded`,
        stage: null,
        version: v.version || '1',
        model: null,
      });
    }
  }

  for (const appr of approvals) {
    if (appr.createdAt) {
      events.push({
        ts: appr.createdAt,
        type: 'created',
        actor: null,
        event: `${appr.modelLabel} started`,
        stage: null,
        version: appr.versionNumber,
        model: appr.model,
      });
    }

    const allStages = [
      ...(appr.stages || []),
      ...((appr.paths || []).flatMap((p) => p.stages || [])),
    ];

    for (const st of allStages) {
      for (const p of st.participants || []) {
        if (p.activities && p.activities.length > 0) {
          for (const act of p.activities) {
            if (act.notifiedAt) {
              events.push({
                ts: act.notifiedAt,
                type: 'notified',
                actor: act.userName || p.name,
                event: `Notified ${p.name}`,
                stage: st.name,
                version: appr.versionNumber,
                model: appr.model,
              });
            }
            if (act.openedAt) {
              events.push({
                ts: act.openedAt,
                type: 'opened',
                actor: act.userName || p.name,
                event: `${act.userName || p.name} opened review`,
                stage: st.name,
                version: appr.versionNumber,
                model: appr.model,
              });
            }
            if (act.decision && act.decisionDate) {
              events.push({
                ts: act.decisionDate,
                type: 'decision',
                actor: act.userName || p.name,
                event: `${act.userName || p.name}: ${act.decision}`,
                decision: act.decision,
                stage: st.name,
                version: appr.versionNumber,
                model: appr.model,
              });
            }
          }
        } else if (p.decision && p.decisionDate) {
          events.push({
            ts: p.decisionDate,
            type: 'decision',
            actor: p.name,
            event: `${p.name}: ${p.decision}`,
            decision: p.decision,
            stage: st.name,
            version: appr.versionNumber,
            model: appr.model,
          });
        }
      }
    }
  }

  // Deduplicate identical ts+event entries and sort newest first
  const seen = new Set();
  return events
    .filter((e) => {
      if (!e.ts) return false;
      const key = `${e.ts}|${e.event}|${e.stage || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
}

function pickPrimaryStatus(approvals = []) {
  if (approvals.length === 0) return 'no approval';
  // Prefer document-level approvals (unified -> proof -> doc-approval) over work-item
  const priority = ['unified', 'proof', 'doc-approval', 'work-item'];
  const sorted = [...approvals].sort(
    (a, b) => priority.indexOf(a.model) - priority.indexOf(b.model)
  );
  return sorted[0].status || 'pending review';
}

function normalizeDocumentLink({ document, matchedVersions, approvals, urls }) {
  const rawVersions =
    Array.isArray(document?.versions) && document.versions.length > 0
      ? document.versions
      : matchedVersions;

  // Merge proof fields from matchedVersions into rawVersions if missing
  const matchedById = new Map((matchedVersions || []).map((v) => [v.ID, v]));
  const mergedVersions = sortVersionsDesc(
    rawVersions.map((v) => {
      const m = matchedById.get(v.ID) || {};
      return {
        id: v.ID,
        version: v.version || m.version || '1',
        fileName: v.fileName || m.fileName || document.name,
        isCurrent: document.currentVersionID ? v.ID === document.currentVersionID : true,
        entryDate: v.entryDate || m.entryDate || null,
        uploadedBy: v.enteredBy?.name || m.enteredBy?.name || null,
        proofStatus: v.proofStatus || m.proofStatus || null,
        proofDecision: v.proofDecision || m.proofDecision || null,
      };
    })
  );

  const currentVersion =
    mergedVersions.find((v) => v.isCurrent) || mergedVersions[0] || null;

  const project = document.project
    ? {
        id: document.project.ID,
        name: document.project.name,
        status: labelStatusCode(document.project.status),
        statusCode: document.project.status || null,
        owner: document.project.owner?.name || null,
        program: document.project.program?.name || null,
        portfolio: document.project.portfolio?.name || null,
        plannedCompletionDate: document.project.plannedCompletionDate || null,
        url: urls.project,
      }
    : null;

  let parent = null;
  if (document.task?.ID) {
    parent = {
      type: 'Task',
      id: document.task.ID,
      name: document.task.name,
      status: labelStatusCode(document.task.status),
      statusCode: document.task.status || null,
      assignee: document.task.assignedTo?.name || null,
      dueDate: document.task.plannedCompletionDate || null,
      url: urls.task,
    };
  } else if (document.opTask?.ID) {
    parent = {
      type: 'Issue',
      id: document.opTask.ID,
      name: document.opTask.name,
      status: labelStatusCode(document.opTask.status),
      statusCode: document.opTask.status || null,
      assignee: document.opTask.assignedTo?.name || null,
      dueDate: document.opTask.plannedCompletionDate || null,
      url: urls.issue,
    };
  }

  const history = buildHistory({
    versions: rawVersions,
    approvals,
  });

  const overallStatus = pickPrimaryStatus(approvals);
  const nextDeadline =
    approvals.find((a) => a.deadlineDate)?.deadlineDate || null;

  return {
    documentId: document.ID,
    name: document.name || currentVersion?.fileName || 'Workfront Document',
    description: document.description || null,
    currentVersionId: currentVersion?.id || document.currentVersionID || null,
    currentVersionNumber: currentVersion?.version || '1',
    overallStatus,
    deadlineDate: nextDeadline,
    url: urls.document,
    project,
    parent,
    versions: mergedVersions,
    approvals,
    history,
  };
}

module.exports = {
  normalizeDocumentLink,
  buildHistory,
  pickPrimaryStatus,
  labelStatusCode,
};
