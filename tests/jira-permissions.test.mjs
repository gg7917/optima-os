import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../src/jira-permissions.js', import.meta.url), 'utf8');
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const {
  createJiraPermissionChecker,
  filterRecordsByIssuePermission,
} = await import(sourceUrl);

test('maps the app edit permission to Jira REST EDIT_ISSUES', async () => {
  let request;
  const diagnosticEvents = [];
  const check = createJiraPermissionChecker(async (params) => {
    request = params;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        permissions: { EDIT_ISSUES: { havePermission: true } },
      }),
    };
  });

  assert.equal(
    await check('AT-1', 'EDIT_ISSUE', (stage, outcome, details) =>
      diagnosticEvents.push([stage, outcome, details])
    ),
    true
  );
  assert.deepEqual(request, { issueKey: 'AT-1', permission: 'EDIT_ISSUES' });
  assert.deepEqual(diagnosticEvents, [
    ['jira_edit_issue_permission_request', 'started', undefined],
    ['jira_edit_issue_permission_request', 'success', { httpStatus: 200 }],
  ]);
});

test('treats a successful response with havePermission false as a real denial', async () => {
  const check = createJiraPermissionChecker(async () => ({
    ok: true,
    json: async () => ({
      permissions: { EDIT_ISSUES: { havePermission: false } },
    }),
  }));

  assert.equal(await check('AT-1', 'EDIT_ISSUE'), false);
});

test('distinguishes Jira HTTP failures from an issue-permission denial', async () => {
  const check = createJiraPermissionChecker(async () => ({
    ok: false,
    status: 400,
  }));

  await assert.rejects(
    check('AT-1', 'EDIT_ISSUE'),
    /Jira permission verification failed \(HTTP 400\)/
  );
});

test('reports Jira authentication failures as verification errors', async () => {
  const check = createJiraPermissionChecker(async () => ({
    ok: false,
    status: 403,
  }));

  await assert.rejects(
    check('AT-1', 'EDIT_ISSUE'),
    /not a confirmed issue-permission denial/
  );
});

test('records Jira HTTP failures without changing permission failure behavior', async () => {
  const diagnosticEvents = [];
  const check = createJiraPermissionChecker(async () => ({
    ok: false,
    status: 401,
  }));

  await assert.rejects(
    check('AT-1', 'EDIT_ISSUE', (stage, outcome, details) =>
      diagnosticEvents.push([stage, outcome, details])
    ),
    /not a confirmed issue-permission denial/
  );
  assert.deepEqual(diagnosticEvents, [
    ['jira_edit_issue_permission_request', 'started', undefined],
    [
      'jira_edit_issue_permission_request',
      'failure',
      {
        httpStatus: 401,
        error: {
          name: 'JiraPermissionRequestError',
          code: 'HTTP_401',
        },
      },
    ],
  ]);
});

test('reports network failures instead of treating them as denied permission', async () => {
  const check = createJiraPermissionChecker(async () => {
    throw new Error('network details are intentionally not exposed');
  });

  await assert.rejects(
    check('AT-1', 'EDIT_ISSUE'),
    /Could not reach Jira to verify issue permissions/
  );
});

test('rejects invalid permission input explicitly', async () => {
  const check = createJiraPermissionChecker(async () => {
    throw new Error('The request must not run.');
  });

  await assert.rejects(
    check('invalid', 'EDIT_ISSUE'),
    /Cannot verify Jira permissions/
  );
});

test('filters decision records by unique linked Jira issue permission', async () => {
  const checked = [];
  const records = [
    { id: '1', issueKey: 'AT-1' },
    { id: '2', issueKey: 'AT-1' },
    { id: '3', issueKey: 'AT-2' },
  ];

  const visible = await filterRecordsByIssuePermission(
    records,
    'BROWSE_PROJECTS',
    async (issueKey) => {
      checked.push(issueKey);
      return issueKey === 'AT-1';
    }
  );

  assert.deepEqual(visible.map((record) => record.id), ['1', '2']);
  assert.deepEqual(checked.sort(), ['AT-1', 'AT-2']);
});

test('checks multiple Jira permissions sequentially', async () => {
  let activeChecks = 0;
  let maxActiveChecks = 0;
  const visible = await filterRecordsByIssuePermission(
    [{ issueKey: 'AT-1' }, { issueKey: 'AT-2' }],
    'BROWSE_PROJECTS',
    async () => {
      activeChecks += 1;
      maxActiveChecks = Math.max(maxActiveChecks, activeChecks);
      await new Promise((resolve) => setTimeout(resolve, 1));
      activeChecks -= 1;
      return true;
    }
  );

  assert.equal(visible.length, 2);
  assert.equal(maxActiveChecks, 1);
});

test('surfaces permission API failures rather than allowing access', async () => {
  const check = createJiraPermissionChecker(async () => ({ ok: false }));

  await assert.rejects(
    check('AT-1', 'BROWSE_PROJECTS'),
    /Jira permission verification failed \(HTTP unknown\)/
  );
});
