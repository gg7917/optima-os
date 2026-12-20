import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractDocumentInsights,
  normalizeDocumentBody,
} from '../src/document-intelligence.mjs';

test('normalizes storage headings, paragraphs, lists, tables and entities as readable text', () => {
  const result = normalizeDocumentBody({
    storage: {
      value:
        '<h1>Release plan</h1><p>Must ship by &lt;date&gt;.</p><ul><li>Owner: Lee</li><li>Review</li></ul><table><tr><th>Item</th><th>Due</th></tr><tr><td>API</td><td>2026-12-20</td></tr></table><script>do not include</script>',
    },
  });

  assert.equal(result.truncated, false);
  assert.match(result.text, /# Release plan/);
  assert.match(result.text, /Must ship by <date>\./);
  assert.match(result.text, /- Owner: Lee/);
  assert.match(result.text, /Item \| Due/);
  assert.match(result.text, /API \| 2026-12-20/);
  assert.doesNotMatch(result.text, /do not include/);
});

test('supports ADF text nodes and marks over-limit content as truncated', () => {
  const adf = normalizeDocumentBody({
    atlas_doc_format: {
      value: JSON.stringify({
        type: 'doc',
        content: [
          { type: 'heading', content: [{ type: 'text', text: 'Overview' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Delivery status' }] },
          {
            type: 'bulletList',
            content: [
              { type: 'listItem', content: [{ type: 'text', text: 'First item' }] },
            ],
          },
        ],
      }),
    },
  });
  assert.match(adf.text, /Overview/);
  assert.match(adf.text, /Delivery status/);
  assert.match(adf.text, /- First item/);

  const large = normalizeDocumentBody({ storage: { value: `<p>${'x'.repeat(45_000)}</p>` } });
  assert.equal(large.text.length, 40_000);
  assert.equal(large.truncated, true);
});

test('extracts only evidence present in document text and leaves missing information empty', () => {
  const empty = extractDocumentInsights('');
  assert.equal(empty.summary, null);
  assert.deepEqual(empty.requirements, []);
  assert.deepEqual(empty.dates, []);
  assert.deepEqual(empty.owners, []);
  assert.deepEqual(empty.commitments, []);
  assert.deepEqual(empty.risksAndDependencies, []);
  assert.deepEqual(empty.jiraIssues, []);
  assert.deepEqual(empty.decisionReferences, []);

  const extracted = extractDocumentInsights(
    'Release plan.\nThe project must launch by 2026-12-20.\nOwner: Lee\n' +
      'The team will deliver API-2 after DEC-17 approval; dependency: security review.'
  );
  assert.equal(extracted.method, 'extractive');
  assert.equal(extracted.summary, 'Release plan. The project must launch by 2026-12-20.');
  assert.deepEqual(extracted.dates, ['2026-12-20']);
  assert.deepEqual(extracted.owners, ['Owner: Lee']);
  assert.deepEqual(extracted.requirements, ['The project must launch by 2026-12-20.']);
  assert.deepEqual(extracted.commitments, [
    'The project must launch by 2026-12-20.',
    'The team will deliver API-2 after DEC-17 approval; dependency: security review.',
  ]);
  assert.deepEqual(extracted.risksAndDependencies, [
    'The team will deliver API-2 after DEC-17 approval; dependency: security review.',
  ]);
  assert.deepEqual(extracted.jiraIssues, ['API-2']);
  assert.deepEqual(extracted.decisionReferences, ['DEC-17']);
});
