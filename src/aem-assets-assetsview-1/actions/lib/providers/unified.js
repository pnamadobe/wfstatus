function normalizeStage(stage, userMap, teamMap) {
  const participants = (stage.participants || []).map((p) => {
    const meta = p.participantMetadata || {};
    const wfMeta = p.wfMetadata || {};
    const resolved =
      p.participantType === 'TEAMOB'
        ? teamMap[p.participantId]
        : userMap[p.participantId];
    const name =
      wfMeta.name ||
      meta.name ||
      meta.displayName ||
      resolved?.name ||
      (p.participantType === 'TEAMOB' ? 'Team' : 'Participant');

    const activities = Array.isArray(p.activities) ? p.activities : [];
    const decisionActivity = [...activities].reverse().find((a) => a.decision) || {};
    const openedActivity = activities.find((a) => a.openedAt) || {};
    const notifiedActivity = activities.find((a) => a.notifiedAt) || {};

    return {
      id: p.participantId,
      type: p.participantType || 'USER',
      name,
      role: p.participantRole || 'approver',
      status: p.status || 'not started',
      decision: decisionActivity.decision || null,
      decisionDate: p.decisionDate || decisionActivity.decisionDate || null,
      notifiedAt: notifiedActivity.notifiedAt || null,
      openedAt: openedActivity.openedAt || null,
      activities: activities.map((a) => ({
        userId: a.userId,
        userName: userMap[a.userId]?.name || name,
        decision: a.decision || null,
        decisionDate: a.decisionDate || null,
        openedAt: a.openedAt || null,
        notifiedAt: a.notifiedAt || null,
      })),
    };
  });

  return {
    id: stage.stageId || stage.id || stage.name || 'stage',
    name: stage.name || 'Approval Stage',
    status: stage.status || 'not started',
    isActive: Boolean(stage.isActive),
    isLocked: Boolean(stage.isLocked),
    deadlineDate: stage.deadlineDate || null,
    decisionDate: stage.decisionDate || null,
    customMessage: stage.customMessage || null,
    participants,
  };
}

async function fetchUnifiedApprovals({ wfClient, versions = [], documentUrl }) {
  const approvals = [];
  const warnings = [];
  let authWarningAdded = false;

  // Query up to the 5 most recent versions to stay well within timeout
  const targetVersions = versions.slice(0, 5);
  const responses = await Promise.all(
    targetVersions.map(async (v) => {
      try {
        const res = await wfClient.unifiedGet('DOCV', v.ID);
        return { version: v, res };
      } catch (err) {
        return { version: v, error: err };
      }
    })
  );

  // Collect participant IDs to resolve names in one batch
  const userIds = [];
  const teamIds = [];
  const validRecords = [];

  for (const item of responses) {
    if (item.error) {
      warnings.push(`Unified Approvals request failed for v${item.version.version || '?'}.`);
      continue;
    }
    const { res, version } = item;
    if (res.status === 404) {
      continue; // No unified approval on this version
    }
    if (res.status === 401 || res.status === 403) {
      if (!authWarningAdded) {
        warnings.push(
          'Unified Approvals API returned HTTP ' +
            res.status +
            ' (configure a Workfront Developer Console API key / S2S credential to enable Unified Approvals).'
        );
        authWarningAdded = true;
      }
      continue;
    }
    if (!res.ok || !res.data) {
      warnings.push(`Unified Approvals API returned HTTP ${res.status}.`);
      continue;
    }

    // Direct connector returns 200 with { isApprovalActive: true } and no approvalGuid/stages when no approval exists
    const hasApproval =
      Boolean(res.data.approvalGuid) ||
      Boolean(res.data.status) ||
      (Array.isArray(res.data.stages) && res.data.stages.length > 0) ||
      (Array.isArray(res.data.paths) && res.data.paths.length > 0);
    if (!hasApproval) {
      continue;
    }

    validRecords.push({ version, raw: res.data });
    const allStages = [
      ...(res.data.stages || []),
      ...((res.data.paths || []).flatMap((p) => p.stages || [])),
    ];
    for (const s of allStages) {
      for (const p of s.participants || []) {
        if (p.participantType === 'TEAMOB') teamIds.push(p.participantId);
        else userIds.push(p.participantId);
        for (const a of p.activities || []) {
          if (a.userId) userIds.push(a.userId);
        }
      }
    }
  }

  const [userMap, teamMap] = await Promise.all([
    wfClient.resolveUserNames(userIds),
    wfClient.resolveTeamNames(teamIds),
  ]);

  for (const { version, raw } of validRecords) {
    const stages = (raw.stages || []).map((s) => normalizeStage(s, userMap, teamMap));
    const paths = (raw.paths || []).map((path) => ({
      id: path.pathId || path.name,
      name: path.name || 'Path',
      status: path.status || 'not started',
      stages: (path.stages || []).map((s) => normalizeStage(s, userMap, teamMap)),
    }));

    // Derive earliest upcoming deadline across active stages
    const flatStages = stages.length > 0 ? stages : paths.flatMap((p) => p.stages);
    const activeDeadline =
      flatStages.find((s) => s.isActive && s.deadlineDate)?.deadlineDate ||
      flatStages.find((s) => s.deadlineDate)?.deadlineDate ||
      null;

    approvals.push({
      model: 'unified',
      modelLabel: 'Unified Approval',
      versionId: version.ID,
      versionNumber: version.version || '1',
      status: raw.status || 'pending review',
      decisionDate: raw.decisionDate || null,
      deadlineDate: activeDeadline,
      createdAt: raw.createdAt || null,
      updatedAt: raw.updatedAt || null,
      isLocked: Boolean(raw.isLocked),
      stages,
      paths,
      url: documentUrl,
    });
  }

  return { approvals, warnings };
}

module.exports = {
  fetchUnifiedApprovals,
};
