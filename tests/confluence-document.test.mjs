import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createConfluenceDocumentReader } from '../src/confluence-document.mjs';

const response = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

const samplePage = (id = '123') => ({
  id,
  title: 'Release plan',
  space: { id: '42', key: 'ENG', name: 'Engineering' },
  history: {
    createdBy: { displayName: 'Lee Example' },
    lastUpdated: { when: '2026-12-16T08:30:00.000Z' },
  },
  version: { number: 7 },
  body: {
    storage: {
      value:
        '<h1>Release plan</h1><p>Must ship by 2026-12-20.</p><p>Owner: Lee</p><p>Depends on API-2.</p>',
    },
  },
  _links: {
    base: 'https://example.atlassian.net/wiki',
    webui: '/spaces/ENG/pages/123/Release+plan',
  },
});

const searchResponse = (page) => ({
  results: page ? [page] : [],
  _links: {},
});

test('reads an authorized page and returns metadata, readable content and evidence', async () => {
  let request;
  const readPage = createConfluenceDocumentReader(async (value) => {
    request = value;
    return response(200, searchResponse(samplePage()));
  });

  const result = await readPage({ pageId: '123' });

  assert.deepEqual(request, { pageId: '123' });
  assert.equal(result.error, null);
  assert.deepEqual(
    {
      pageId: result.document.pageId,
      title: result.document.title,
      space: result.document.space,
      author: result.document.author,
      lastUpdatedAt: result.document.lastUpdatedAt,
      url: result.document.url,
    },
    {
      pageId: '123',
      title: 'Release plan',
      space: { id: '42', key: 'ENG', name: 'Engineering' },
      author: 'Lee Example',
      lastUpdatedAt: '2026-12-16T08:30:00.000Z',
      url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/123/Release+plan',
    }
  );
  assert.match(result.document.content, /Must ship by 2026-12-20/);
  assert.deepEqual(result.document.insights.dates, ['2026-12-20']);
  assert.equal(JSON.stringify(result).includes('<h1>'), false);
});

test('rejects invalid IDs without making a Confluence request', async () => {
  let called = false;
  const readPage = createConfluenceDocumentReader(async () => {
    called = true;
    return response(200, samplePage());
  });

  const result = await readPage({ pageId: '123 OR type=space' });
  assert.equal(result.error.code, 'INVALID_PAGE_ID');
  assert.equal(called, false);
});

test('reports restricted, missing, deleted, rate-limited and server-error pages explicitly', async (t) => {
  const cases = [
    [401, 'UNAUTHORIZED', 'authentication_failure'],
    [403, 'FORBIDDEN', 'permission_denied'],
    [404, 'NOT_FOUND', 'page_not_found_or_inaccessible'],
    [400, 'API_ERROR', 'confluence_api_error'],
    [429, 'RATE_LIMITED', 'rate_limited'],
    [503, 'SERVICE_UNAVAILABLE', 'confluence_api_error'],
  ];
  for (const [status, code, category] of cases) {
    await t.test(`HTTP ${status}`, async () => {
      const diagnostics = [];
      const readPage = createConfluenceDocumentReader(async () => response(status, {}));
      const result = await readPage(
        { pageId: '123' },
        { reportFailure: (event) => diagnostics.push(event) }
      );
      assert.equal(result.document, null);
      assert.equal(result.error.code, code);
      assert.equal(diagnostics[0].category, category);
      assert.equal(diagnostics[0].httpStatus, status);
    });
  }
});

test('reports missing Forge invocation context without making an API request', async () => {
  let called = false;
  const diagnostics = [];
  const readPage = createConfluenceDocumentReader(async () => {
    called = true;
    return response(200, samplePage());
  });

  const result = await readPage(
    { pageId: '123' },
    {
      hasInvocationContext: false,
      reportFailure: (event) => diagnostics.push(event),
    }
  );
  assert.equal(result.error.code, 'MISSING_INVOCATION_CONTEXT');
  assert.equal(called, false);
  assert.deepEqual(diagnostics, [{ category: 'missing_invocation_context' }]);
});

test('distinguishes Forge authentication failures and reports safe diagnostics', async (t) => {
  await t.test('missing current-user authentication context', async () => {
    const authError = new Error('Authentication Required token=private-value');
    authError.name = 'NEEDS_AUTHENTICATION_ERR';
    authError.status = 401;
    authError.serviceKey = 'atlassian-token-service-key';
    const diagnostics = [];
    const readPage = createConfluenceDocumentReader(async () => {
      throw authError;
    });

    const result = await readPage(
      { pageId: '123' },
      {
        invocationId: 'invoke-123',
        reportFailure: (event) => diagnostics.push(event),
      }
    );
    assert.equal(result.error.code, 'AUTHENTICATION_FAILED');
    assert.match(result.error.message, /NEEDS_AUTHENTICATION_ERR/);
    assert.match(result.error.message, /invoke-123/);
    assert.deepEqual(diagnostics, [
      {
        category: 'authentication_failure',
        httpStatus: 401,
        errorName: 'NEEDS_AUTHENTICATION_ERR',
        authService: 'atlassian-token-service-key',
      },
    ]);
    assert.equal(JSON.stringify(diagnostics).includes('Authentication Required'), false);
    assert.equal(JSON.stringify(diagnostics).includes('private-value'), false);
  });

  await t.test('required app scopes are reported without exposing error details', async () => {
    const authError = new Error('Authentication Required');
    authError.name = 'NEEDS_AUTHENTICATION_ERR';
    authError.options = { scopes: ['read:page:confluence', 'read:page:confluence'] };
    const diagnostics = [];
    const readPage = createConfluenceDocumentReader(async () => {
      throw authError;
    });

    const result = await readPage(
      { pageId: '123' },
      { reportFailure: (event) => diagnostics.push(event) }
    );
    assert.equal(result.error.code, 'MISSING_APP_SCOPES');
    assert.match(result.error.message, /read:page:confluence/);
    assert.doesNotMatch(result.error.message, /Authentication Required/);
    assert.deepEqual(diagnostics[0].requiredScopes, ['read:page:confluence']);
  });

  await t.test('HTTP 401 remains distinct from permission denial', async () => {
    const readPage = createConfluenceDocumentReader(async () => response(401, {}));
    const result = await readPage({ pageId: '123' });
    assert.equal(result.error.code, 'UNAUTHORIZED');
    assert.match(result.error.message, /HTTP 401/);
  });
});

test('backend page reader calls Forge asUser directly inside its resolver context', async () => {
  const source = await readFile(new URL('../src/backend.js', import.meta.url), 'utf8');
  const handler = source.match(
    /resolver\.define\('getConfluencePage',([\s\S]*?)\n\}\);/
  );
  assert.ok(handler);
  assert.match(handler[1], /\{\s*payload,\s*context\s*\}/);
  assert.match(handler[1], /api\s*\.asUser\(\)\s*\.requestConfluence/);
  assert.match(handler[1], /\/wiki\/rest\/api\/content\/search\?cql=\$\{cql\}/);
  assert.match(handler[1], /type = page AND id in \(\$\{pageId\}\)/);
  assert.match(handler[1], /expand=\$\{CONFLUENCE_PAGE_EXPANSIONS\}/);
  assert.match(handler[1], /hasInvocationContext:\s*hasCurrentUserContext/);
  assert.match(handler[1], /reportFailure:\s*reportConfluenceDocumentFailure/);
  const logger = source.match(
    /const reportConfluenceDocumentFailure =([\s\S]*?)\nconst hasJiraPermission/
  );
  assert.ok(logger);
  assert.match(logger[1], /optima\.confluence_document_read/);
  assert.match(logger[1], /currentUserContextPresent/);
  assert.doesNotMatch(logger[1], /failure\.message|pageId|documentContent|accessToken/i);
});

test('missing document fields are invalid responses, not authentication errors', async () => {
  const page = samplePage();
  delete page.history;
  delete page.space;
  const readPage = createConfluenceDocumentReader(async () =>
    response(200, searchResponse(page))
  );

  const result = await readPage({ pageId: '123' });
  assert.equal(result.error, null);
  assert.equal(result.document.author, null);
  assert.equal(result.document.space, null);
});

test('a malformed or absent document body is not classified as authentication failure', async () => {
  const readPage = createConfluenceDocumentReader(async () => response(200, {
    ...searchResponse({ ...samplePage(), body: null }),
  }));
  const result = await readPage({ pageId: '123' });
  assert.equal(result.error.code, 'INVALID_RESPONSE');
  assert.notEqual(result.error.code, 'AUTHENTICATION_FAILED');
});

test('bounds large page content and reports truncation', async () => {
  const page = samplePage();
  page.body.storage.value = `<p>${'large content '.repeat(5_000)}</p>`;
  const readPage = createConfluenceDocumentReader(async () =>
    response(200, searchResponse(page))
  );

  const result = await readPage({ pageId: '123' });
  assert.equal(result.document.content.length, 40_000);
  assert.equal(result.document.truncated, true);
});

test('reports malformed document responses and network errors', async (t) => {
  await t.test('missing body', async () => {
    const page = samplePage();
    delete page.body;
    const readPage = createConfluenceDocumentReader(async () =>
      response(200, searchResponse(page))
    );
    const result = await readPage({ pageId: '123' });
    assert.equal(result.error.code, 'INVALID_RESPONSE');
  });

  await t.test('network failure', async () => {
    const readPage = createConfluenceDocumentReader(async () => {
      throw new Error('network unavailable');
    });
    const result = await readPage({ pageId: '123' });
    assert.equal(result.error.code, 'SERVICE_UNAVAILABLE');
  });
});

test('treats a successful exact-ID search with no page as inaccessible or deleted', async () => {
  const diagnostics = [];
  const readPage = createConfluenceDocumentReader(async () =>
    response(200, searchResponse(null))
  );
  const result = await readPage(
    { pageId: '123' },
    { reportFailure: (event) => diagnostics.push(event) }
  );
  assert.equal(result.error.code, 'NOT_FOUND');
  assert.equal(diagnostics[0].category, 'page_not_found_or_inaccessible');
});

