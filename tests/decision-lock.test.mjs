import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../src/decision-lock.js', import.meta.url), 'utf8');
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { createDecisionLock } = await import(sourceUrl);

test('serializes mutations with an expiring fail-if-exists KVS lock', async () => {
  let storedToken;
  let releaseOperation;
  let setOptions;
  const diagnosticEvents = [];
  const withLock = createDecisionLock({
    setLock: async (key, token, options) => {
      setOptions = options;
      if (storedToken) throw new Error('Already exists');
      storedToken = token;
    },
    getLock: async () => storedToken,
    deleteLock: async () => {
      storedToken = undefined;
    },
    createToken: (() => {
      let counter = 0;
      return () => `token-${++counter}`;
    })(),
  });

  const operation = withLock('DEC-1', () =>
    new Promise((resolve) => {
      releaseOperation = resolve;
    }),
    (stage, outcome) => diagnosticEvents.push([stage, outcome])
  );
  await assert.rejects(
    withLock('DEC-1', async () => {}),
    /Another update to this decision is in progress/
  );
  releaseOperation();
  await operation;

  assert.equal(storedToken, undefined);
  assert.deepEqual(setOptions, {
    keyPolicy: 'FAIL_IF_EXISTS',
    ttl: { value: 5, unit: 'MINUTES' },
  });
  assert.deepEqual(diagnosticEvents, [
    ['decision_lock_acquisition', 'started'],
    ['decision_lock_acquisition', 'success'],
    ['decision_lock_cleanup', 'started'],
    ['decision_lock_cleanup', 'success'],
  ]);
});
