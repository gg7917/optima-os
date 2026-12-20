const SAFE_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const VALID_OUTCOMES = new Set(['started', 'success', 'failure']);

const safeIdentifier = (value) =>
  typeof value === 'string' && SAFE_IDENTIFIER.test(value) ? value : undefined;

const safeHttpStatus = (value) =>
  Number.isInteger(value) && value >= 100 && value <= 599 ? value : undefined;

const safeErrorDetails = (error) => {
  const details = {};
  const errorName = safeIdentifier(error && error.name);
  const errorCode = safeIdentifier(error && error.code);
  const httpStatus = safeHttpStatus(error && error.status);

  if (errorName) details.errorName = errorName;
  if (errorCode) details.errorCode = errorCode;
  if (httpStatus !== undefined) details.httpStatus = httpStatus;
  if (Object.keys(details).length === 0) details.errorName = 'UnknownError';
  return details;
};

export const createDiagnosticCorrelationId = () => {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
};

export const createDiagnosticLogger = (
  { correlationId, invocationId } = {},
  sink = (event) => console.info(`[OptimaDiag] ${JSON.stringify(event)}`)
) => {
  const safeCorrelationId = safeIdentifier(correlationId);
  const safeInvocationId = safeIdentifier(invocationId);

  return (stage, outcome, details = {}) => {
    const safeStage = safeIdentifier(stage);
    if (!safeStage || !VALID_OUTCOMES.has(outcome)) return;

    const event = {
      event: 'optima.confluence_link',
      stage: safeStage,
      outcome,
    };
    if (safeCorrelationId) event.correlationId = safeCorrelationId;
    if (safeInvocationId) event.invocationId = safeInvocationId;

    const httpStatus = safeHttpStatus(details.httpStatus);
    if (httpStatus !== undefined) event.httpStatus = httpStatus;
    if (details.error) Object.assign(event, safeErrorDetails(details.error));

    try {
      sink(event);
    } catch (error) {
      console.warn('[OptimaDiag] Diagnostic log write failed.');
    }
  };
};

export const invokeWithDiagnostics = async (
  invoke,
  resolverName,
  payload,
  report,
  stagePrefix
) => {
  const stage = `${stagePrefix}.${resolverName}`;
  report(stage, 'started');
  try {
    const result = await invoke(resolverName, payload);
    report(stage, 'success');
    return result;
  } catch (error) {
    report(stage, 'failure', { error });
    throw error;
  }
};
