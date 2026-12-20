import Resolver from '@forge/resolver';
import api, { getAppContext, route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { loadAll, addDays, getSiteUrl } from './util';
import { createDiagnosticLogger } from './diagnostics';
import { checkIssue, scanAll, syncAfterChange } from './drift';
import { removeDecisionFromGraph, syncDecisions } from './graph-sync';
import {
  createConfluencePageLookup,
  createConfluencePageSearch,
  mapConfluencePageMetadata,
} from './confluence-search';
import { createConfluencePageLinkService } from './confluence-links';
import { createConfluenceDocumentReader } from './confluence-document.mjs';
import {
  createJiraPermissionChecker,
  filterRecordsByIssuePermission,
} from './jira-permissions';
import { createDecisionLock } from './decision-lock';
import {
  archiveResolvedDraft,
  getRevisionId,
} from './approval-history';
const resolver = new Resolver();
const reportStage = (diagnostics, stage, outcome, details) => {
  if (typeof diagnostics === 'function') {
    diagnostics(stage, outcome, details);
  }
};
const getTrustedSiteOrigin = async (diagnostics) => {
  reportStage(diagnostics, 'site_url_validation', 'started');
  try {
    const siteUrl = await getSiteUrl(diagnostics);
    if (!siteUrl) {
      const error = new Error('The Jira site URL is unavailable.');
      error.code = 'SITE_URL_UNAVAILABLE';
      throw error;
    }
    const parsedUrl = new URL(siteUrl);
    if (parsedUrl.protocol !== 'https:' || !parsedUrl.origin || parsedUrl.origin === 'null') {
      const error = new Error('The Jira site URL is invalid.');
      error.code = 'SITE_URL_INVALID';
      throw error;
    }
    reportStage(diagnostics, 'site_url_validation', 'success');
    return parsedUrl.origin;
  } catch (error) {
    reportStage(diagnostics, 'site_url_validation', 'failure', { error });
    throw error;
  }
};
const CONFLUENCE_PAGE_EXPANSIONS = 'body.storage,space,history,version';
const searchConfluencePages = createConfluencePageSearch(
  ({ cql, start, limit }) =>
    api
      .asUser()
      .requestConfluence(
        route`/wiki/rest/api/content/search?cql=${cql}&start=${start}&limit=${limit}`
      ),
  getTrustedSiteOrigin
);
const lookupConfluencePages = createConfluencePageLookup(
  ({ cql, start, limit }) =>
    api
      .asUser()
      .requestConfluence(
        route`/wiki/rest/api/content/search?cql=${cql}&start=${start}&limit=${limit}`
      )
);
const reportConfluenceDocumentFailure = (resolverContext, appContext) => (failure) => {
  const event = {
    event: 'optima.confluence_document_read',
    category: failure.category,
    resolverContextPresent: Boolean(resolverContext),
    currentUserContextPresent: Boolean(
      resolverContext &&
        typeof resolverContext.accountId === 'string' &&
        resolverContext.accountId
    ),
    runtimeContextPresent: Boolean(appContext),
  };
  const invocationId = appContext && appContext.invocationId;
  if (
    typeof invocationId === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(invocationId)
  ) {
    event.invocationId = invocationId;
  }
  if (Number.isInteger(failure.httpStatus)) {
    event.httpStatus = failure.httpStatus;
  }
  for (const field of ['errorName', 'errorCode', 'authService']) {
    if (
      typeof failure[field] === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(failure[field])
    ) {
      event[field] = failure[field];
    }
  }
  if (Array.isArray(failure.requiredScopes)) {
    event.requiredScopes = failure.requiredScopes.slice(0, 10);
  }
  console.error(`[OptimaDiag] ${JSON.stringify(event)}`);
};
const hasJiraPermission = createJiraPermissionChecker(({ issueKey, permission }) =>
  api
    .asUser()
    .requestJira(
      route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=${permission}`
    )
);
const canEditLinkedIssue = (issueKey, diagnostics) =>
  hasJiraPermission(issueKey, 'EDIT_ISSUE', diagnostics);
const withDecisionLock = createDecisionLock({
  setLock: (key, value, options) => kvs.set(key, value, options),
  getLock: (key) => kvs.get(key),
  deleteLock: (key) => kvs.delete(key),
});
const fetchConfluencePages = async (pageIds, diagnostics) => {
  reportStage(diagnostics, 'confluence_page_revalidation_request', 'started');
  let lookup;
  try {
    lookup = await lookupConfluencePages(pageIds);
  } catch (error) {
    reportStage(diagnostics, 'confluence_page_revalidation_request', 'failure', {
      httpStatus: error && error.status,
      error,
    });
    throw error;
  }

  reportStage(diagnostics, 'confluence_page_revalidation_request', 'success', {
    httpStatus: lookup.httpStatus,
  });
  if (lookup.pages.length === 0) return [];

  const expectedOrigin = await getTrustedSiteOrigin(diagnostics);
  reportStage(diagnostics, 'confluence_page_metadata_validation', 'started');
  const requestedIds = new Set(pageIds);
  const pages = lookup.pages
    .map((page) => {
      const metadata = mapConfluencePageMetadata(
        page,
        lookup.responseLinks,
        expectedOrigin
      );
      if (!metadata || !requestedIds.has(metadata.id) || !metadata.url) return null;
      return {
        pageId: metadata.id,
        title: metadata.title,
        url: metadata.url,
        spaceName: metadata.space ? metadata.space.name : null,
        spaceKey: metadata.space ? metadata.space.key : null,
      };
    })
    .filter((page) => page !== null);
  if (pages.length !== lookup.pages.length) {
    reportStage(diagnostics, 'confluence_page_metadata_validation', 'failure', {
      error: { name: 'ConfluenceMetadataError', code: 'INVALID_PAGE_METADATA' },
    });
  } else {
    reportStage(diagnostics, 'confluence_page_metadata_validation', 'success');
  }
  return pages;
};
const confluencePageLinks = createConfluencePageLinkService({
  getDecision: (id) => kvs.get(`decision:${id}`),
  saveDecision: (decision) => kvs.set(`decision:${decision.id}`, decision),
  fetchPages: fetchConfluencePages,
  canEditDecision: canEditLinkedIssue,
  canViewDecision: (issueKey) =>
    hasJiraPermission(issueKey, 'BROWSE_PROJECTS'),
  withDecisionLock,
});


resolver.define('saveDecision', async ({ payload, context }) => {
  if (!context || !context.accountId) {
    throw new Error('Authentication is required.');
  }

  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid decision data.');
  }

  const title =
    typeof payload.title === 'string'
      ? payload.title.trim()
      : '';

  const owner =
    typeof payload.owner === 'string'
      ? payload.owner.trim()
      : '';

  const key =
    typeof payload.issueKey === 'string'
      ? payload.issueKey.trim().toUpperCase()
      : '';

  const expectedDueDate =
    typeof payload.expectedDueDate === 'string'
      ? payload.expectedDueDate.trim()
      : '';

  if (!title || title.length > 500) {
    throw new Error(
      'Decision title must contain between 1 and 500 characters.'
    );
  }

  if (owner.length > 200) {
    throw new Error(
      'Owner name must not exceed 200 characters.'
    );
  }

  if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
    throw new Error('Enter a valid Jira issue key.');
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(expectedDueDate)) {
    throw new Error('Enter a valid expected due date.');
  }

  const parsedDate = new Date(
    `${expectedDueDate}T00:00:00Z`
  );

  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== expectedDueDate
  ) {
    throw new Error('The expected due date is invalid.');
  }

  if (!(await canEditLinkedIssue(key))) {
    throw new Error(
      'You need permission to edit the linked Jira issue to create a decision.'
    );
  }

  const res = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/issue/${key}?fields=summary,duedate`
    );

  if (!res.ok) {
    throw new Error(
      'The Jira issue was not found or is inaccessible.'
    );
  }

  const issue = await res.json();

  const id = `DEC-${globalThis.crypto.randomUUID()}`;

  const decision = {
    id,
    title,
    owner,
    issueKey: key,
    issueSummary: issue.fields.summary,
    issueDueDate: issue.fields.duedate || null,
    expectedDueDate,
    createdAt: new Date().toISOString(),
    createdBy: context.accountId,
  };

  await kvs.set(`decision:${id}`, decision, {
    keyPolicy: 'FAIL_IF_EXISTS',
  });

  await checkIssue(key);
  await syncAfterChange();

  return decision;
});


resolver.define('getDecisions', async () => {
  const decisions = await filterRecordsByIssuePermission(
    await loadAll('decision:'),
    'BROWSE_PROJECTS',
    hasJiraPermission
  );
  return decisions.map((decision) => {
    const safeDecision = { ...decision };
    delete safeDecision.confluencePages;
    return safeDecision;
  });
});

resolver.define('getAlerts', async () =>
  filterRecordsByIssuePermission(
    await loadAll('alert:'),
    'BROWSE_PROJECTS',
    hasJiraPermission
  )
);

resolver.define('deleteDecision', async ({ payload }) => {
  const { id } = payload;
  return withDecisionLock(id, async () => {
    const decision = await kvs.get(`decision:${id}`);
    if (!decision) throw new Error('The decision was not found.');
    if (!(await canEditLinkedIssue(decision.issueKey))) {
      throw new Error('You need permission to edit the linked Jira issue to delete this decision.');
    }
const existingDraft = await kvs.get(`draft:${id}`);

if (
  existingDraft &&
  ['approved', 'rejected'].includes(existingDraft.status)
) {
  await archiveResolvedDraft(existingDraft);
}
    await kvs.delete(`decision:${id}`);
    for (const prefix of ['alert:', 'draft:']) {
      await kvs.delete(`${prefix}${id}`);
    }
    return {
      deleted: id,
      graphCleanup: await removeDecisionFromGraph(id),
    };
  });
});

resolver.define('getDrafts', async () => {
  const drafts = await loadAll('draft:');
  const pending = await filterRecordsByIssuePermission(
    drafts.filter((d) => d.status === 'pending'),
    'BROWSE_PROJECTS',
    hasJiraPermission
  );
  console.info(`[Optima] Pending approvals resolver returned ${pending.length} record(s).`);
  return pending;
});


resolver.define('getApprovalHistory', async () => {
  const archived = await loadAll('approval-history:');

  const legacy = (await loadAll('draft:')).filter(
    (draft) =>
      ['approved', 'rejected'].includes(draft.status)
  );

  const records = new Map();

  for (const draft of legacy) {
    const revisionId = getRevisionId(draft);

    records.set(revisionId, {
      ...draft,
      revisionId,
      decisionId: draft.id,
    });
  }

  for (const record of archived) {
    records.set(record.revisionId, record);
  }

  const visible = await filterRecordsByIssuePermission(
    Array.from(records.values()),
    'BROWSE_PROJECTS',
    hasJiraPermission
  );

  return visible.sort((a, b) =>
    String(b.resolvedAt || b.createdAt || '').localeCompare(
      String(a.resolvedAt || a.createdAt || '')
    )
  );
});


resolver.define('getContextGraph', async () => {
  const decisions = await filterRecordsByIssuePermission(
    await loadAll('decision:'),
    'BROWSE_PROJECTS',
    hasJiraPermission
  );
  const alerts = await loadAll('alert:');
  const pageResults =
    await confluencePageLinks.getAccessiblePagesForDecisions(decisions);
  return {
    decisions: decisions.map((decision, index) => {
      const { pages } = pageResults[index];
      const safeDecision = { ...decision };
      delete safeDecision.confluencePages;
      return {
        ...safeDecision,
        confluencePages: pages,
        alert: alerts.find((alert) => alert.id === decision.id) || null,
      };
    }),
    confluenceVerificationFailed: pageResults.some(
      (item) => item.verificationFailed || item.hasUnavailablePages
    ),
  };
});

resolver.define('getIntegrationStatus', async () => {
  let jira = 'Unavailable';
  try {
    const response = await api.asUser().requestJira(route`/rest/api/3/serverInfo`);
    jira = response.ok ? 'Connected' : 'Unavailable';
  } catch (error) {
    jira = 'Unavailable';
  }

  const teamworkGraph = await kvs.get('twg:connection');
  return {
    jira,
    teamworkGraph: teamworkGraph && teamworkGraph.connectionId ? 'Connected' : 'Not connected',
    rovo: 'Available',
    mcp: 'Available',
    confluence: 'Available',
  };
});

resolver.define('searchConfluencePages', async ({ payload }) => searchConfluencePages(payload));
resolver.define('getConfluencePage', async ({ payload, context }) => {
  let appContext;
  try {
    appContext = getAppContext();
  } catch {
    appContext = null;
  }
  const reader = createConfluenceDocumentReader(({ pageId }) => {
    const cql = `type = page AND id in (${pageId})`;
    return api
      .asUser()
      .requestConfluence(
        route`/wiki/rest/api/content/search?cql=${cql}&start=0&limit=1&expand=${CONFLUENCE_PAGE_EXPANSIONS}`
      );
  });
  const hasCurrentUserContext = Boolean(
    context &&
      typeof context.accountId === 'string' &&
      context.accountId
  );
  return reader(payload, {
    hasInvocationContext: hasCurrentUserContext,
    invocationId: appContext && appContext.invocationId,
    reportFailure: reportConfluenceDocumentFailure(context, appContext),
  });
});
resolver.define('getDecisionConfluencePages', async ({ payload }) =>
  confluencePageLinks.getDecisionPages(payload && payload.decisionId)
);
resolver.define('linkConfluencePages', async ({ payload }) => {
  const appContext = getAppContext();
  return confluencePageLinks.linkPages(
    payload && payload.decisionId,
    payload && payload.pageIds,
    createDiagnosticLogger({
      correlationId:
        payload && payload.diagnosticCorrelationId
          ? payload.diagnosticCorrelationId
          : appContext.invocationId,
      invocationId: appContext.invocationId,
    })
  );
});
resolver.define('unlinkConfluencePage', async ({ payload }) =>
  confluencePageLinks.unlinkPage(
    payload && payload.decisionId,
    payload && payload.pageId
  )
);
resolver.define('unlinkUnavailableConfluencePages', async ({ payload }) =>
  confluencePageLinks.unlinkUnavailablePages(payload && payload.decisionId)
);

resolver.define('approveRevision', async ({ payload, context }) => {
  if (!context?.accountId) {
  throw new Error('Authentication is required.');
}
  const result = await withDecisionLock(payload && payload.id, async () => {
    const { id } = payload;
    const draft = await kvs.get(`draft:${id}`);
    const decision = await kvs.get(`decision:${id}`);
    if (!draft || draft.status !== 'pending' || !decision) {
      throw new Error('This draft is no longer available.');
    }
    if (!(await canEditLinkedIssue(decision.issueKey))) {
      throw new Error('You need permission to edit the linked Jira issue to approve this revision.');
    }

    // Use the issue's current due date so the approval matches reality
    let newNeededBy = draft.newNeededBy;
    const res = await api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${decision.issueKey}?fields=duedate`);
    if (!res.ok) throw new Error('Could not verify the linked Jira issue before approval.');
    const i = await res.json();
    if (i.fields.duedate) newNeededBy = i.fields.duedate;

    const baseTitle = decision.originalTitle || decision.title;
    const launch = addDays(newNeededBy, 1);
    const updated = {
      ...decision,
      originalTitle: baseTitle,
      title: `${baseTitle} (revised: effective ${launch})`,
      revisedFrom: { expectedDueDate: decision.expectedDueDate },
      expectedDueDate: newNeededBy,
      revisionNote: draft.wording,
      revisedAt: new Date().toISOString(),
      approvedBy: context && context.accountId,
    };
    await kvs.set(`decision:${id}`, updated);
    await kvs.set(`draft:${id}`, {
      ...draft,
      status: 'approved',
      resolvedAt: new Date().toISOString(),
    });

    let commentPosted = false;
    try {
      const text = `Optima OS: the decision "${baseTitle}" (owner: ${decision.owner || 'unassigned'}) was revised and approved. It now depends on this issue being done by ${newNeededBy} (was ${decision.expectedDueDate}). ${draft.wording}`;
      const c = await api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${decision.issueKey}/comment`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            body: {
              type: 'doc',
              version: 1,
              content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
            },
          }),
        });
      commentPosted = c.ok;
    } catch (e) {
      commentPosted = false;
    }

        await checkIssue(decision.issueKey);
    return { approved: id, commentPosted };
  });

  await syncAfterChange();

  return result;
});


resolver.define('rejectRevision', async ({ payload, context }) => {
  if (!context?.accountId) {
    throw new Error('Authentication is required.');
  }

  return withDecisionLock(payload?.id, async () => {
    const { id } = payload;

    const draft = await kvs.get(`draft:${id}`);
    const decision = await kvs.get(`decision:${id}`);

    if (!draft || draft.status !== 'pending' || !decision) {
      throw new Error('This draft is no longer available.');
    }

    if (!(await canEditLinkedIssue(decision.issueKey))) {
      throw new Error(
        'You need permission to edit the linked Jira issue to reject this revision.'
      );
    }

    const resolvedDraft = {
      ...draft,
      revisionId: getRevisionId(draft),
      status: 'rejected',
      resolvedAt: new Date().toISOString(),
      resolvedBy: context.accountId,
    };

    await kvs.set(`draft:${id}`, resolvedDraft);
    await archiveResolvedDraft(resolvedDraft);

    return { rejected: id };
  });
});



const requireJiraAdmin = async (context) => {
  if (!context || !context.accountId) {
    throw new Error('Authentication is required.');
  }

  let response;

  try {
    response = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/mypermissions?permissions=ADMINISTER`
      );
  } catch {
    throw new Error(
      'Could not verify Jira administrator permissions.'
    );
  }

  if (!response.ok) {
    throw new Error(
      'Could not verify Jira administrator permissions.'
    );
  }

  const data = await response.json();

  if (
    data?.permissions?.ADMINISTER?.havePermission !== true
  ) {
    throw new Error(
      'Only Jira administrators can perform this operation.'
    );
  }
};
resolver.define('getGraphPublishingPermission', async ({ context }) => {
  try {
    await requireJiraAdmin(context);
    return { allowed: true };
  } catch {
    return { allowed: false };
  }
});
resolver.define('setGraphPublishingApproval', async ({
  payload,
  context,
}) => {
  await requireJiraAdmin(context);

  const id = payload?.id;
  const approved = payload?.approved;

  if (
    typeof id !== 'string' ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(id)
  ) {
    throw new Error('Invalid decision ID.');
  }

  if (typeof approved !== 'boolean') {
    throw new Error('Invalid publishing approval.');
  }

  return withDecisionLock(id, async () => {
    const decision = await kvs.get(`decision:${id}`);

    if (!decision) {
      throw new Error('The decision was not found.');
    }

    if (!(await canEditLinkedIssue(decision.issueKey))) {
      throw new Error(
        'You need permission to edit the linked Jira issue.'
      );
    }

    if (
      approved &&
      (
        payload.confirmedTitle !== decision.title ||
        payload.confirmedIssueKey !== decision.issueKey
      )
    ) {
      throw new Error(
        'The decision has changed. Refresh and review it before publishing.'
      );
    }

    const updated = {
      ...decision,
      graphPublishingApproved: approved,
      graphPublishingApprovedBy:
        approved ? context.accountId : null,
      graphPublishingApprovedAt:
        approved ? new Date().toISOString() : null,
      graphPublishingApprovedTitle:
        approved ? decision.title : null,
      graphPublishingApprovedIssueKey:
        approved ? decision.issueKey : null,
    };

    await kvs.set(`decision:${id}`, updated);

    const cleanup = approved
      ? null
      : await removeDecisionFromGraph(id);

    return {
      id,
      approved,
      cleanup,
    };
  });
});

resolver.define('syncGraph', async ({ context }) => {
  await requireJiraAdmin(context);
  return syncDecisions();
});

resolver.define('recheckAll', async ({ context }) => {
  await requireJiraAdmin(context);

  const result = await scanAll();
  await syncAfterChange();

  return result;
});


export const handler = resolver.getDefinitions();