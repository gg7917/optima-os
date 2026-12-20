const PAGE_SIZE = 20;
const MAX_START = 1000;
const MIN_SEARCH_LENGTH = 2;
const MAX_SEARCH_LENGTH = 200;
const MAX_EXCERPT_LENGTH = 320;
const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/;

const errorResult = (code, message) => ({
  results: [],
  hasMore: false,
  nextStart: null,
  error: { code, message },
});

const plainText = (value, limit) => {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
};

const escapeCqlValue = (value) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

const issueKeyIndex = (value, issueKey) => {
  if (typeof value !== 'string') return -1;
  const escapedKey = issueKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(^|[^A-Z0-9-])${escapedKey}(?=$|[^A-Z0-9-])`, 'i').exec(value);
  return match ? match.index + match[1].length : -1;
};

const rankIssueKeyResults = (pages, issueKey) =>
  pages
    .map((page, index) => ({
      page,
      index,
      titleIndex: issueKeyIndex(page.title, issueKey),
      excerptIndex: issueKeyIndex(page.excerpt, issueKey),
    }))
    .filter(({ titleIndex, excerptIndex }) => titleIndex >= 0 || excerptIndex >= 0)
    .sort((left, right) => {
      const leftHasTitleMatch = left.titleIndex >= 0;
      const rightHasTitleMatch = right.titleIndex >= 0;
      if (leftHasTitleMatch !== rightHasTitleMatch) return leftHasTitleMatch ? -1 : 1;

      const leftPosition = leftHasTitleMatch ? left.titleIndex : left.excerptIndex;
      const rightPosition = rightHasTitleMatch ? right.titleIndex : right.excerptIndex;
      return leftPosition - rightPosition || left.index - right.index;
    })
    .map(({ page, titleIndex }) => ({
      ...page,
      relevanceLabel: titleIndex >= 0 ? 'Exact issue match' : 'Mentioned in page',
    }));

const startFromNextLink = (nextLink) => {
  if (typeof nextLink !== 'string') return null;
  try {
    const url = new URL(nextLink, 'https://confluence.invalid');
    const start = Number(url.searchParams.get('start'));
    return Number.isInteger(start) && start >= 0 ? start : null;
  } catch (error) {
    return null;
  }
};

const canonicalPageUrl = (page, responseLinks, expectedOrigin) => {
  const pageLinks = page && page._links;
  const base = (pageLinks && pageLinks.base) || (responseLinks && responseLinks.base);
  const webui = pageLinks && pageLinks.webui;
  if (typeof base !== 'string' || typeof webui !== 'string') return null;

  try {
    const baseUrl = new URL(base);
    if (
      baseUrl.protocol !== 'https:' ||
      (expectedOrigin && baseUrl.origin !== expectedOrigin)
    ) {
      return null;
    }

    const pageUrl = new URL(webui, baseUrl);
    if (pageUrl.protocol !== 'https:' || pageUrl.origin !== baseUrl.origin) return null;

    const basePath = baseUrl.pathname.replace(/\/+$/, '');
    if (
      basePath &&
      pageUrl.pathname !== basePath &&
      !pageUrl.pathname.startsWith(`${basePath}/`)
    ) {
      pageUrl.pathname = `${basePath}/${pageUrl.pathname.replace(/^\/+/, '')}`;
    }

    return pageUrl.href;
  } catch (error) {
    return null;
  }
};

export const mapConfluencePageMetadata = (
  page,
  responseLinks,
  expectedOrigin
) => {
  const id = page && page.id !== undefined ? String(page.id).trim() : '';
  const title = plainText(page && page.title, 300);
  if (!id || !title) return null;

  const rawSpace = page && page.space;
  const space = rawSpace
    ? {
        id: rawSpace.id !== undefined ? String(rawSpace.id) : null,
        key: plainText(rawSpace.key, 100) || null,
        name: plainText(rawSpace.name, 160) || null,
      }
    : null;

  return {
    id,
    title,
    space,
    url: canonicalPageUrl(page, responseLinks, expectedOrigin),
  };
};

export const createConfluencePageLookup = (requestConfluence) => async (pageIds) => {
  if (
    !Array.isArray(pageIds) ||
    !pageIds.every((pageId) => typeof pageId === 'string' && /^\d+$/.test(pageId))
  ) {
    return { pages: [], responseLinks: null, httpStatus: null };
  }

  const uniquePageIds = Array.from(new Set(pageIds));
  const pages = [];
  let responseLinks = null;
  let httpStatus = null;

  for (let offset = 0; offset < uniquePageIds.length; offset += PAGE_SIZE) {
    const batch = uniquePageIds.slice(offset, offset + PAGE_SIZE);
    const cql = `type = page AND id in (${batch.join(', ')})`;
    const response = await requestConfluence({
      cql,
      start: 0,
      limit: batch.length,
    });
    httpStatus = response && response.status;
    if (!response || !response.ok) {
      if (httpStatus === 403 || httpStatus === 404) continue;

      const error = new Error('Could not verify access to the Confluence pages.');
      error.name = 'ConfluencePageLookupError';
      error.status = httpStatus;
      error.code = `HTTP_${httpStatus || 'UNKNOWN'}`;
      throw error;
    }

    let data;
    try {
      data = await response.json();
    } catch (cause) {
      const error = new Error('Confluence returned an unreadable page lookup response.');
      error.name = 'ConfluencePageLookupError';
      error.code = 'INVALID_RESPONSE';
      throw error;
    }
    if (!data || !Array.isArray(data.results)) {
      const error = new Error('Confluence returned an unexpected page lookup response.');
      error.name = 'ConfluencePageLookupError';
      error.code = 'INVALID_RESPONSE';
      throw error;
    }

    const requestedIds = new Set(batch);
    pages.push(
      ...data.results.filter(
        (page) => page && requestedIds.has(String(page.id))
      )
    );
    responseLinks = data._links || responseLinks;
  }

  return { pages, responseLinks, httpStatus };
};

const mapPage = (page, responseLinks, expectedOrigin) => {
  const metadata = mapConfluencePageMetadata(page, responseLinks, expectedOrigin);
  return metadata
    ? { ...metadata, excerpt: plainText(page.excerpt, MAX_EXCERPT_LENGTH) }
    : null;
};

const messageForStatus = (status) => {
  if (status === 401 || status === 403) {
    return {
      code: 'FORBIDDEN',
      message: 'You do not have permission to search or view these Confluence pages.',
    };
  }
  if (status === 429) {
    return {
      code: 'RATE_LIMITED',
      message: 'Confluence is rate limiting searches. Please wait a moment and try again.',
    };
  }
  if (status === 400) {
    return {
      code: 'INVALID_QUERY',
      message: 'Confluence could not process that search. Try a different term.',
    };
  }
  if (status >= 500) {
    return {
      code: 'SERVICE_UNAVAILABLE',
      message: 'Confluence search is temporarily unavailable. Please try again later.',
    };
  }
  return {
    code: 'API_ERROR',
    message: `Confluence search failed (HTTP ${status || 'unknown'}). Please try again.`,
  };
};

export const createConfluencePageSearch = (
  requestConfluence,
  getExpectedOrigin
) => async (payload) => {
  const searchTerm =
    payload && typeof payload.searchTerm === 'string' ? payload.searchTerm.trim() : '';
  if (
    searchTerm.length < MIN_SEARCH_LENGTH ||
    searchTerm.length > MAX_SEARCH_LENGTH ||
    /[\u0000-\u001f\u007f]/.test(searchTerm)
  ) {
    return errorResult(
      'INVALID_INPUT',
      `Enter a search term between ${MIN_SEARCH_LENGTH} and ${MAX_SEARCH_LENGTH} characters.`
    );
  }

  const requestedStart = payload && payload.start !== undefined ? Number(payload.start) : 0;
  if (
    !Number.isInteger(requestedStart) ||
    requestedStart < 0 ||
    requestedStart > MAX_START
  ) {
    return errorResult('INVALID_PAGE', 'That result page is not valid. Start a new search.');
  }

  const issueKey = ISSUE_KEY_PATTERN.test(searchTerm) ? searchTerm : null;
  const cqlSearchTerm = issueKey
    ? escapeCqlValue(`"${issueKey}"`)
    : escapeCqlValue(searchTerm);
  const cql = `type = page AND text ~ "${cqlSearchTerm}"`;
  let response;
  try {
    response = await requestConfluence({
      cql,
      start: requestedStart,
      limit: PAGE_SIZE,
    });
  } catch (error) {
    return errorResult(
      'SERVICE_UNAVAILABLE',
      'Could not reach Confluence. Please try again later.'
    );
  }

  if (!response || !response.ok) {
    const apiError = messageForStatus(response && response.status);
    return errorResult(apiError.code, apiError.message);
  }

  let data;
  try {
    data = await response.json();
  } catch (error) {
    return errorResult(
      'INVALID_RESPONSE',
      'Confluence returned an unreadable search response. Please try again.'
    );
  }

  if (!data || !Array.isArray(data.results)) {
    return errorResult(
      'INVALID_RESPONSE',
      'Confluence returned an unexpected search response. Please try again.'
    );
  }

  let expectedOrigin;
  if (typeof getExpectedOrigin === 'function') {
    try {
      expectedOrigin = await getExpectedOrigin();
      const parsedOrigin = new URL(expectedOrigin);
      if (parsedOrigin.protocol !== 'https:' || parsedOrigin.origin !== expectedOrigin) {
        throw new Error('Invalid expected site origin.');
      }
    } catch (error) {
      return errorResult(
        'SITE_UNAVAILABLE',
        'Could not verify the Confluence site. Please try again later.'
      );
    }
  }

  const mappedResults = data.results
    .map((page) => mapPage(page, data._links, expectedOrigin))
    .filter((page) => page !== null);
  const results = issueKey
    ? rankIssueKeyResults(mappedResults, issueKey)
    : mappedResults;
  const nextLink = data._links && data._links.next;
  const fallbackStart =
    requestedStart +
    (Number.isInteger(data.size) && data.size > 0 ? data.size : data.results.length);
  const nextStart = startFromNextLink(nextLink);
  const paginationStart = nextStart === null ? fallbackStart : nextStart;
  const hasMore = Boolean(
    nextLink && paginationStart > requestedStart && paginationStart <= MAX_START
  );

  return {
    results,
    hasMore,
    nextStart: hasMore ? paginationStart : null,
    error: null,
  };
};
