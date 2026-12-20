import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../src/confluence-links.js', import.meta.url), 'utf8');
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { createConfluencePageLinkService } = await import(sourceUrl);

const makeService = ({
  initialDecision,
  fetchPage = async (pageId) => ({
    pageId,
    title: `Page ${pageId}`,
    url: `https://example.atlassian.net/wiki/pages/${pageId}`,
    spaceName: 'Engineering',
    spaceKey: 'ENG',
  }),
  fetchPages,
  canEditDecision = async () => true,
} = {}) => {
  let storedDecision = initialDecision;
  const service = createConfluencePageLinkService({
    getDecision: async () => storedDecision,
    saveDecision: async (decision) => {
      storedDecision = decision;
    },
    fetchPage,
    fetchPages,
    canEditDecision,
    now: () => '2026-12-15T00:00:00.000Z',
  });

  return {
    service,
    getStoredDecision: () => storedDecision,
  };
};

test('links authorized Confluence pages to an existing AT-1 decision using minimal metadata', async () => {
  const { service, getStoredDecision } = makeService({
    initialDecision: {
      id: 'DEC-1',
      issueKey: 'AT-1',
      title: 'Release decision',
    },
    fetchPage: async (pageId) => ({
      pageId,
      title: `Current title ${pageId}`,
      url: `https://example.atlassian.net/wiki/pages/${pageId}`,
      spaceName: 'Engineering',
      spaceKey: 'ENG',
      body: 'must not be stored',
    }),
  });

  await service.linkPages('DEC-1', ['123', '456']);
  const storedDecision = getStoredDecision();

  assert.equal(storedDecision.issueKey, 'AT-1');
  assert.deepEqual(storedDecision.confluencePages, [
    {
      pageId: '123',
      title: 'Current title 123',
      url: 'https://example.atlassian.net/wiki/pages/123',
      spaceName: 'Engineering',
      spaceKey: 'ENG',
      linkedAt: '2026-12-15T00:00:00.000Z',
    },
    {
      pageId: '456',
      title: 'Current title 456',
      url: 'https://example.atlassian.net/wiki/pages/456',
      spaceName: 'Engineering',
      spaceKey: 'ENG',
      linkedAt: '2026-12-15T00:00:00.000Z',
    },
  ]);
  assert.equal(JSON.stringify(storedDecision).includes('must not be stored'), false);

  const refreshedService = createConfluencePageLinkService({
    getDecision: async () => getStoredDecision(),
    saveDecision: async () => {},
    fetchPage: async (pageId) => ({
      pageId,
      title: `Current title ${pageId}`,
      url: `https://example.atlassian.net/wiki/pages/${pageId}`,
      spaceName: 'Engineering',
      spaceKey: 'ENG',
    }),
    canEditDecision: async () => true,
  });
  const refreshed = await refreshedService.getDecisionPages('DEC-1');
  assert.deepEqual(
    refreshed.pages.map((page) => page.pageId),
    ['123', '456']
  );
});

test('reports decision read, Jira authorization, and KVS write stages for linking', async () => {
  const { service } = makeService({
    initialDecision: { id: 'DEC-1', issueKey: 'AT-1' },
  });
  const events = [];

  await service.linkPages('DEC-1', ['123'], (stage, outcome) => {
    events.push([stage, outcome]);
  });

  assert.deepEqual(events, [
    ['decision_kvs_read', 'started'],
    ['decision_kvs_read', 'success'],
    ['jira_edit_issue_authorization', 'started'],
    ['jira_edit_issue_authorization', 'success'],
    ['decision_kvs_write', 'started'],
    ['decision_kvs_write', 'success'],
  ]);
});

test('a later read revalidates page access and returns current titles only', async () => {
  const { service } = makeService({
    initialDecision: {
      id: 'DEC-1',
      issueKey: 'AT-1',
      confluencePages: [
        {
          pageId: '123',
          title: 'Old title',
          url: 'https://example.atlassian.net/wiki/pages/123',
          linkedAt: '2026-12-14T00:00:00.000Z',
        },
        {
          pageId: '456',
          title: 'Restricted old title',
          url: 'https://example.atlassian.net/wiki/pages/456',
          linkedAt: '2026-12-14T00:00:00.000Z',
        },
      ],
    },
    fetchPage: async (pageId) =>
      pageId === '123'
        ? {
            pageId,
            title: 'Renamed page',
            url: 'https://example.atlassian.net/wiki/pages/123',
            spaceName: 'Engineering',
            spaceKey: 'ENG',
          }
        : null,
  });

  const result = await service.getDecisionPages('DEC-1');

  assert.deepEqual(result.pages, [
    {
      pageId: '123',
      title: 'Renamed page',
      url: 'https://example.atlassian.net/wiki/pages/123',
      spaceName: 'Engineering',
      spaceKey: 'ENG',
      linkedAt: '2026-12-14T00:00:00.000Z',
    },
  ]);
  assert.equal(result.verificationFailed, false);
  assert.equal(result.hasUnavailablePages, true);
  assert.equal(JSON.stringify(result).includes('Restricted old title'), false);
});

test('unlinks a page and removes the optional field when the last link is removed', async () => {
  const { service, getStoredDecision } = makeService({
    initialDecision: {
      id: 'DEC-1',
      issueKey: 'AT-1',
      confluencePages: [
        {
          pageId: '123',
          title: 'Release plan',
          url: 'https://example.atlassian.net/wiki/pages/123',
          linkedAt: '2026-12-15T00:00:00.000Z',
        },
      ],
    },
  });

  await service.unlinkPage('DEC-1', '123');

  assert.equal('confluencePages' in getStoredDecision(), false);
});

test('linking the same page more than once updates metadata without duplicating it', async () => {
  const { service, getStoredDecision } = makeService({
    initialDecision: {
      id: 'DEC-1',
      issueKey: 'AT-1',
    },
  });

  await service.linkPages('DEC-1', ['123', '123']);
  await service.linkPages('DEC-1', ['123']);

  assert.equal(getStoredDecision().confluencePages.length, 1);
  assert.equal(
    getStoredDecision().confluencePages[0].linkedAt,
    '2026-12-15T00:00:00.000Z'
  );
});

test('revalidates selected pages sequentially', async () => {
  let activeRequests = 0;
  let maxActiveRequests = 0;
  const { service } = makeService({
    initialDecision: { id: 'DEC-1', issueKey: 'AT-1' },
    fetchPage: async (pageId) => {
      activeRequests += 1;
      maxActiveRequests = Math.max(maxActiveRequests, activeRequests);
      await new Promise((resolve) => setTimeout(resolve, 1));
      activeRequests -= 1;
      return {
        pageId,
        title: `Page ${pageId}`,
        url: `https://example.atlassian.net/wiki/pages/${pageId}`,
      };
    },
  });

  await service.linkPages('DEC-1', ['123', '456']);
  assert.equal(maxActiveRequests, 1);
});

test('revalidates and persists multiple selected pages with one batch fetch', async () => {
  let fetchCount = 0;
  const { service, getStoredDecision } = makeService({
    initialDecision: { id: 'DEC-1', issueKey: 'AT-1' },
    fetchPages: async (pageIds) => {
      fetchCount += 1;
      assert.deepEqual(pageIds, ['123', '456']);
      return pageIds.map((pageId) => ({
        pageId,
        title: `Page ${pageId}`,
        url: `https://example.atlassian.net/wiki/pages/${pageId}`,
      }));
    },
  });

  await service.linkPages('DEC-1', ['123', '456']);

  assert.equal(fetchCount, 1);
  assert.deepEqual(
    getStoredDecision().confluencePages.map((page) => page.pageId),
    ['123', '456']
  );
});

test('loads linked pages for multiple decisions with one deduplicated batch fetch', async () => {
  let fetchedIds;
  const service = createConfluencePageLinkService({
    getDecision: async () => null,
    saveDecision: async () => {},
    fetchPage: async () => {
      throw new Error('single-page fetch should not be used');
    },
    fetchPages: async (pageIds) => {
      fetchedIds = pageIds;
      return pageIds.map((pageId) => ({
        pageId,
        title: `Verified ${pageId}`,
        url: `https://example.atlassian.net/wiki/pages/${pageId}`,
      }));
    },
    canEditDecision: async () => true,
  });

  const results = await service.getAccessiblePagesForDecisions([
    {
      confluencePages: [
        { pageId: '123', title: 'Stale title', linkedAt: '2026-01-01' },
        { pageId: '456', title: 'Stale title', linkedAt: '2026-01-02' },
      ],
    },
    {
      confluencePages: [
        { pageId: '123', title: 'Duplicate page', linkedAt: '2026-01-03' },
      ],
    },
  ]);

  assert.deepEqual(fetchedIds, ['123', '456']);
  assert.deepEqual(results.map((result) => result.pages.map((page) => page.title)), [
    ['Verified 123', 'Verified 456'],
    ['Verified 123'],
  ]);
  assert.equal(results[1].pages[0].linkedAt, '2026-01-03');
});

test('decisions without linked pages remain valid', async () => {
  const { service } = makeService({
    initialDecision: { id: 'DEC-1', issueKey: 'AT-1' },
  });

  assert.deepEqual(await service.getDecisionPages('DEC-1'), {
    pages: [],
    verificationFailed: false,
    hasUnavailablePages: false,
  });
});

test('removes unavailable links without returning their restricted metadata', async () => {
  const { service, getStoredDecision } = makeService({
    initialDecision: {
      id: 'DEC-1',
      issueKey: 'AT-1',
      confluencePages: [
        {
          pageId: '123',
          title: 'Accessible page',
          url: 'https://example.atlassian.net/wiki/pages/123',
          linkedAt: '2026-12-15T00:00:00.000Z',
        },
        {
          pageId: '456',
          title: 'Restricted title',
          url: 'https://example.atlassian.net/wiki/pages/456',
          linkedAt: '2026-12-15T00:00:00.000Z',
        },
      ],
    },
    fetchPage: async (pageId) =>
      pageId === '123'
        ? {
            pageId,
            title: 'Accessible page',
            url: 'https://example.atlassian.net/wiki/pages/123',
            spaceName: 'Engineering',
            spaceKey: 'ENG',
          }
        : null,
  });

  const result = await service.unlinkUnavailablePages('DEC-1');

  assert.deepEqual(result, { removed: 1 });
  assert.deepEqual(
    getStoredDecision().confluencePages.map((page) => page.pageId),
    ['123']
  );
  assert.equal(JSON.stringify(getStoredDecision()).includes('Restricted title'), false);
});

test('stops revalidation after a Forge authentication failure', async () => {
  const requestedPageIds = [];
  const { service } = makeService({
    initialDecision: {
      id: 'DEC-1',
      issueKey: 'AT-1',
      confluencePages: [
        { pageId: '123', title: 'Page 123', url: 'https://example.atlassian.net/wiki/pages/123' },
        { pageId: '456', title: 'Page 456', url: 'https://example.atlassian.net/wiki/pages/456' },
      ],
    },
    fetchPage: async (pageId) => {
      requestedPageIds.push(pageId);
      const error = new Error('Authentication Required');
      error.name = 'NEEDS_AUTHENTICATION_ERR';
      error.status = 401;
      throw error;
    },
  });

  const result = await service.getDecisionPages('DEC-1');

  assert.deepEqual(requestedPageIds, ['123']);
  assert.deepEqual(result, {
    pages: [],
    verificationFailed: true,
    hasUnavailablePages: false,
  });
});

test('rejects linking when the current user cannot read the Confluence page', async () => {
  const initialDecision = {
    id: 'DEC-1',
    issueKey: 'AT-1',
  };
  const { service, getStoredDecision } = makeService({
    initialDecision,
    fetchPage: async () => null,
  });

  await assert.rejects(
    service.linkPages('DEC-1', ['123']),
    /unavailable or you do not have permission/
  );
  assert.deepEqual(getStoredDecision(), initialDecision);
});

test('does not change links when the current user cannot edit the Jira issue', async () => {
  const initialDecision = {
    id: 'DEC-1',
    issueKey: 'AT-1',
  };
  let fetchCalled = false;
  const { service, getStoredDecision } = makeService({
    initialDecision,
    fetchPage: async () => {
      fetchCalled = true;
      return null;
    },
    canEditDecision: async () => false,
  });

  await assert.rejects(
    service.linkPages('DEC-1', ['123']),
    /permission to edit the linked Jira issue/
  );
  await assert.rejects(
    service.unlinkPage('DEC-1', '123'),
    /permission to edit the linked Jira issue/
  );
  await assert.rejects(
    service.unlinkUnavailablePages('DEC-1'),
    /permission to edit the linked Jira issue/
  );
  assert.equal(fetchCalled, false);
  assert.deepEqual(getStoredDecision(), initialDecision);
});

test('does not fetch or persist Confluence pages when Jira permission verification fails', async () => {
  const initialDecision = {
    id: 'DEC-1',
    issueKey: 'AT-1',
  };
  let fetchCalled = false;
  const { service, getStoredDecision } = makeService({
    initialDecision,
    fetchPage: async () => {
      fetchCalled = true;
      return null;
    },
    canEditDecision: async () => {
      throw new Error('Jira permission verification failed (HTTP 400).');
    },
  });

  await assert.rejects(
    service.linkPages('DEC-1', ['123']),
    /Jira permission verification failed \(HTTP 400\)/
  );
  assert.equal(fetchCalled, false);
  assert.deepEqual(getStoredDecision(), initialDecision);
});
