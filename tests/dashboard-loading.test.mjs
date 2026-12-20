import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL('../src/frontend/main-ui-kit/dashboard-loading.js', import.meta.url),
  'utf8'
);
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { getGraphSyncAppearance, loadDashboardData } = await import(sourceUrl);

test('loads dashboard resolvers sequentially to avoid overlapping user authorization', async () => {
  const calls = [];
  let activeCalls = 0;
  let maxActiveCalls = 0;

  const data = await loadDashboardData(async (resolverName) => {
    calls.push(resolverName);
    activeCalls += 1;
    maxActiveCalls = Math.max(maxActiveCalls, activeCalls);
    await new Promise((resolve) => setTimeout(resolve, 1));
    activeCalls -= 1;
    return resolverName;
  });

  assert.equal(maxActiveCalls, 1);
  assert.deepEqual(calls, [
    'getDecisions',
    'getAlerts',
    'getDrafts',
    'getApprovalHistory',
    'getContextGraph',
    'getIntegrationStatus',
  ]);
  assert.deepEqual(data, {
    decisionData: 'getDecisions',
    alertData: 'getAlerts',
    draftData: 'getDrafts',
    historyData: 'getApprovalHistory',
    graphData: 'getContextGraph',
    graphError: '',
    integrationData: 'getIntegrationStatus',
  });
});

test('does not start later resolver calls after an authorization error', async () => {
  const calls = [];
  const authError = new Error('Authentication Required');

  await assert.rejects(
    loadDashboardData(async (resolverName) => {
      calls.push(resolverName);
      throw authError;
    }),
    (error) => error === authError
  );
  assert.deepEqual(calls, ['getDecisions']);
});

test('reports Context Graph failures while continuing dashboard loading', async () => {
  const calls = [];
  const data = await loadDashboardData(async (resolverName) => {
    calls.push(resolverName);
    if (resolverName === 'getContextGraph') {
      throw new Error('Jira permission service unavailable');
    }
    return resolverName;
  });

  assert.deepEqual(calls, [
    'getDecisions',
    'getAlerts',
    'getDrafts',
    'getApprovalHistory',
    'getContextGraph',
    'getIntegrationStatus',
  ]);
  assert.equal(data.graphData, null);
  assert.equal(data.graphError, 'Jira permission service unavailable');
  assert.equal(data.integrationData, 'getIntegrationStatus');
});

test('does not present Teamwork Graph failures as successful synchronisations', () => {
  assert.equal(getGraphSyncAppearance({ connected: false, success: false }), 'warning');
  assert.equal(getGraphSyncAppearance({ connected: true, success: false }), 'error');
  assert.equal(getGraphSyncAppearance({ connected: true, success: true }), 'success');
});
