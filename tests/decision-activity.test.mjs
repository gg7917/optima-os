import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDecisionActivity } from '../src/frontend/main-ui-kit/decision-activity.mjs';

test('builds a newest-first timeline only from recorded event timestamps', () => {
  const events = buildDecisionActivity(
    [
      { id: 'DEC-1', title: 'Release', createdAt: '2026-01-01T10:00:00.000Z' },
      { id: 'DEC-2', title: 'Missing date' },
    ],
    [
      {
        id: 'DEC-1',
        decisionTitle: 'Release',
        detectedAt: '2026-01-04T10:00:00.000Z',
      },
    ],
    [
      {
        id: 'DEC-1',
        decisionTitle: 'Release',
        status: 'approved',
        createdAt: '2026-01-02T10:00:00.000Z',
        resolvedAt: '2026-01-03T10:00:00.000Z',
      },
      {
        id: 'DEC-2',
        status: 'rejected',
        createdAt: '2026-01-05T10:00:00.000Z',
      },
    ]
  );

  assert.deepEqual(
    events.map(({ label, timestamp }) => [label, timestamp]),
    [
      ['Approval requested', '2026-01-05T10:00:00.000Z'],
      ['Drift detected', '2026-01-04T10:00:00.000Z'],
      ['Revision approved', '2026-01-03T10:00:00.000Z'],
      ['Approval requested', '2026-01-02T10:00:00.000Z'],
      ['Decision recorded', '2026-01-01T10:00:00.000Z'],
    ]
  );
});
