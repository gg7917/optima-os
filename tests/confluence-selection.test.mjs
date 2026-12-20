import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const loadModule = async (path) => {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  return import(sourceUrl);
};

const [{ updateSelectedPageIds }, { createConfluencePageLinkService }] =
  await Promise.all([
    loadModule('../src/frontend/main-ui-kit/confluence-selection.js'),
    loadModule('../src/confluence-links.js'),
  ]);

test('Forge Checkbox events select and deselect the page ID from target.value', () => {
  const selected = updateSelectedPageIds([], {
    target: { value: '12345', checked: true },
  });

  assert.deepEqual(selected, ['12345']);
  assert.deepEqual(
    updateSelectedPageIds(selected, {
      target: { value: '12345', checked: false },
    }),
    []
  );
});

test('selected UI page IDs reach the link service and are persisted on the decision', async () => {
  let storedDecision = {
    id: 'DEC-42',
    issueKey: 'AT-1',
    title: 'Release decision',
  };
  const fetchedPageIds = [];
  const service = createConfluencePageLinkService({
    getDecision: async (id) => (id === storedDecision.id ? storedDecision : null),
    saveDecision: async (decision) => {
      storedDecision = decision;
    },
    fetchPage: async (pageId) => {
      fetchedPageIds.push(pageId);
      return {
        pageId,
        title: `Page ${pageId}`,
        url: `https://example.atlassian.net/wiki/pages/${pageId}`,
      };
    },
    canEditDecision: async (issueKey) => issueKey === 'AT-1',
    now: () => '2026-12-15T00:00:00.000Z',
  });
  const selectedPageIds = updateSelectedPageIds([], {
    target: { value: '12345', checked: true },
  });

  const result = await service.linkPages('DEC-42', selectedPageIds);

  assert.deepEqual(fetchedPageIds, ['12345']);
  assert.deepEqual(result, { linkedPageIds: ['12345'] });
  assert.deepEqual(
    storedDecision.confluencePages.map((page) => page.pageId),
    ['12345']
  );
});
