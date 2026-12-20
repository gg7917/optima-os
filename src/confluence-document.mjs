import { mapConfluencePageMetadata } from './confluence-search.js';
import {
  extractDocumentInsights,
  normalizeDocumentBody,
} from './document-intelligence.mjs';

const PAGE_ID_PATTERN = /^\d{1,20}$/;
const SAFE_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

const errorResult = (code, message) => ({ document: null, error: { code, message } });
const reportFailure = (options, category, details = {}) => {
  if (typeof options.reportFailure === 'function') {
    options.reportFailure({ category, ...details });
  }
};

const errorForStatus = (status) => {
  if (status === 401) {
    return {
      code: 'UNAUTHORIZED',
      category: 'authentication_failure',
      message: 'Confluence returned HTTP 401 for this current-user request.',
    };
  }
  if (status === 403) {
    return {
      code: 'FORBIDDEN',
      category: 'permission_denied',
      message: 'You do not have permission to read this Confluence page.',
    };
  }
  if (status === 404) {
    return {
      code: 'NOT_FOUND',
      category: 'page_not_found_or_inaccessible',
      message: 'This Confluence page was not found or has been deleted.',
    };
  }
  if (status === 429) {
    return {
      code: 'RATE_LIMITED',
      category: 'rate_limited',
      message: 'Confluence is rate limiting document reads. Wait a moment, then try again.',
    };
  }
  if (status >= 500) {
    return {
      code: 'SERVICE_UNAVAILABLE',
      category: 'confluence_api_error',
      message: 'Confluence is temporarily unavailable. Try again later.',
    };
  }
  return {
    code: 'API_ERROR',
    category: 'confluence_api_error',
    message: `Confluence could not return this page (HTTP ${status || 'unknown'}).`,
  };
};

const isForgeAuthenticationError = (error) =>
  error &&
  (error.name === 'NEEDS_AUTHENTICATION_ERR' ||
    error.code === 'NEEDS_AUTHENTICATION_ERR');

const safeErrorDetails = (error) => {
  const details = {};
  if (Number.isInteger(error && error.status)) {
    details.httpStatus = error.status;
  }
  for (const [source, target] of [
    ['name', 'errorName'],
    ['code', 'errorCode'],
    ['serviceKey', 'authService'],
  ]) {
    const value = error && error[source];
    if (typeof value === 'string' && SAFE_IDENTIFIER.test(value)) {
      details[target] = value;
    }
  }
  const scopes = Array.isArray(error && error.options && error.options.scopes)
    ? Array.from(
        new Set(
          error.options.scopes
            .filter(
              (scope) =>
                typeof scope === 'string' &&
                /^[a-z0-9:._-]{1,100}$/i.test(scope)
            )
            .slice(0, 10)
        )
      )
    : [];
  if (scopes.length > 0) details.requiredScopes = scopes;
  return details;
};

const errorForForgeAuthentication = (error, invocationId) => {
  const scopes = Array.isArray(error.options && error.options.scopes)
    ? Array.from(
        new Set(
          error.options.scopes
            .filter(
              (scope) =>
                typeof scope === 'string' &&
                /^[a-z0-9:._-]{1,100}$/i.test(scope)
            )
            .slice(0, 10)
        )
      )
    : [];
  const reference =
    typeof invocationId === 'string' && SAFE_IDENTIFIER.test(invocationId)
      ? ` Diagnostic reference: ${invocationId}.`
      : '';
  if (scopes.length > 0) {
    return {
      code: 'MISSING_APP_SCOPES',
      message: `Forge reports missing Confluence permission(s): ${scopes.join(', ')}. Upgrade the app installation to grant its declared permissions.${reference}`,
    };
  }
  return {
    code: 'AUTHENTICATION_FAILED',
    message: `Forge's Confluence request proxy rejected this current-user request (NEEDS_AUTHENTICATION_ERR). Check the server diagnostic for its failure context.${reference}`,
  };
};

const cleanDisplayName = (value) => {
  if (typeof value !== 'string') return null;
  const clean = normalizeDocumentBody(value.slice(0, 500)).text.slice(0, 160);
  return clean || null;
};

export const createConfluenceDocumentReader = (requestConfluence) => async (
  payload,
  options = {}
) => {
  const pageId = payload && typeof payload.pageId === 'string'
    ? payload.pageId.trim()
    : '';
  if (!PAGE_ID_PATTERN.test(pageId)) {
    return errorResult('INVALID_PAGE_ID', 'A valid Confluence page ID is required.');
  }

  if (options.hasInvocationContext === false) {
    reportFailure(options, 'missing_invocation_context');
    return errorResult(
      'MISSING_INVOCATION_CONTEXT',
      'Forge did not provide the signed-in user context required to read this Confluence page.'
    );
  }

  let response;
  try {
    response = await requestConfluence({ pageId });
  } catch (error) {
    if (isForgeAuthenticationError(error)) {
      reportFailure(options, 'authentication_failure', safeErrorDetails(error));
      const authError = errorForForgeAuthentication(error, options.invocationId);
      return errorResult(authError.code, authError.message);
    }
    const status =
      error && Number.isInteger(error.status)
        ? error.status
        : null;
    if (status) {
      const apiError = errorForStatus(status);
      reportFailure(options, apiError.category, {
        ...safeErrorDetails(error),
        httpStatus: status,
      });
      return errorResult(apiError.code, apiError.message);
    }
    reportFailure(options, 'confluence_request_error', safeErrorDetails(error));
    return errorResult(
      'SERVICE_UNAVAILABLE',
      'The Confluence request failed before returning a response. Check the server diagnostic for its failure category.'
    );
  }

  if (!response || !response.ok) {
    const apiError = errorForStatus(response && response.status);
    reportFailure(options, apiError.category, {
      httpStatus: response && response.status,
    });
    return errorResult(apiError.code, apiError.message);
  }

  let data;
  try {
    data = await response.json();
  } catch (error) {
    reportFailure(options, 'invalid_response', safeErrorDetails(error));
    return errorResult(
      'INVALID_RESPONSE',
      'Confluence returned an unreadable document response.'
    );
  }

  if (!data || !Array.isArray(data.results)) {
    reportFailure(options, 'invalid_response');
    return errorResult(
      'INVALID_RESPONSE',
      'Confluence returned an unexpected document search response.'
    );
  }

  const page = data.results.find((result) => result && String(result.id) === pageId);
  if (!page) {
    reportFailure(options, 'page_not_found_or_inaccessible');
    return errorResult(
      'NOT_FOUND',
      'This Confluence page was not found or has been deleted.'
    );
  }
  if (!page.body || typeof page.body !== 'object') {
    reportFailure(options, 'invalid_response');
    return errorResult(
      'INVALID_RESPONSE',
      'Confluence returned incomplete document details.'
    );
  }

  const metadata = mapConfluencePageMetadata(page, data._links);
  if (!metadata) {
    reportFailure(options, 'invalid_response');
    return errorResult(
      'INVALID_RESPONSE',
      'Confluence returned incomplete document metadata.'
    );
  }
  const body = normalizeDocumentBody(page.body);
  const history = page.history || {};
  const lastUpdated = history.lastUpdated || {};
  const createdBy = history.createdBy || {};
  const version = page.version || {};
  const versionAuthor = version.by || {};
  const author = cleanDisplayName(
    createdBy.displayName || versionAuthor.displayName
  );
  const content = body.text;

  return {
    document: {
      pageId: metadata.id,
      title: metadata.title,
      space: metadata.space,
      author,
      lastUpdatedAt:
        typeof lastUpdated.when === 'string'
          ? lastUpdated.when
          : typeof version.when === 'string'
            ? version.when
            : null,
      url: metadata.url,
      content,
      truncated: body.truncated,
      insights: extractDocumentInsights(content),
    },
    error: null,
  };
};
