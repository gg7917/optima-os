import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL('../src/frontend/main-ui-kit/resolver-queue.js', import.meta.url),
  'utf8'
);
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { createSerialInvoker } = await import(sourceUrl);

test('serializes overlapping Forge resolver calls', async () => {
  const calls = [];
  let activeCalls = 0;
  let maxActiveCalls = 0;
  const invoke = createSerialInvoker(async (name) => {
    calls.push(name);
    activeCalls += 1;
    maxActiveCalls = Math.max(maxActiveCalls, activeCalls);
    await new Promise((resolve) => setTimeout(resolve, 1));
    activeCalls -= 1;
    return name;
  });

  const results = await Promise.all([
    invoke('getDrafts'),
    invoke('linkConfluencePages', { decisionId: 'DEC-1' }),
    invoke('getDecisionConfluencePages', { decisionId: 'DEC-1' }),
  ]);

  assert.equal(maxActiveCalls, 1);
  assert.deepEqual(calls, [
    'getDrafts',
    'linkConfluencePages',
    'getDecisionConfluencePages',
  ]);
  assert.deepEqual(results, [
    'getDrafts',
    'linkConfluencePages',
    'getDecisionConfluencePages',
  ]);
});

test('continues processing queued calls after an invocation rejects', async () => {
  const calls = [];
  const invoke = createSerialInvoker(async (name) => {
    calls.push(name);
    if (name === 'linkConfluencePages') throw new Error('Permission check failed');
    return name;
  });

  const first = invoke('linkConfluencePages');
  const second = invoke('getDrafts');

  await assert.rejects(first, /Permission check failed/);
  assert.equal(await second, 'getDrafts');
  assert.deepEqual(calls, ['linkConfluencePages', 'getDrafts']);
});
