const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/;
const JIRA_PERMISSION_KEYS = {
  BROWSE_PROJECTS: 'BROWSE_PROJECTS',
  EDIT_ISSUE: 'EDIT_ISSUES',
};

const reportStage = (diagnostics, stage, outcome, details) => {
  if (typeof diagnostics === 'function') {
    diagnostics(stage, outcome, details);
  }
};

export const createJiraPermissionChecker = (requestPermission) => async (
  issueKey,
  permission,
  diagnostics
) => {
  if (
    typeof issueKey !== 'string' ||
    !ISSUE_KEY_PATTERN.test(issueKey) ||
    !Object.prototype.hasOwnProperty.call(JIRA_PERMISSION_KEYS, permission)
  ) {
    throw new Error('Cannot verify Jira permissions for the supplied issue or permission.');
  }

  const jiraPermission = JIRA_PERMISSION_KEYS[permission];
  const stage = permission === 'EDIT_ISSUE'
    ? 'jira_edit_issue_permission_request'
    : 'jira_permission_request';
  reportStage(diagnostics, stage, 'started');
  let response;
  try {
    response = await requestPermission({ issueKey, permission: jiraPermission });
  } catch (error) {
    reportStage(diagnostics, stage, 'failure', { error });
    throw new Error('Could not reach Jira to verify issue permissions.');
  }

  if (!response || !response.ok) {
    const status =
      response && Number.isInteger(response.status) ? response.status : 'unknown';
    reportStage(diagnostics, stage, 'failure', {
      httpStatus: status,
      error: { name: 'JiraPermissionRequestError', code: `HTTP_${status}` },
    });
    if (status === 401 || status === 403) {
      throw new Error(
        `Jira rejected the permission check (HTTP ${status}); this is not a confirmed issue-permission denial.`
      );
    }
    throw new Error(`Jira permission verification failed (HTTP ${status}).`);
  }

  let data;
  try {
    data = await response.json();
  } catch (error) {
    reportStage(diagnostics, stage, 'failure', {
      httpStatus: response.status,
      error,
    });
    throw new Error('Jira returned an unreadable permission response.');
  }

  const permissionResult = data && data.permissions && data.permissions[jiraPermission];
  if (!permissionResult || typeof permissionResult.havePermission !== 'boolean') {
    reportStage(diagnostics, stage, 'failure', {
      httpStatus: response.status,
      error: { name: 'JiraPermissionResponseError', code: 'INVALID_RESPONSE' },
    });
    throw new Error('Jira returned an invalid permission response.');
  }
  reportStage(diagnostics, stage, 'success', { httpStatus: response.status });
  return permissionResult.havePermission;
};

export const filterRecordsByIssuePermission = async (
  records,
  permission,
  hasPermission
) => {
  const keys = Array.from(
    new Set(
      records
        .map((record) => record && record.issueKey)
        .filter((key) => typeof key === 'string' && ISSUE_KEY_PATTERN.test(key))
    )
  );
  const allowedKeys = new Set();
  for (const key of keys) {
    if (await hasPermission(key, permission)) allowedKeys.add(key);
  }
  return records.filter((record) => allowedKeys.has(record && record.issueKey));
};
