const MAX_PAGE_IDS_PER_REQUEST = 20;
const DECISION_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const PAGE_ID_PATTERN = /^\d+$/;

const isValidDecisionId = (value) =>
  typeof value === 'string' && DECISION_ID_PATTERN.test(value);

const isValidPageId = (value) =>
  typeof value === 'string' && PAGE_ID_PATTERN.test(value);

const cleanStoredLink = (link) => {
  if (!link || !isValidPageId(link.pageId)) return null;
  return {
    pageId: link.pageId,
    title: typeof link.title === 'string' ? link.title : '',
    url: typeof link.url === 'string' ? link.url : '',
    spaceName: typeof link.spaceName === 'string' ? link.spaceName : null,
    spaceKey: typeof link.spaceKey === 'string' ? link.spaceKey : null,
    linkedAt: typeof link.linkedAt === 'string' ? link.linkedAt : null,
  };
};

const toStoredLink = (page, linkedAt) => ({
  pageId: page.pageId,
  title: page.title,
  url: page.url,
  spaceName: page.spaceName || null,
  spaceKey: page.spaceKey || null,
  linkedAt,
});

const reportStage = (diagnostics, stage, outcome, details) => {
  if (typeof diagnostics === 'function') {
    diagnostics(stage, outcome, details);
  }
};

export const createConfluencePageLinkService = ({
  getDecision,
  saveDecision,
  fetchPage,
  fetchPages,
  canEditDecision,
  canViewDecision = async () => true,
  withDecisionLock = (decisionId, operation) => operation(),
  now = () => new Date().toISOString(),
}) => {
  const fetchVerifiedPages = async (pageIds, diagnostics) => {
    if (typeof fetchPages === 'function') {
      return fetchPages(pageIds, diagnostics);
    }

    const pages = [];
    for (const pageId of pageIds) {
      const page = await fetchPage(pageId, diagnostics);
      if (page) pages.push(page);
    }
    return pages;
  };

  const requireDecision = async (decisionId, diagnostics) => {
    if (!isValidDecisionId(decisionId)) {
      throw new Error('A valid decision is required.');
    }

    reportStage(diagnostics, 'decision_kvs_read', 'started');
    let decision;
    try {
      decision = await getDecision(decisionId);
    } catch (error) {
      reportStage(diagnostics, 'decision_kvs_read', 'failure', { error });
      throw error;
    }
    if (!decision) {
      reportStage(diagnostics, 'decision_kvs_read', 'failure', {
        error: { name: 'DecisionNotFoundError', code: 'DECISION_NOT_FOUND' },
      });
      throw new Error('The decision was not found.');
    }
    reportStage(diagnostics, 'decision_kvs_read', 'success');
    return decision;
  };

  const requireEditPermission = async (decision, diagnostics) => {
    reportStage(diagnostics, 'jira_edit_issue_authorization', 'started');
    let canEdit;
    try {
      canEdit = await canEditDecision(decision.issueKey, diagnostics);
    } catch (error) {
      reportStage(diagnostics, 'jira_edit_issue_authorization', 'failure', { error });
      throw error;
    }
    if (!canEdit) {
      reportStage(diagnostics, 'jira_edit_issue_authorization', 'failure', {
        httpStatus: 200,
        error: { name: 'PermissionDeniedError', code: 'EDIT_ISSUE_DENIED' },
      });
      throw new Error('You need permission to edit the linked Jira issue to manage Confluence links.');
    }
    reportStage(diagnostics, 'jira_edit_issue_authorization', 'success');
  };

  const getAccessiblePagesForDecisions = async (decisions) => {
    const records = (Array.isArray(decisions) ? decisions : []).map((decision) => {
      const sourceLinks =
        decision && Array.isArray(decision.confluencePages)
          ? decision.confluencePages
          : [];
      const links = [];
      let invalidLinkFound = false;
      for (const storedLink of sourceLinks) {
        const link = cleanStoredLink(storedLink);
        if (!link) {
          invalidLinkFound = true;
          continue;
        }
        links.push(link);
      }
      return { links, invalidLinkFound };
    });

    const pageIds = Array.from(
      new Set(records.flatMap((record) => record.links.map((link) => link.pageId)))
    );
    let verifiedPages = [];
    let verificationFailed = false;
    if (pageIds.length > 0) {
      try {
        verifiedPages = await fetchVerifiedPages(pageIds);
      } catch (error) {
        verificationFailed = true;
      }
    }

    const verifiedById = new Map(
      verifiedPages
        .filter((page) => page && typeof page.pageId === 'string')
        .map((page) => [page.pageId, page])
    );
    return records.map(({ links, invalidLinkFound }) => {
      const pages = [];
      let hasUnavailablePages = invalidLinkFound;
      if (!verificationFailed) {
        for (const link of links) {
          const page = verifiedById.get(link.pageId);
          if (!page || !page.title || !page.url) {
            hasUnavailablePages = true;
            continue;
          }
          pages.push(toStoredLink(page, link.linkedAt));
        }
      }
      return {
        pages,
        verificationFailed: verificationFailed || invalidLinkFound,
        hasUnavailablePages,
      };
    });
  };

  const getAccessiblePages = async (decision) => {
    const [result] = await getAccessiblePagesForDecisions([decision]);
    return result;
  };

  const getDecisionPages = async (decisionId) => {
    const decision = await requireDecision(decisionId);
    if (!(await canViewDecision(decision.issueKey))) {
      throw new Error('You do not have permission to view this decision.');
    }
    return getAccessiblePages(decision);
  };

  const linkPages = async (decisionId, requestedPageIds, diagnostics) =>
    withDecisionLock(decisionId, async () => {
      const decision = await requireDecision(decisionId, diagnostics);
      await requireEditPermission(decision, diagnostics);

      if (
        !Array.isArray(requestedPageIds) ||
        requestedPageIds.length < 1 ||
        requestedPageIds.length > MAX_PAGE_IDS_PER_REQUEST
      ) {
        throw new Error(`Select between 1 and ${MAX_PAGE_IDS_PER_REQUEST} Confluence pages.`);
      }

      const pageIds = Array.from(new Set(requestedPageIds));
      if (!pageIds.every(isValidPageId)) {
        throw new Error('One or more selected Confluence page IDs are invalid.');
      }

      const pages = [];
      const verifiedPages = await fetchVerifiedPages(pageIds, diagnostics);
      const verifiedById = new Map(
        verifiedPages
          .filter((page) => page && typeof page.pageId === 'string')
          .map((page) => [page.pageId, page])
      );
      for (const pageId of pageIds) {
        const page = verifiedById.get(pageId);
        if (
          !page ||
          page.pageId !== pageId ||
          !page.title ||
          !page.url
        ) {
          throw new Error('A selected page is unavailable or you do not have permission to view it.');
        }
        pages.push(page);
      }

      const existing = (Array.isArray(decision.confluencePages)
        ? decision.confluencePages
        : [])
        .map(cleanStoredLink)
        .filter((link) => link !== null);
      const existingById = new Map(existing.map((link) => [link.pageId, link]));
      const timestamp = now();

      for (const page of pages) {
        const previous = existingById.get(page.pageId);
        existingById.set(
          page.pageId,
          toStoredLink(page, previous && previous.linkedAt ? previous.linkedAt : timestamp)
        );
      }

      reportStage(diagnostics, 'decision_kvs_write', 'started');
      try {
        await saveDecision({
          ...decision,
          confluencePages: Array.from(existingById.values()),
        });
      } catch (error) {
        reportStage(diagnostics, 'decision_kvs_write', 'failure', { error });
        throw error;
      }
      reportStage(diagnostics, 'decision_kvs_write', 'success');

      return { linkedPageIds: pageIds };
    }, diagnostics);

  const unlinkPage = async (decisionId, pageId) =>
    withDecisionLock(decisionId, async () => {
      const decision = await requireDecision(decisionId);
      await requireEditPermission(decision);

      if (!isValidPageId(pageId)) {
        throw new Error('A valid Confluence page ID is required.');
      }

      const existing = (Array.isArray(decision.confluencePages)
        ? decision.confluencePages
        : [])
        .map(cleanStoredLink)
        .filter((link) => link !== null);
      const remaining = existing.filter((link) => link.pageId !== pageId);
      if (remaining.length === existing.length) {
        throw new Error('That Confluence page is not linked to this decision.');
      }

      const updated = { ...decision };
      if (remaining.length > 0) {
        updated.confluencePages = remaining;
      } else {
        delete updated.confluencePages;
      }
      await saveDecision(updated);

      return { unlinkedPageId: pageId };
    });

  const unlinkUnavailablePages = async (decisionId) =>
    withDecisionLock(decisionId, async () => {
      const decision = await requireDecision(decisionId);
      await requireEditPermission(decision);

      const storedLinks = Array.isArray(decision.confluencePages)
        ? decision.confluencePages
        : [];
      const checks = [];
      const validLinks = [];
      for (const storedLink of storedLinks) {
        const link = cleanStoredLink(storedLink);
        if (!link) {
          checks.push({ link: null, unavailable: true });
          continue;
        }
        validLinks.push(link);
      }
      const verifiedPages = await fetchVerifiedPages(
        validLinks.map((link) => link.pageId)
      );
      const verifiedById = new Map(
        verifiedPages
          .filter((page) => page && typeof page.pageId === 'string')
          .map((page) => [page.pageId, page])
      );
      for (const link of validLinks) {
        const page = verifiedById.get(link.pageId);
        if (
          !page ||
          !page.title ||
          !page.url
        ) {
          checks.push({ link: null, unavailable: true });
          continue;
        }
        checks.push({ link, unavailable: false });
      }
      const remaining = checks
        .filter((check) => !check.unavailable)
        .map((check) => check.link);
      const removed = checks.length - remaining.length;
      if (removed === 0) return { removed: 0 };

      const updated = { ...decision };
      if (remaining.length > 0) {
        updated.confluencePages = remaining;
      } else {
        delete updated.confluencePages;
      }
      await saveDecision(updated);
      return { removed };
    });

  return {
    getDecisionPages,
    getAccessiblePages,
    getAccessiblePagesForDecisions,
    linkPages,
    unlinkPage,
    unlinkUnavailablePages,
  };
};
