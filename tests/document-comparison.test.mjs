import assert from 'node:assert/strict';
import test from 'node:test';
import { compareDocumentDates } from '../src/frontend/main-ui-kit/document-comparison.mjs';

test('compares extracted dates with linked decision targets without asserting a conflict', () => {
  const comparisons = compareDocumentDates(
    { insights: { dates: ['2026-12-20', '2026-12-23'] } },
    [
      {
        decision: {
          id: 'DEC-1',
          title: 'Release',
          expectedDueDate: '2026-12-20',
        },
      },
      {
        decision: {
          id: 'DEC-2',
          title: 'Launch',
          expectedDueDate: '2026-12-24',
        },
      },
    ]
  );

  assert.equal(comparisons[0].status, 'date_present');
  assert.equal(comparisons[1].status, 'review');
  assert.deepEqual(comparisons[1].extractedDates, ['2026-12-20', '2026-12-23']);
  assert.equal(
    compareDocumentDates({ insights: { dates: [] } }, [
      { decision: { id: 'DEC-3', title: 'No date', expectedDueDate: '2026-12-24' } },
    ])[0].status,
    'no_date_evidence'
  );
});
