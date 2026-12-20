const validTimestamp = (value) =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value));

export const buildDecisionActivity = (decisions, alerts, drafts) => {
  const events = [];
  const addEvent = (event) => {
    if (validTimestamp(event.timestamp)) events.push(event);
  };

  for (const decision of Array.isArray(decisions) ? decisions : []) {
    if (!decision || typeof decision.id !== 'string') continue;
    addEvent({
      id: `${decision.id}:created`,
      decisionId: decision.id,
      title: decision.title || 'Decision',
      type: 'decision_created',
      label: 'Decision recorded',
      timestamp: decision.createdAt,
    });
    if (decision.revisedAt) {
      addEvent({
        id: `${decision.id}:revised`,
        decisionId: decision.id,
        title: decision.title || 'Decision',
        type: 'decision_revised',
        label: 'Decision revision applied',
        timestamp: decision.revisedAt,
      });
    }
  }

  for (const draft of Array.isArray(drafts) ? drafts : []) {
    if (!draft || typeof draft.id !== 'string') continue;
    addEvent({
      id: `${draft.id}:requested`,
      decisionId: draft.id,
      title: draft.decisionTitle || 'Decision revision',
      type: 'approval_requested',
      label: 'Approval requested',
      timestamp: draft.createdAt,
    });
    if (draft.status === 'approved' || draft.status === 'rejected') {
      addEvent({
        id: `${draft.id}:${draft.status}`,
        decisionId: draft.id,
        title: draft.decisionTitle || 'Decision revision',
        type: draft.status,
        label: draft.status === 'approved' ? 'Revision approved' : 'Revision rejected',
        timestamp: draft.resolvedAt,
      });
    }
  }

  for (const alert of Array.isArray(alerts) ? alerts : []) {
    if (!alert || typeof alert.id !== 'string') continue;
    addEvent({
      id: `${alert.id}:drift:${alert.detectedAt}`,
      decisionId: alert.id,
      title: alert.decisionTitle || 'Decision',
      type: 'drift_detected',
      label: 'Drift detected',
      timestamp: alert.detectedAt,
    });
  }

  return events.sort(
    (left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp)
  );
};
