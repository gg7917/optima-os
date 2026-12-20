import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../src/confluence-search.js', import.meta.url), 'utf8');
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { createConfluencePageLookup, createConfluencePageSearch } = await import(sourceUrl);

const response = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

test('returns safe page metadata and an excerpt for a successful search', async () => {
  let request;
  const search = createConfluencePageSearch(async (params) => {
    request = params;
    return response(200, {
      results: [
        {
          id: '12345',
          title: 'Release checklist',
          space: { id: '42', key: 'ENG', name: 'Engineering' },
          excerpt: '<p>Review <strong>release</strong> dates.</p>',
          body: { storage: { value: 'must not be returned' } },
          _links: {
            base: 'https://example.atlassian.net/wiki',
            webui: '/spaces/ENG/pages/12345/Release+checklist',
          },
        },
      ],
      _links: { base: 'https://example.atlassian.net/wiki' },
    });
  });

  const result = await search({ searchTerm: 'release plan' });

  assert.equal(request.cql, 'type = page AND text ~ "release plan"');
  assert.equal(request.start, 0);
  assert.equal(request.limit, 20);
  assert.deepEqual(result.results[0], {
    id: '12345',
    title: 'Release checklist',
    space: { id: '42', key: 'ENG', name: 'Engineering' },
    url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/12345/Release+checklist',
    excerpt: 'Review release dates.',
  });
  assert.equal('body' in result.results[0], false);
  assert.equal(result.error, null);
});

test('looks up multiple exact page IDs in one user-authorized CQL request', async () => {
  let request;
  const lookup = createConfluencePageLookup(async (params) => {
    request = params;
    return response(200, {
      results: [
        { id: '789', title: 'Unrequested page' },
        { id: '123', title: 'Selected page' },
        { id: '456', title: 'Second selected page' },
      ],
      _links: { base: 'https://example.atlassian.net/wiki' },
    });
  });

  const result = await lookup(['123', '456']);

  assert.deepEqual(request, {
    cql: 'type = page AND id in (123, 456)',
    start: 0,
    limit: 2,
  });
  assert.deepEqual(result.pages.map((page) => page.id), ['123', '456']);
  assert.equal(result.httpStatus, 200);
  assert.deepEqual(result.responseLinks, {
    base: 'https://example.atlassian.net/wiki',
  });
});

test('does not make a lookup request for invalid page IDs', async () => {
  let called = false;
  const lookup = createConfluencePageLookup(async () => {
    called = true;
    return response(200, { results: [] });
  });

  assert.deepEqual(await lookup(['123', '123 OR type = space']), {
    pages: [],
    responseLinks: null,
    httpStatus: null,
  });
  assert.equal(called, false);
});

test('returns no pages for inaccessible or deleted IDs and preserves authentication failures', async (t) => {
  for (const status of [403, 404]) {
    await t.test(`HTTP ${status}`, async () => {
      const lookup = createConfluencePageLookup(async () =>
        response(status, {})
      );
      const result = await lookup(['123']);
      assert.deepEqual(result.pages, []);
      assert.equal(result.httpStatus, status);
    });
  }

  await t.test('authentication error', async () => {
    const authError = new Error('Authentication Required');
    authError.name = 'NEEDS_AUTHENTICATION_ERR';
    authError.status = 401;
    const lookup = createConfluencePageLookup(async () => {
      throw authError;
    });

    await assert.rejects(lookup(['123']), (error) => error === authError);
  });
});

test('splits lookups into bounded batches', async () => {
  const requests = [];
  const lookup = createConfluencePageLookup(async (params) => {
    requests.push(params);
    const pageIds = [...params.cql.matchAll(/\d+/g)].map((match) => match[0]);
    return response(200, {
      results: pageIds.map((id) => ({ id, title: `Page ${id}` })),
    });
  });

  const pageIds = Array.from({ length: 21 }, (_, index) => String(index + 1));
  const result = await lookup(pageIds);

  assert.equal(requests.length, 2);
  assert.equal(requests[0].limit, 20);
  assert.equal(requests[1].limit, 1);
  assert.equal(result.pages.length, 21);
});

test('searches for a Jira issue key as an escaped CQL phrase', async () => {
  let request;
  const search = createConfluencePageSearch(async (params) => {
    request = params;
    return response(200, { results: [], _links: {} });
  });

  await search({ searchTerm: 'OPS-42' });

  assert.equal(request.cql, 'type = page AND text ~ "\\"OPS-42\\""');
});

test('matches AT-1 but excludes similar issue keys AT-10 and AT-11', async () => {
  const search = createConfluencePageSearch(async () =>
    response(200, {
      results: [
        { id: '1', title: 'AT-10 migration', excerpt: 'Details for AT-10.' },
        { id: '2', title: 'AT-1 decision', excerpt: 'Details for AT-1.' },
        { id: '3', title: 'AT-11 follow-up', excerpt: 'Details for AT-11.' },
      ],
      _links: {},
    })
  );

  const result = await search({ searchTerm: 'AT-1' });

  assert.deepEqual(result.results.map((page) => page.id), ['2']);
  assert.equal(result.results[0].relevanceLabel, 'Exact issue match');
});

test('ranks exact title matches before multiple page mentions', async () => {
  const search = createConfluencePageSearch(async () =>
    response(200, {
      results: [
        { id: '1', title: 'Project overview', excerpt: 'Reference notes mention AT-1.' },
        { id: '2', title: 'AT-1 decision record', excerpt: 'Decision details.' },
        { id: '3', title: 'Implementation notes', excerpt: 'AT-1 is the linked issue.' },
      ],
      _links: {},
    })
  );

  const result = await search({ searchTerm: 'AT-1' });

  assert.deepEqual(result.results.map((page) => page.id), ['2', '3', '1']);
  assert.deepEqual(
    result.results.map((page) => page.relevanceLabel),
    ['Exact issue match', 'Mentioned in page', 'Mentioned in page']
  );
});

test('ranks prominent excerpt mentions before incidental mentions', async () => {
  const search = createConfluencePageSearch(async () =>
    response(200, {
      results: [
        { id: '1', title: 'Reference notes', excerpt: 'Background details precede this AT-1 mention.' },
        { id: '2', title: 'Issue details', excerpt: 'AT-1 is discussed first.' },
      ],
      _links: {},
    })
  );

  const result = await search({ searchTerm: 'AT-1' });

  assert.deepEqual(result.results.map((page) => page.id), ['2', '1']);
});

test('continues issue-key pagination when a batch has no verified exact matches', async () => {
  const search = createConfluencePageSearch(async ({ start }) => {
    if (start === 0) {
      return response(200, {
        results: [{ id: '10', title: 'AT-10 migration', excerpt: 'Details for AT-10.' }],
        size: 1,
        _links: { next: '/wiki/rest/api/content/search?start=1' },
      });
    }

    return response(200, {
      results: [{ id: '1', title: 'AT-1 decision', excerpt: 'Details for AT-1.' }],
      _links: {},
    });
  });

  const first = await search({ searchTerm: 'AT-1' });
  const second = await search({ searchTerm: 'AT-1', start: first.nextStart });

  assert.deepEqual(first.results, []);
  assert.equal(first.hasMore, true);
  assert.equal(first.nextStart, 1);
  assert.deepEqual(second.results.map((page) => page.id), ['1']);
  assert.equal(second.hasMore, false);
});

test('escapes CQL string input and does not allow query injection', async () => {
  let request;
  const search = createConfluencePageSearch(async (params) => {
    request = params;
    return response(200, { results: [], _links: {} });
  });

  await search({ searchTerm: '" OR type = blogpost' });

  assert.equal(
    request.cql,
    'type = page AND text ~ "\\" OR type = blogpost"'
  );
});

test('returns an empty result set when no pages match', async () => {
  const search = createConfluencePageSearch(async () =>
    response(200, { results: [], _links: {} })
  );

  const result = await search({ searchTerm: 'no matching page' });

  assert.deepEqual(result.results, []);
  assert.equal(result.hasMore, false);
  assert.equal(result.nextStart, null);
  assert.equal(result.error, null);
});

test('ordinary keyword searches preserve API results without issue-key filtering', async () => {
  let request;
  const search = createConfluencePageSearch(async (params) => {
    request = params;
    return response(200, {
      results: [
        { id: '1', title: 'Release notes', excerpt: 'General delivery notes.' },
        { id: '2', title: 'AT-10 migration', excerpt: 'A separate issue.' },
      ],
      _links: {},
    });
  });

  const result = await search({ searchTerm: 'release plan' });

  assert.equal(request.cql, 'type = page AND text ~ "release plan"');
  assert.deepEqual(result.results.map((page) => page.id), ['1', '2']);
  assert.equal(result.results.some((page) => page.relevanceLabel), false);
});

test('does not expose page links that point outside the Confluence site', async () => {
  const search = createConfluencePageSearch(async () =>
    response(200, {
      results: [
        {
          id: '12345',
          title: 'External link',
          _links: {
            base: 'https://example.atlassian.net/wiki',
            webui: 'https://malicious.example/page',
          },
        },
      ],
      _links: {},
    })
  );

  const result = await search({ searchTerm: 'planning' });

  assert.equal(result.results[0].url, null);
});

test('rejects page URLs whose base does not match the current Atlassian site', async () => {
  const search = createConfluencePageSearch(
    async () =>
      response(200, {
        results: [
          {
            id: '12345',
            title: 'Unexpected tenant',
            _links: {
              base: 'https://other.atlassian.net/wiki',
              webui: '/spaces/ENG/pages/12345',
            },
          },
        ],
        _links: {},
      }),
    async () => 'https://example.atlassian.net'
  );

  const result = await search({ searchTerm: 'planning' });

  assert.equal(result.results[0].url, null);
});

test('rejects invalid search input without calling Confluence', async () => {
  let called = false;
  const search = createConfluencePageSearch(async () => {
    called = true;
    return response(200, { results: [], _links: {} });
  });

  for (const searchTerm of ['', ' ', 'x', 'a'.repeat(201), 'bad\nterm']) {
    const result = await search({ searchTerm });
    assert.equal(result.error.code, 'INVALID_INPUT');
    assert.deepEqual(result.results, []);
  }
  assert.equal(called, false);
});

test('returns a next offset only when the API reports another page', async () => {
  const requests = [];
  const search = createConfluencePageSearch(async (params) => {
    requests.push(params);
    if (params.start > 0) {
      return response(200, { results: [], _links: {} });
    }
    return response(200, {
      results: Array.from({ length: 20 }, (_, index) => ({
        id: String(index),
        title: `Page ${index}`,
      })),
      size: 20,
      _links: { next: '/wiki/rest/api/content/search?start=20' },
    });
  });

  const first = await search({ searchTerm: 'planning' });
  const second = await search({ searchTerm: 'planning', start: first.nextStart });

  assert.equal(first.hasMore, true);
  assert.equal(first.nextStart, 20);
  assert.equal(requests[1].start, 20);
  assert.equal(second.hasMore, false);
});

test('handles permission, rate-limit, and service errors without exposing response bodies', async (t) => {
  const cases = [
    [403, 'FORBIDDEN'],
    [401, 'FORBIDDEN'],
    [400, 'INVALID_QUERY'],
    [429, 'RATE_LIMITED'],
    [503, 'SERVICE_UNAVAILABLE'],
  ];

  for (const [status, code] of cases) {
    await t.test(`HTTP ${status}`, async () => {
      const search = createConfluencePageSearch(async () =>
        response(status, { message: 'private server response' })
      );

      const result = await search({ searchTerm: 'planning' });

      assert.equal(result.error.code, code);
      assert.equal(result.error.message.includes('private server response'), false);
      assert.deepEqual(result.results, []);
    });
  }
});

test('handles network and malformed response failures explicitly', async (t) => {
  await t.test('network failure', async () => {
    const search = createConfluencePageSearch(async () => {
      throw new Error('private transport detail');
    });

    const result = await search({ searchTerm: 'planning' });

    assert.equal(result.error.code, 'SERVICE_UNAVAILABLE');
    assert.equal(result.error.message.includes('private transport detail'), false);
  });

  await t.test('malformed response', async () => {
    const search = createConfluencePageSearch(async () =>
      response(200, { unexpected: true })
    );

    const result = await search({ searchTerm: 'planning' });

    assert.equal(result.error.code, 'INVALID_RESPONSE');
  });
});
