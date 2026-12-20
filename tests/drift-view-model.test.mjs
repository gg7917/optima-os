import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { filterDriftAlerts, summarizeDriftAlerts } from '../src/frontend/main-ui-kit/drift-view-model.mjs';

const alerts = [
  { id: 'medium', severity: 'Medium', driftType: 'No due date', daysLate: 0 },
  { id: 'high', severity: 'High', driftType: 'Overdue', daysLate: 4 },
  { id: 'critical', severity: 'Critical', driftType: 'Due date slipped', daysLate: 8 },
  { id: 'high-later', severity: 'High', driftType: 'Overdue', daysLate: 6 },
];

test('summarizes only the severity and categories present in real alerts', () => {
  assert.deepEqual(summarizeDriftAlerts(alerts), {
    total: 4,
    critical: 1,
    high: 2,
    medium: 1,
    low: 0,
    categories: ['Due date slipped', 'No due date', 'Overdue'],
  });
  assert.deepEqual(summarizeDriftAlerts([]), {
    total: 0,
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    categories: [],
  });
});

test('filters by supported severity and drift category and prioritizes risk without mutating input', () => {
  const originalOrder = alerts.map((alert) => alert.id);
  assert.deepEqual(
    filterDriftAlerts(alerts).map((alert) => alert.id),
    ['critical', 'high-later', 'high', 'medium']
  );
  assert.deepEqual(
    filterDriftAlerts(alerts, { severity: 'High', category: 'Overdue' }).map(
      (alert) => alert.id
    ),
    ['high-later', 'high']
  );
  assert.deepEqual(alerts.map((alert) => alert.id), originalOrder);
});

test('overview renders one drift heading instead of repeating it as a table caption', async () => {
  const source = await readFile(
    new URL('../src/frontend/main-ui-kit/jira-global-page.jsx', import.meta.url),
    'utf8'
  );
  assert.equal((source.match(/title="Priority drift"/g) || []).length, 1);
  assert.doesNotMatch(source, /caption="Decision drift alerts"/);
});
