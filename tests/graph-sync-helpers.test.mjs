import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL('../src/graph-sync-helpers.js', import.meta.url),
  'utf8'
);
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { createDecisionGraphRemover } = await import(sourceUrl);

test('removes a deleted decision by its Teamwork Graph external ID', async () => {
  let request;
  const remove = createDecisionGraphRemover({
    getConnection: async () => ({ connectionId: 'connection-1' }),
    deleteObjects: async (value) => {
      request = value;
      return { success: true };
    },
  });

  const result = await remove('DEC-1');

  assert.deepEqual(request, {
    connectionId: 'connection-1',
    objectType: 'atlassian:document',
    externalIds: ['DEC-1'],
  });
  assert.equal(result.success, true);
});

test('reports Teamwork Graph deletion failures without undoing local deletion', async (t) => {
  await t.test('rejected operation', async () => {
    const remove = createDecisionGraphRemover({
      getConnection: async () => ({ connectionId: 'connection-1' }),
      deleteObjects: async () => ({ success: false }),
    });

    const result = await remove('DEC-1');

    assert.equal(result.success, false);
    assert.equal(result.connected, true);
    assert.match(result.message, /did not remove/);
  });

  await t.test('API failure', async () => {
    const remove = createDecisionGraphRemover({
      getConnection: async () => ({ connectionId: 'connection-1' }),
      deleteObjects: async () => {
        throw new Error('private API response');
      },
    });

    const result = await remove('DEC-1');

    assert.equal(result.success, false);
    assert.equal(result.message.includes('private API response'), false);
  });
});

test('skips remote deletion when no Teamwork Graph connection exists', async () => {
  let called = false;
  const remove = createDecisionGraphRemover({
    getConnection: async () => null,
    deleteObjects: async () => {
      called = true;
      return { success: true };
    },
  });

  const result = await remove('DEC-1');

  assert.equal(result.success, true);
  assert.equal(called, false);
});
