const DECISION_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

const reportStage = (diagnostics, stage, outcome, details) => {
  if (typeof diagnostics === 'function') {
    diagnostics(stage, outcome, details);
  }
};

export const createDecisionLock = ({
  setLock,
  getLock,
  deleteLock,
  createToken = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`,
}) => async (decisionId, operation, diagnostics) => {
  if (typeof decisionId !== 'string' || !DECISION_ID_PATTERN.test(decisionId)) {
    throw new Error('A valid decision is required.');
  }

  const key = `decision-lock:${decisionId}`;
  const token = createToken();
  reportStage(diagnostics, 'decision_lock_acquisition', 'started');
  try {
    await setLock(key, token, {
      keyPolicy: 'FAIL_IF_EXISTS',
      ttl: { value: 5, unit: 'MINUTES' },
    });
    reportStage(diagnostics, 'decision_lock_acquisition', 'success');
  } catch (error) {
    reportStage(diagnostics, 'decision_lock_acquisition', 'failure', { error });
    let existing;
    try {
      existing = await getLock(key);
    } catch (readError) {
      throw new Error('Could not acquire the decision update lock.');
    }
    if (existing) {
      throw new Error('Another update to this decision is in progress. Try again shortly.');
    }
    throw new Error('Could not acquire the decision update lock.');
  }

  try {
    return await operation();
  } finally {
    reportStage(diagnostics, 'decision_lock_cleanup', 'started');
    try {
      const currentToken = await getLock(key);
      if (currentToken === token) await deleteLock(key);
      reportStage(diagnostics, 'decision_lock_cleanup', 'success');
    } catch (error) {
      reportStage(diagnostics, 'decision_lock_cleanup', 'failure', { error });
      console.warn('[Optima] Decision update lock will expire automatically.');
    }
  }
};
