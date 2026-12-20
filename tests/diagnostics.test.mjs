import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../src/diagnostics.js', import.meta.url), 'utf8');
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const {
  createDiagnosticLogger,
  invokeWithDiagnostics,
} = await import(sourceUrl);

test('diagnostic events include safe correlation and stage metadata only', () => {
  const events = [];
  const report = createDiagnosticLogger(
    {
      correlationId: 'flow-123',
      invocationId: 'invocation-456',
    },
    (event) => events.push(event)
  );
  const secretError = new Error('token=private-value');
  secretError.name = 'NEEDS_AUTHENTICATION_ERR';
  secretError.status = 401;
  secretError.code = 'AUTH_REQUIRED';

  report('confluence_page_revalidation_request', 'failure', {
    httpStatus: 401,
    error: secretError,
  });

  assert.deepEqual(events, [
    {
      event: 'optima.confluence_link',
      stage: 'confluence_page_revalidation_request',
      outcome: 'failure',
      correlationId: 'flow-123',
      invocationId: 'invocation-456',
      httpStatus: 401,
      errorName: 'NEEDS_AUTHENTICATION_ERR',
      errorCode: 'AUTH_REQUIRED',
    },
  ]);
  assert.equal(JSON.stringify(events).includes('private-value'), false);
});

test('diagnostic resolver wrapper records success and failure without swallowing errors', async () => {
  const events = [];
  const report = createDiagnosticLogger(
    { correlationId: 'flow-123' },
    (event) => events.push(event)
  );
  const result = await invokeWithDiagnostics(
    async (name, payload) => ({ name, payload }),
    'getDecisions',
    {},
    report,
    'post_success_dashboard_refresh'
  );
  assert.deepEqual(result, { name: 'getDecisions', payload: {} });

  const failure = new Error('private backend details');
  await assert.rejects(
    invokeWithDiagnostics(
      async () => {
        throw failure;
      },
      'getDecisionConfluencePages',
      {},
      report,
      'post_success_linked_pages_refresh'
    ),
    (error) => error === failure
  );

  assert.deepEqual(
    events.map(({ stage, outcome }) => [stage, outcome]),
    [
      ['post_success_dashboard_refresh.getDecisions', 'started'],
      ['post_success_dashboard_refresh.getDecisions', 'success'],
      ['post_success_linked_pages_refresh.getDecisionConfluencePages', 'started'],
      ['post_success_linked_pages_refresh.getDecisionConfluencePages', 'failure'],
    ]
  );
  assert.equal(JSON.stringify(events).includes('private backend details'), false);
});
