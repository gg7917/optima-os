import React, { useEffect, useMemo, useRef, useState } from 'react';
import UpgradedContextGraphView from './context-graph-view';
import ForgeReconciler, { Box, Button, Checkbox, DynamicTable, Heading, Label, Link, Lozenge, Modal, ModalBody, ModalFooter, ModalTransition, SectionMessage, SectionMessageAction, Spinner, Stack, Inline, Strong, Tab, TabList, TabPanel, Tabs, Text, Textfield, Select, xcss } from '@forge/react';
import { invoke as bridgeInvoke } from '@forge/bridge';
import { loadDecisionConfluencePages as loadDecisionConfluencePagesAction, openDecisionDetails as openDecisionDetailsAction } from './decision-details';
import { updateSelectedPageIds } from './confluence-selection';
import { getGraphSyncAppearance, loadDashboardData } from './dashboard-loading';
import { createSerialInvoker } from './resolver-queue';
import { buildDecisionActivity } from './decision-activity.mjs';
import { compareDocumentDates } from './document-comparison.mjs';
import { filterDriftAlerts, summarizeDriftAlerts } from './drift-view-model.mjs';
import { MetricCard, PageHeader, PRODUCT_STYLES, SectionHeading } from './ui-design-system';
import { createDiagnosticCorrelationId, createDiagnosticLogger, invokeWithDiagnostics } from '../../diagnostics';
const invoke = createSerialInvoker(bridgeInvoke);
const DOCUMENT_READ_COOLDOWN_MS = 1000;
const SEVERITY_APPEARANCE = {
  Critical: 'removed',
  High: 'moved',
  Medium: 'inprogress',
  Low: 'default'
};
const STATUS_APPEARANCE = {
  Connected: 'success',
  Available: 'success',
  'Not connected': 'default',
  Unavailable: 'removed'
};
const formatDate = (value) => {
  if (!value) return '-';
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  }).format(date);
};
const formatDateTime = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date);
};
const App = () => {
  const [canPublishGraph, setCanPublishGraph] = useState(false);
  const [graphPublishingBusy, setGraphPublishingBusy] = useState(false);
  const [graphPublishTarget, setGraphPublishTarget] = useState(null);
  useEffect(() => {
    invoke('getGraphPublishingPermission').then((result) => {
      setCanPublishGraph(result?.allowed === true);
    }).catch(() => {
      setCanPublishGraph(false);
    });
  }, []);
  const isGraphPublishingApproved = (decision) => decision.graphPublishingApproved === true && Boolean(decision.graphPublishingApprovedBy) && Boolean(decision.graphPublishingApprovedAt) && decision.graphPublishingApprovedTitle === decision.title && decision.graphPublishingApprovedIssueKey === decision.issueKey;
  const [decisions, setDecisions] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [approvalHistory, setApprovalHistory] = useState([]);
  const [integrations, setIntegrations] = useState(null);
  const [contextGraph, setContextGraph] = useState([]);
  const [contextGraphError, setContextGraphError] = useState('');
  // Only the first load uses the full-page loader. Keep tabs mounted during refresh.
  const [loading, setLoading] = useState(true);
  const [initialDetailsLoading, setInitialDetailsLoading] = useState(true);
  const latestDashboardLoad = useRef(0);
  const [pendingRefreshes, setPendingRefreshes] = useState(0);
  const [status, setStatus] = useState('');
  const [statusAppearance, setStatusAppearance] = useState('success');
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState('');
  const [issueKey, setIssueKey] = useState('');
  const [expectedDueDate, setExpectedDueDate] = useState('');
  const [confluenceSearchTerm, setConfluenceSearchTerm] = useState('');
  const [confluenceResults, setConfluenceResults] = useState([]);
  const [confluenceSearchError, setConfluenceSearchError] = useState('');
  const [confluenceSearchLoading, setConfluenceSearchLoading] = useState(false);
  const [confluenceHasSearched, setConfluenceHasSearched] = useState(false);
  const [confluenceHasMore, setConfluenceHasMore] = useState(false);
  const [confluenceNextStart, setConfluenceNextStart] = useState(null);
  const [confluenceVisibleCount, setConfluenceVisibleCount] = useState(0);
  const [confluenceDocumentPageId, setConfluenceDocumentPageId] = useState(null);
  const [confluenceDocument, setConfluenceDocument] = useState(null);
  const [confluenceDocumentLoading, setConfluenceDocumentLoading] = useState(false);
  const [confluenceDocumentError, setConfluenceDocumentError] = useState('');
  const documentReadInFlight = useRef(false);
  const documentReadSequence = useRef(0);
  const documentReadLastStartedAt = useRef(0);
  const [selectedDecisionId, setSelectedDecisionId] = useState(null);
  const [decisionConfluencePages, setDecisionConfluencePages] = useState([]);
  const [decisionConfluenceLoading, setDecisionConfluenceLoading] = useState(false);
  const [decisionConfluenceError, setDecisionConfluenceError] = useState('');
  const [decisionConfluenceSuccess, setDecisionConfluenceSuccess] = useState('');
  const [decisionConfluenceVerificationFailed, setDecisionConfluenceVerificationFailed] = useState(false);
  const [decisionConfluenceHasUnavailablePages, setDecisionConfluenceHasUnavailablePages] = useState(false);
  const [decisionPageSearchTerm, setDecisionPageSearchTerm] = useState('');
  const [decisionPageSearchResults, setDecisionPageSearchResults] = useState([]);
  const [decisionPageSearchError, setDecisionPageSearchError] = useState('');
  const [decisionPageSearchLoading, setDecisionPageSearchLoading] = useState(false);
  const [decisionPageSearchHasSearched, setDecisionPageSearchHasSearched] = useState(false);
  const [decisionPageSearchHasMore, setDecisionPageSearchHasMore] = useState(false);
  const [decisionPageSearchNextStart, setDecisionPageSearchNextStart] = useState(null);
  const [selectedConfluencePageIds, setSelectedConfluencePageIds] = useState([]);
  const [confluenceLinkMutationLoading, setConfluenceLinkMutationLoading] = useState(false);
  const [contextGraphConfluenceWarning, setContextGraphConfluenceWarning] = useState(false);
  const [search, setSearch] = useState('');
  const [dashboardError, setDashboardError] = useState('');
  const [riskFilter, setRiskFilter] = useState('All');
  const [sortBy, setSortBy] = useState('Target date');
  const [driftSeverityFilter, setDriftSeverityFilter] = useState('All');
  const [driftCategoryFilter, setDriftCategoryFilter] = useState('All');
  const [selectedDriftAlert, setSelectedDriftAlert] = useState(null);
  const [formErrors, setFormErrors] = useState({});
  const [decisionFormOpen, setDecisionFormOpen] = useState(false);
  const [decisionSaving, setDecisionSaving] = useState(false);
  const refreshPendingApprovals = async () => {
    try {
      const data = await invoke('getDrafts');
      setDrafts(data || []);
    } catch (error) {
      setStatusAppearance('error');
      setStatus(`Could not refresh pending approvals: ${error && error.message ? error.message : String(error)}`);
    }
  };
  const runConfluenceSearch = async (start, append) => {
    setConfluenceSearchLoading(true);
    setConfluenceSearchError('');
    setConfluenceHasSearched(true);
    if (!append) {
      setConfluenceResults([]);
      setConfluenceHasMore(false);
      setConfluenceNextStart(null);
      setConfluenceVisibleCount(0);
    }
    try {
      const result = await invoke('searchConfluencePages', {
        searchTerm: confluenceSearchTerm,
        start: start || 0
      });
      if (result && result.error) {
        setConfluenceSearchError(result.error.message);
        return;
      }
      const results = result && Array.isArray(result.results) ? result.results : [];
      if (append) {
        setConfluenceVisibleCount(Math.min(confluenceResults.length + results.length, confluenceVisibleCount + 5));
      } else {
        setConfluenceVisibleCount(Math.min(results.length, 5));
      }
      setConfluenceResults((current) => append ? [...current, ...results] : results);
      setConfluenceHasMore(Boolean(result && result.hasMore));
      setConfluenceNextStart(result ? result.nextStart : null);
    } catch (error) {
      setConfluenceSearchError('Could not search Confluence. Please try again.');
    } finally {
      setConfluenceSearchLoading(false);
    }
  };
  const openConfluenceDocument = async (pageId) => {
    if (documentReadInFlight.current) return;
    const now = Date.now();
    if (now - documentReadLastStartedAt.current < DOCUMENT_READ_COOLDOWN_MS) {
      setConfluenceDocumentPageId(pageId);
      setConfluenceDocument(null);
      setConfluenceDocumentError('Please wait a moment before opening another document.');
      setConfluenceDocumentLoading(false);
      return;
    }
    documentReadLastStartedAt.current = now;
    documentReadInFlight.current = true;
    const requestId = documentReadSequence.current + 1;
    documentReadSequence.current = requestId;
    setConfluenceDocumentPageId(pageId);
    setSelectedDecisionId(null);
    setSelectedDriftAlert(null);
    setConfluenceDocument(null);
    setConfluenceDocumentError('');
    setConfluenceDocumentLoading(true);
    try {
      const result = await invoke('getConfluencePage', {
        pageId
      });
      if (documentReadSequence.current !== requestId) return;
      if (result && result.error) {
        setConfluenceDocumentError(result.error.message);
      } else if (result && result.document) {
        setConfluenceDocument(result.document);
      } else {
        setConfluenceDocumentError('Confluence returned an invalid document response.');
      }
    } catch (error) {
      if (documentReadSequence.current === requestId) {
        setConfluenceDocumentError(error && error.message ? error.message : 'Could not load this Confluence document.');
      }
    } finally {
      if (documentReadSequence.current === requestId) {
        setConfluenceDocumentLoading(false);
        documentReadInFlight.current = false;
      }
    }
  };
  const closeConfluenceDocument = () => {
    documentReadSequence.current += 1;
    documentReadInFlight.current = false;
    setConfluenceDocumentPageId(null);
    setConfluenceDocument(null);
    setConfluenceDocumentError('');
    setConfluenceDocumentLoading(false);
  };
  const loadDecisionConfluencePages = (decisionId, diagnostics) => loadDecisionConfluencePagesAction(decisionId, {
    invoke: diagnostics ? (resolverName, payload) => invokeWithDiagnostics(invoke, resolverName, payload, diagnostics, 'post_success_linked_pages_refresh') : invoke,
    setLoading: setDecisionConfluenceLoading,
    setError: setDecisionConfluenceError,
    setPages: setDecisionConfluencePages,
    setVerificationFailed: setDecisionConfluenceVerificationFailed,
    setHasUnavailablePages: setDecisionConfluenceHasUnavailablePages
  });
  const openDecisionDetails = (decision) => {
    setDecisionConfluenceSuccess('');
    return openDecisionDetailsAction(decision, {
      setSelectedDecisionId,
      setDecisionConfluencePages,
      setDecisionConfluenceVerificationFailed,
      setDecisionConfluenceHasUnavailablePages,
      setDecisionPageSearchTerm,
      setDecisionPageSearchResults,
      setDecisionPageSearchError,
      setDecisionPageSearchHasSearched,
      setDecisionPageSearchHasMore,
      setDecisionPageSearchNextStart,
      setSelectedConfluencePageIds,
      setDecisionConfluenceError,
      loadDecisionConfluencePages
    });
  };
  const closeDecisionDetails = () => setSelectedDecisionId(null);
  const openDecisionForm = () => {
    setFormErrors({});
    setDecisionFormOpen(true);
  };
  const searchDecisionConfluencePages = async (start, append) => {
    setDecisionPageSearchLoading(true);
    setDecisionPageSearchError('');
    setDecisionPageSearchHasSearched(true);
    if (!append) {
      setDecisionPageSearchResults([]);
      setDecisionPageSearchHasMore(false);
      setDecisionPageSearchNextStart(null);
      setSelectedConfluencePageIds([]);
    }
    try {
      const result = await invoke('searchConfluencePages', {
        searchTerm: decisionPageSearchTerm,
        start: start || 0
      });
      if (result && result.error) {
        setDecisionPageSearchError(result.error.message);
        return;
      }
      const results = result && Array.isArray(result.results) ? result.results : [];
      setDecisionPageSearchResults((current) => append ? [...current, ...results] : results);
      setDecisionPageSearchHasMore(Boolean(result && result.hasMore));
      setDecisionPageSearchNextStart(result ? result.nextStart : null);
    } catch (error) {
      setDecisionPageSearchError('Could not search Confluence. Please try again.');
    } finally {
      setDecisionPageSearchLoading(false);
    }
  };
  const linkSelectedConfluencePages = async () => {
    const pageIds = [...selectedConfluencePageIds];
    if (!selectedDecisionId || pageIds.length === 0) return;
    const correlationId = createDiagnosticCorrelationId();
    const diagnostics = createDiagnosticLogger({
      correlationId
    });
    setConfluenceLinkMutationLoading(true);
    setDecisionConfluenceError('');
    setDecisionConfluenceSuccess('');
    diagnostics('link_resolver_invocation', 'started');
    let linkSucceeded = false;
    try {
      await invoke('linkConfluencePages', {
        decisionId: selectedDecisionId,
        pageIds,
        diagnosticCorrelationId: correlationId
      });
      linkSucceeded = true;
      diagnostics('link_resolver_invocation', 'success');
      setSelectedConfluencePageIds([]);
      setDecisionPageSearchResults([]);
      setDecisionPageSearchHasSearched(false);
      setDecisionConfluenceSuccess(`${pageIds.length} Confluence page${pageIds.length === 1 ? '' : 's'} linked to the decision.`);
      setStatusAppearance('success');
      setStatus('Confluence pages linked to the decision.');
      await load(diagnostics);
      await loadDecisionConfluencePages(selectedDecisionId, diagnostics);
    } catch (error) {
      diagnostics(linkSucceeded ? 'post_success_refresh_orchestration' : 'link_resolver_invocation', 'failure', {
        error
      });
      setDecisionConfluenceError(error && error.message ? error.message : 'Could not link the selected Confluence pages.');
    } finally {
      setConfluenceLinkMutationLoading(false);
    }
  };
  const unlinkDecisionConfluencePage = async (pageId) => {
    if (!selectedDecisionId) return;
    setConfluenceLinkMutationLoading(true);
    setDecisionConfluenceError('');
    setDecisionConfluenceSuccess('');
    try {
      await invoke('unlinkConfluencePage', {
        decisionId: selectedDecisionId,
        pageId
      });
      setStatusAppearance('success');
      setStatus('Confluence page unlinked from the decision.');
      await load();
      await loadDecisionConfluencePages(selectedDecisionId);
    } catch (error) {
      setDecisionConfluenceError(error && error.message ? error.message : 'Could not unlink the Confluence page.');
    } finally {
      setConfluenceLinkMutationLoading(false);
    }
  };
  const unlinkUnavailableConfluencePages = async () => {
    if (!selectedDecisionId) return;
    setConfluenceLinkMutationLoading(true);
    setDecisionConfluenceError('');
    setDecisionConfluenceSuccess('');
    try {
      const result = await invoke('unlinkUnavailableConfluencePages', {
        decisionId: selectedDecisionId
      });
      setStatusAppearance('success');
      setStatus(`${result.removed} unavailable Confluence link(s) removed.`);
      await load();
      await loadDecisionConfluencePages(selectedDecisionId);
    } catch (error) {
      setDecisionConfluenceError(error && error.message ? error.message : 'Could not remove unavailable Confluence links.');
    } finally {
      setConfluenceLinkMutationLoading(false);
    }
  };
  const loadMoreConfluenceResults = () => {
    if (confluenceVisibleCount < confluenceResults.length) {
      setConfluenceVisibleCount((current) => Math.min(current + 5, confluenceResults.length));
      return;
    }
    if (confluenceHasMore && confluenceNextStart !== null) {
      runConfluenceSearch(confluenceNextStart, true);
    }
  };
  const load = async (diagnostics) => {
  const requestId = ++latestDashboardLoad.current;
  setPendingRefreshes((count) => count + 1);

  try {
    const dashboardInvoke = diagnostics
      ? (resolverName, payload) =>
          invokeWithDiagnostics(
            invoke,
            resolverName,
            payload,
            diagnostics,
            'post_success_dashboard_refresh'
          )
      : invoke;

    const {
      graphData,
      graphError,
      integrationData,
    } = await loadDashboardData(
      dashboardInvoke,
      ({
        decisionData,
        alertData,
        draftData,
        historyData,
      }) => {
        if (requestId !== latestDashboardLoad.current) return;

        setDashboardError('');
        setDecisions(decisionData || []);
        setAlerts(alertData || []);
        setDrafts(draftData || []);
        setApprovalHistory(historyData || []);
        setLoading(false);
      }
    );

    if (requestId !== latestDashboardLoad.current) return;

    if (graphError) {
      setContextGraph([]);
      setContextGraphError(graphError);
    } else if (
      graphData &&
      Array.isArray(graphData.decisions)
    ) {
      setContextGraph(graphData.decisions);
      setContextGraphError('');
    } else {
      setContextGraph([]);
      setContextGraphError(
        'Context Graph returned an invalid response.'
      );
    }

    setContextGraphConfluenceWarning(
      Boolean(
        graphData &&
        graphData.confluenceVerificationFailed
      )
    );

    setIntegrations(integrationData || null);
  } catch (error) {
    if (requestId === latestDashboardLoad.current) {
      setDashboardError(
        error && error.message
          ? error.message
          : 'Could not load workspace data.'
      );
      setStatus('');
    }
  } finally {
    if (requestId === latestDashboardLoad.current) {
      setInitialDetailsLoading(false);
      setLoading(false);
    }

    setPendingRefreshes((count) =>
      Math.max(0, count - 1)
    );
  }
};
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
  if (loading || pendingRefreshes > 0) return;

  let polling = false;

  const intervalId = setInterval(async () => {
    if (polling) return;

    polling = true;

    try {
      await refreshPendingApprovals();
    } finally {
      polling = false;
    }
  }, 5000);

  return () => clearInterval(intervalId);
}, [loading, pendingRefreshes]);
  const saveDecision = async () => {
    const errors = {};
    if (!title.trim()) errors.title = 'Enter a clear decision statement.';
    if (!issueKey.trim()) errors.issueKey = 'Enter a linked Jira issue key.';
    if (!/^[A-Z][A-Z0-9]+-\d+$/.test(issueKey.trim().toUpperCase())) {
      errors.issueKey = 'Use a Jira issue key such as ATL-2.';
    }
    if (!expectedDueDate) errors.expectedDueDate = 'Choose a required completion date.';
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setDecisionSaving(true);
    try {
      setStatusAppearance('information');
      setStatus('Saving decision...');
      await invoke('saveDecision', {
        title: title.trim(),
        owner: owner.trim(),
        issueKey: issueKey.trim().toUpperCase(),
        expectedDueDate
      });
      setTitle('');
      setOwner('');
      setIssueKey('');
      setExpectedDueDate('');
      setStatusAppearance('success');
      setStatus('Decision saved.');
      setDecisionFormOpen(false);
      await load();
    } catch (error) {
      setStatusAppearance('error');
      setStatus(`Could not save the decision: ${error && error.message ? error.message : String(error)}`);
    } finally {
      setDecisionSaving(false);
    }
  };
  const updateGraphPublishing = async (decision, approved) => {
    if (!canPublishGraph || graphPublishingBusy) return;
    setGraphPublishingBusy(true);
    try {
      const result = await invoke('setGraphPublishingApproval', {
        id: decision.id,
        approved,
        confirmedTitle: decision.title,
        confirmedIssueKey: decision.issueKey
      });
      setGraphPublishTarget(null);
      const syncResult = await invoke('syncGraph');
      await load();
      if (syncResult?.success !== true || result?.cleanup?.success === false) {
        setStatusAppearance('warning');
        setStatus('Publishing preference saved, but Teamwork Graph synchronisation or cleanup requires attention.');
      } else {
        setStatusAppearance('success');
        setStatus(approved ? 'Publishing approved and synchronisation completed.' : 'Publishing approval withdrawn and cleanup completed.');
      }
    } catch {
      setStatusAppearance('error');
      setStatus('The publishing operation could not be completed. Refresh and verify the current publishing status.');
    } finally {
      setGraphPublishingBusy(false);
    }
  };
  const deleteDecision = async (id) => {
    try {
      setStatus('Deleting decision...');
      const result = await invoke('deleteDecision', {
        id
      });
      if (selectedDecisionId === id) setSelectedDecisionId(null);
      await load();
      if (result.graphCleanup && result.graphCleanup.success === false) {
        setStatusAppearance('warning');
        setStatus(result.graphCleanup.message || 'Decision deleted locally, but Teamwork Graph cleanup failed.');
      } else {
        setStatusAppearance('success');
        setStatus('Decision deleted.');
      }
    } catch (error) {
      setStatusAppearance('error');
      setStatus(`Could not delete the decision: ${error && error.message ? error.message : String(error)}`);
    }
  };
  const approveRevision = async (id) => {
    try {
      setStatus('Approving revision...');
      const result = await invoke('approveRevision', {
        id
      });
      setStatusAppearance('success');
      setStatus(result.commentPosted ? 'Revision approved and a Jira comment was posted.' : 'Revision approved. The Jira comment could not be posted.');
      await load();
    } catch (error) {
      setStatusAppearance('error');
      setStatus(`Could not approve the revision: ${error && error.message ? error.message : String(error)}`);
    }
  };
  const rejectRevision = async (id) => {
    try {
      await invoke('rejectRevision', {
        id
      });
      setStatusAppearance('success');
      setStatus('Draft rejected.');
      await load();
    } catch (error) {
      setStatusAppearance('error');
      setStatus(`Could not reject the revision: ${error && error.message ? error.message : String(error)}`);
    }
  };
  const recheckAll = async () => {
    try {
      setStatus('Re-checking decisions against Jira...');
      const result = await invoke('recheckAll');
      setStatusAppearance('success');
      setStatus(`Checked ${result.checked} decision(s); ${result.alerts} alert(s) found.`);
      await load();
    } catch (error) {
      setStatusAppearance('error');
      setStatus(`Could not re-check decisions: ${error && error.message ? error.message : String(error)}`);
    }
  };
  const syncGraph = async () => {
    try {
      setStatus('Synchronising decisions to Teamwork Graph...');
      const result = await invoke('syncGraph');
      setStatusAppearance(getGraphSyncAppearance(result));
      setStatus(result.message || 'Teamwork Graph synchronisation completed.');
      await load();
    } catch (error) {
      setStatusAppearance('error');
      setStatus(`Could not synchronise: ${error && error.message ? error.message : String(error)}`);
    }
  };
  const filteredDecisions = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = decisions.filter((decision) => {
      const matchesSearch = !query || decision.title.toLowerCase().includes(query) || (decision.owner || '').toLowerCase().includes(query) || decision.issueKey.toLowerCase().includes(query);
      const hasAlert = alerts.some((alert) => alert.id === decision.id);
      const matchesRisk = riskFilter === 'All' || riskFilter === 'At risk' && hasAlert || riskFilter === 'In sync' && !hasAlert;
      return matchesSearch && matchesRisk;
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === 'Decision') return a.title.localeCompare(b.title);
      if (sortBy === 'Owner') return (a.owner || '').localeCompare(b.owner || '');
      return (a.expectedDueDate || '').localeCompare(b.expectedDueDate || '');
    });
  }, [decisions, alerts, search, riskFilter, sortBy]);
  const driftSummary = useMemo(() => summarizeDriftAlerts(alerts), [alerts]);
  const sortedAlerts = useMemo(() => filterDriftAlerts(alerts), [alerts]);
  const filteredDriftAlerts = useMemo(() => filterDriftAlerts(alerts, {
    severity: driftSeverityFilter,
    category: driftCategoryFilter
  }), [alerts, driftSeverityFilter, driftCategoryFilter]);
  const recentActivity = useMemo(() => buildDecisionActivity(decisions, alerts, approvalHistory).slice(0, 6), [decisions, alerts, approvalHistory]);
  const decisionsWithDocumentation = contextGraph.filter((decision) => Array.isArray(decision.confluencePages) && decision.confluencePages.length > 0).length;
  const documentationCoverage = decisions.length ? Math.round(decisionsWithDocumentation / decisions.length * 100) : 0;
  const decisionRows = filteredDecisions.map((decision) => {
    const alert = alerts.find((item) => item.id === decision.id);
    const graphDecision = contextGraph.find((item) => item.id === decision.id);
    const accessiblePageCount = graphDecision && Array.isArray(graphDecision.confluencePages) ? graphDecision.confluencePages.length : 0;
    return {
      key: decision.id,
      cells: [{
        key: 'decision',
        content: <Stack space="space.050"> <Strong>{decision.title}</Strong> {decision.revisionNote ? <Text size="small">{decision.revisionNote}</Text> : null} {decision.issueSummary ? <Text size="small" color="color.text.subtle">{decision.issueSummary}</Text> : null} </Stack>
      }, {
        key: 'owner',
        content: <Text>{decision.owner || 'Unassigned'}</Text>
      }, {
        key: 'issue',
        content: <Text>{decision.issueKey}</Text>
      }, {
        key: 'docs',
        content: <Text>{accessiblePageCount}</Text>
      }, {
        key: 'created',
        content: <Text>{formatDate(decision.createdAt && decision.createdAt.slice(0, 10))}</Text>
      }, {
        key: 'date',
        content: <Text>{formatDate(decision.expectedDueDate)}</Text>
      }, {
        key: 'status',
        content: <Lozenge appearance={alert ? SEVERITY_APPEARANCE[alert.severity] : 'success'}> {alert ? alert.severity : 'In sync'} </Lozenge>
      }, {
        key: 'action',
        content: <Stack space="space.100">
  <Inline space="space.100">
    <Button appearance="subtle" onClick={() => openDecisionDetails(decision)}>
      Details
    </Button>
    <Button appearance="subtle" onClick={() => deleteDecision(decision.id)}>
      Delete
    </Button>
  </Inline>
  <Lozenge appearance={isGraphPublishingApproved(decision) ? 'success' : 'default'}>
    {isGraphPublishingApproved(decision) ? 'Publishing approved' : 'Private by policy'}
  </Lozenge>
  {canPublishGraph ? <Button appearance="subtle" isDisabled={graphPublishingBusy} onClick={() => setGraphPublishTarget({
            decision,
            approved: !isGraphPublishingApproved(decision)
          })}>
      {isGraphPublishingApproved(decision) ? 'Withdraw publication' : 'Publish to Teamwork Graph'}
    </Button> : null}
        </Stack>
      }]
    };
  });
  const selectedDecision = decisions.find((decision) => decision.id === selectedDecisionId);
  const selectedAlertDecision = selectedDriftAlert ? decisions.find((decision) => decision.id === selectedDriftAlert.id) : null;
  const selectedAlertPages = selectedDriftAlert ? contextGraph.find((decision) => decision.id === selectedDriftAlert.id)?.confluencePages || [] : [];
  const documentLinkedDecisions = confluenceDocument ? contextGraph.flatMap((decision) => (Array.isArray(decision.confluencePages) ? decision.confluencePages : []).filter((page) => page.pageId === confluenceDocument.pageId).map((page) => ({
    decision,
    page
  }))) : [];
  const documentComparisons = confluenceDocument ? compareDocumentDates(confluenceDocument, documentLinkedDecisions) : [];
  const confluenceDocumentLines = confluenceDocument ? confluenceDocument.content.split('\n') : [];
  const visibleConfluenceDocumentLines = confluenceDocumentLines.slice(0, 250);
  const renderInsightEvidence = (title, items) => items.length > 0 ? <Stack space="space.050" key={title}> <Strong>{title}</Strong> {items.map((item, index) => <Text key={`${title}-${index}`} size="small">{item}</Text>)} </Stack> : null;
  const draftRows = drafts.map((draft) => ({
    key: draft.id,
    cells: [{
      key: 'title',
      content: <Strong>{draft.decisionTitle}</Strong>
    }, {
      key: 'owner',
      content: <Text>{draft.owner || 'Unassigned'}</Text>
    }, {
      key: 'date',
      content: <Text>{formatDate(draft.createdAt && draft.createdAt.slice(0, 10))}</Text>
    }, {
      key: 'status',
      content: <Lozenge appearance="inprogress">Pending</Lozenge>
    }, {
      key: 'proposal',
      content: <Stack space="space.050"> <Text> Needed by {formatDate(draft.oldNeededBy)} to {formatDate(draft.newNeededBy)} </Text> <Text size="small">{draft.reason}</Text> <Text size="small">{draft.wording}</Text> </Stack>
    }, {
      key: 'action',
      content: <Inline space="space.100">
    <Button appearance="primary" onClick={() => approveRevision(draft.id)}>
      Approve
    </Button>
    <Button appearance="subtle" onClick={() => rejectRevision(draft.id)}>
      Reject
    </Button>
  </Inline>
    }]
  }));
  const historyRows = approvalHistory.map((draft) => ({
    key: draft.revisionId || `${draft.id}-${draft.status}-${draft.createdAt}`,
    cells: [{
      key: 'title',
      content: <Strong>{draft.decisionTitle}</Strong>
    }, {
      key: 'owner',
      content: <Text>{draft.owner || 'Unassigned'}</Text>
    }, {
      key: 'requested',
      content: <Text>{formatDate(draft.createdAt && draft.createdAt.slice(0, 10))}</Text>
    }, {
      key: 'resolved',
      content: <Text>{formatDate(draft.resolvedAt && draft.resolvedAt.slice(0, 10))}</Text>
    }, {
      key: 'status',
      content: <Lozenge appearance={draft.status === 'approved' ? 'success' : draft.status === 'rejected' ? 'removed' : 'inprogress'}> {draft.status === 'approved' ? 'Approved' : draft.status === 'rejected' ? 'Rejected' : 'Pending'} </Lozenge>
    }, {
      key: 'wording',
      content: <Text>{draft.wording || '-'}</Text>
    }]
  }));
  const recentDecisionRows = [...decisions].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 6).map((decision) => {
    const alert = alerts.find((item) => item.id === decision.id);
    return {
      key: decision.id,
      cells: [{
        key: 'decision',
        content: <Strong>{decision.title}</Strong>
      }, {
        key: 'owner',
        content: <Text>{decision.owner || 'Unassigned'}</Text>
      }, {
        key: 'issue',
        content: <Text>{decision.issueKey}</Text>
      }, {
        key: 'date',
        content: <Text>{formatDate(decision.expectedDueDate)}</Text>
      }, {
        key: 'status',
        content: <Lozenge appearance={alert ? SEVERITY_APPEARANCE[alert.severity] : 'success'}> {alert ? alert.severity : 'In sync'} </Lozenge>
      }, {
        key: 'action',
        content: <Button appearance="subtle" onClick={() => openDecisionDetails(decision)}> Inspect </Button>
      }]
    };
  });
  if (loading) {
    return <Stack space="space.300"> <PageHeader eyebrow="OPTIMA OS" title="Decision intelligence" description="Monitor commitments, drift, approvals and delivery dependencies." compact actions={<Button appearance="primary" iconBefore="add" onClick={openDecisionForm}> Log decision </Button>} /> <Box padding="space.200" xcss={PRODUCT_STYLES.panel}> <Inline space="space.100" alignBlock="center"> <Spinner size="medium" /> <Text>Loading workspace data...</Text> </Inline> </Box> </Stack>;
  }
  return ( <Stack space="space.300"> <Box padding="space.100"> <Inline spread="space-between" alignBlock="center"> <Stack space="space.100"> <Text size="small" color="color.text.subtle"> DECISION INTELLIGENCE </Text> <Text> Keep decisions aligned with delivery, approvals and supporting evidence. </Text> </Stack>
<Inline space="space.100" alignBlock="center">
  {pendingRefreshes > 0 ? (
    <Inline space="space.050" alignBlock="center">
      <Spinner size="small" />
      <Text size="small" color="color.text.subtle">Refreshing...</Text>
    </Inline>
  ) : null}
  <Button appearance="primary" iconBefore="add" onClick={openDecisionForm}>
    Log decision
  </Button>
</Inline>
</Inline> </Box>
  {status ? (
    <SectionMessage appearance={statusAppearance}>
      <Text>{status}</Text>
    </SectionMessage>
  ) : null}
  {dashboardError ? (
    <SectionMessage appearance="error">
      <Text>Workspace data could not be refreshed: {dashboardError}</Text>
      <SectionMessageAction onClick={() => load()}>Retry loading</SectionMessageAction>
    </SectionMessage>
  ) : null}
{initialDetailsLoading ? (
  <Inline space="space.100" alignBlock="center">
    <Spinner size="small" />
    <Text size="small" color="color.text.subtle">
      Loading documentation, graph and integration details...
    </Text>
  </Inline>
) : null}
  <Tabs id="decision-os-navigation" key="decision-os-navigation">
    <TabList>
      <Tab>Overview</Tab>
      <Tab>Decisions</Tab>
      <Tab>Drift</Tab>
      <Tab>Approvals</Tab>
      <Tab>Graph</Tab>
      <Tab>Integrations</Tab>
    </TabList>

    <TabPanel>
      <Stack space="space.300">
        <PageHeader
          eyebrow="OVERVIEW"
          title="Decision command centre"
          description="A prioritized view of commitments that need attention."
          compact
          actions={
            <>
              <Button onClick={recheckAll}>Re-check decisions</Button>
              <Button appearance="primary" onClick={syncGraph}>Sync Teamwork Graph</Button>
            </>
          }
        />

        <Inline space="space.150">
          <MetricCard label="Total decisions" value={decisions.length} detail="Recorded commitments" tone="blue" />
          <MetricCard label="Decisions at risk" value={alerts.length} detail="Active drift alerts" tone="red" />
          <MetricCard label="Pending approvals" value={drafts.length} detail="Revisions awaiting review" tone="purple" />
          <MetricCard
            label="Open actions"
            value={alerts.length + drafts.length}
            detail={`${alerts.length} drift alerts · ${drafts.length} approvals`}
          />
        </Inline>

        <Inline space="space.150">
          <MetricCard
            label="Documentation coverage"
            value={
  initialDetailsLoading
    ? '—'
    : decisions.length
      ? `${documentationCoverage}%`
      : '—'
}
            detail={decisions.length
              ? `${decisionsWithDocumentation} of ${decisions.length} decisions have an accessible linked page`
              : 'No decisions have been recorded'}
            tone="blue"
          />
          <MetricCard
            label="No supporting documentation"
            value={
  initialDetailsLoading
    ? '—'
    : Math.max(
        0,
        decisions.length - decisionsWithDocumentation
      )
}
            detail="Decisions without an accessible linked page"
            tone={decisions.length > decisionsWithDocumentation ? 'purple' : 'green'}
          />
        </Inline>

        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading
              title="Risk distribution"
              description="Active alerts grouped by their detected severity."
            />
            <Inline space="space.150">
              <MetricCard label="Critical" value={driftSummary.critical} detail="Immediate attention" />
              <MetricCard label="High" value={driftSummary.high} detail="Elevated delivery risk" />
              <MetricCard label="Medium" value={driftSummary.medium} detail="Monitor and follow up" />
            </Inline>
          </Stack>
        </Box>

        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading
              title="Recent activity"
              description="Events shown only where the underlying record has a timestamp."
            />
            {recentActivity.length === 0 ? (
              <Text>No timestamped decision activity is available yet.</Text>
            ) : (
              recentActivity.map((event) => {
                const decision = decisions.find((item) => item.id === event.decisionId);
                return (
                  <Inline key={event.id} spread="space-between" alignBlock="center">
                    <Stack space="space.050">
                      <Text><Strong>{event.label}</Strong> · {event.title}</Text>
                      <Text size="small" color="color.text.subtle">
                        {formatDateTime(event.timestamp)}
                      </Text>
                    </Stack>
                    {decision ? (
                      <Button appearance="subtle" onClick={() => openDecisionDetails(decision)}>
                        Open decision
                      </Button>
                    ) : null}
                  </Inline>
                );
              })
            )}
          </Stack>
        </Box>

        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading
              title="Priority drift"
              description="Highest severity first, then the greatest schedule impact."
            />
        {sortedAlerts.length === 0 ? (
          <SectionMessage appearance="success">
                <Text>No active drift alerts. There are no current signals requiring review.</Text>
          </SectionMessage>
        ) : (
                sortedAlerts.slice(0, 4).map((alert) => (
                  <Box key={alert.id} padding="space.150" xcss={PRODUCT_STYLES.alertCard}>
                    <Stack space="space.100">
                      <Inline spread="space-between" alignBlock="center">
                        <Stack space="space.050">
                          <Strong>{alert.decisionTitle}</Strong>
                          <Text size="small" color="color.text.subtle">
                            {alert.driftType} · {alert.issueKey} · Owner: {alert.owner || 'Unassigned'}
                          </Text>
                        </Stack>
                        <Lozenge appearance={SEVERITY_APPEARANCE[alert.severity] || 'default'}>
                          {alert.severity}
                        </Lozenge>
                      </Inline>
                      <Stack space="space.050">
                        <Text size="small"><Strong>Why it matters</Strong></Text>
                        <Text>{alert.message}</Text>
                      </Stack>
                      <Inline spread="space-between" alignBlock="center">
                        <Text size="small" color="color.text.subtle">
                          Needed by {formatDate(alert.expectedDueDate)}
                          {alert.actualDueDate
                            ? ` · Jira due ${formatDate(alert.actualDueDate)}`
                            : ''}
                        </Text>
                        <Button appearance="subtle" onClick={() => setSelectedDriftAlert(alert)}>
                          Inspect alert
                        </Button>
                      </Inline>
                    </Stack>
                  </Box>
                ))
        )}
          </Stack>
        </Box>

        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading title="Recent decisions" description="Latest recorded commitments by creation date." />
            {recentDecisionRows.length === 0 ? (
              <SectionMessage>
                <Text>No decisions have been logged.</Text>
                <SectionMessageAction onClick={() => setStatus('Open Decisions to record a commitment.')}>
                  View decision registry
                </SectionMessageAction>
              </SectionMessage>
            ) : (
              <DynamicTable
                caption="Recent decision activity"
                head={{
                  cells: [
                    { key: 'decision', content: 'Decision' },
                    { key: 'owner', content: 'Owner' },
                    { key: 'issue', content: 'Jira issue' },
                    { key: 'date', content: 'Target date' },
                    { key: 'status', content: 'Risk status' },
                    { key: 'action', content: 'Details' },
                  ],
                }}
                rows={recentDecisionRows}
              />
            )}
          </Stack>
        </Box>

        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading title="Pending approvals" description="Proposed revisions remain unchanged until approved." />
            {drafts.length === 0 ? (
              <Text>No revisions are waiting for approval.</Text>
            ) : (
              <DynamicTable
                caption="Pending decision revisions"
                head={{
                  cells: [
                    { key: 'title', content: 'Decision' },
                    { key: 'owner', content: 'Requested by' },
                    { key: 'date', content: 'Submitted' },
                    { key: 'status', content: 'Status' },
                    { key: 'proposal', content: 'Proposed revision' },
                    { key: 'action', content: 'Review' },
                  ],
                }}
                rows={draftRows.slice(0, 3)}
              />
            )}
          </Stack>
        </Box>
      </Stack>
    </TabPanel>

    <TabPanel>
      <Stack space="space.300">
        <PageHeader
          eyebrow="DECISION REGISTRY"
          title="Business commitments"
          description="Record the decision, accountable owner, delivery dependency and date the work is needed."
        />
        <Box padding="space.150" xcss={PRODUCT_STYLES.filterBar}>
          <Inline space="space.200" alignBlock="end">
          <Box>
            <Label labelFor="decision-search">Search records</Label>
            <Textfield
              id="decision-search"
              placeholder="Decision, owner or Jira key"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Box>
          <Box>
            <Label labelFor="risk-filter">Risk status</Label>
            <Select
              inputId="risk-filter"
              options={[
                { label: 'All decisions', value: 'All' },
                { label: 'At risk', value: 'At risk' },
                { label: 'In sync', value: 'In sync' },
              ]}
              value={{
                label: riskFilter === 'All' ? 'All decisions' : riskFilter,
                value: riskFilter,
              }}
              onChange={(option) => setRiskFilter(option.value)}
            />
          </Box>
          <Box>
            <Label labelFor="decision-sort">Sort records</Label>
            <Select
              inputId="decision-sort"
              options={[
                { label: 'Target date', value: 'Target date' },
                { label: 'Decision', value: 'Decision' },
                { label: 'Owner', value: 'Owner' },
              ]}
              value={{ label: sortBy, value: sortBy }}
              onChange={(option) => setSortBy(option.value)}
            />
          </Box>
          </Inline>
        </Box>

        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading
              title="Decision records"
              description={`${filteredDecisions.length} of ${decisions.length} records`}
            />
            {filteredDecisions.length === 0 ? (
              <SectionMessage><Text>No decisions match the current filters.</Text></SectionMessage>
            ) : (
              <DynamicTable
                caption="Decision registry records"
                head={{
                  cells: [
                    { key: 'decision', content: 'Decision' },
                    { key: 'owner', content: 'Owner' },
                    { key: 'issue', content: 'Jira issue' },
                    { key: 'docs', content: 'Accessible docs' },
                    { key: 'created', content: 'Created' },
                    { key: 'date', content: 'Target date' },
                    { key: 'status', content: 'Risk status' },
                    { key: 'action', content: 'Actions' },
                  ],
                }}
                rows={decisionRows}
              />
            )}
          </Stack>
        </Box>
        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading
              title="Create a decision"
              description="Use the shared decision form to create a record from the dashboard or registry."
            />
            <Button appearance="primary" iconBefore="add" onClick={openDecisionForm}>
              Log decision
            </Button>
          </Stack>
        </Box>
      </Stack>
    </TabPanel>

    <TabPanel>
      <Stack space="space.300">
        <PageHeader
          eyebrow="DECISION DRIFT"
          title="Commitments at risk"
          description="Monitor where Jira delivery signals no longer align with the dates and assumptions behind business decisions."
          actions={<Button appearance="primary" onClick={recheckAll}>Re-check decisions</Button>}
        />
        <Inline space="space.150">
          <MetricCard label="Active alerts" value={driftSummary.total} detail="Current detected drift" />
          <MetricCard label="Critical" value={driftSummary.critical} detail="Highest urgency" />
          <MetricCard label="High" value={driftSummary.high} detail="Elevated risk" />
          <MetricCard label="Medium" value={driftSummary.medium} detail="Monitor closely" />
        </Inline>
        <Box padding="space.150" xcss={PRODUCT_STYLES.filterBar}>
          <Inline space="space.200" alignBlock="end">
            <Box>
              <Label labelFor="drift-severity-filter">Severity</Label>
              <Select
                inputId="drift-severity-filter"
                options={[
                  { label: 'All severities', value: 'All' },
                  { label: 'Critical', value: 'Critical' },
                  { label: 'High', value: 'High' },
                  { label: 'Medium', value: 'Medium' },
                  { label: 'Low', value: 'Low' },
                ]}
                value={{
                  label: driftSeverityFilter === 'All' ? 'All severities' : driftSeverityFilter,
                  value: driftSeverityFilter,
                }}
                onChange={(option) => setDriftSeverityFilter(option.value)}
              />
            </Box>
            <Box>
              <Label labelFor="drift-category-filter">Drift category</Label>
              <Select
                inputId="drift-category-filter"
                options={[
                  { label: 'All categories', value: 'All' },
                  ...driftSummary.categories.map((category) => ({
                    label: category,
                    value: category,
                  })),
                ]}
                value={{
                  label: driftCategoryFilter === 'All' ? 'All categories' : driftCategoryFilter,
                  value: driftCategoryFilter,
                }}
                onChange={(option) => setDriftCategoryFilter(option.value)}
              />
            </Box>
            <Text size="small" color="color.text.subtle">
              The current alert feed has no separate status field; all listed findings are active.
            </Text>
          </Inline>
        </Box>
        <Stack space="space.150">
          <SectionHeading
            title="Prioritized alerts"
            description={`${filteredDriftAlerts.length} of ${alerts.length} active alerts · sorted by severity and lateness`}
          />
          {filteredDriftAlerts.length === 0 ? (
            <SectionMessage appearance={alerts.length === 0 ? 'success' : 'information'}>
              <Text>
                {alerts.length === 0
                  ? 'No active drift alerts are available.'
                  : 'No alerts match these filters. Adjust severity or category to broaden the view.'}
              </Text>
            </SectionMessage>
          ) : (
            filteredDriftAlerts.map((alert) => {
              const linkedPages =
                contextGraph.find((decision) => decision.id === alert.id)?.confluencePages || [];
              return (
                <Box key={alert.id} padding="space.200" xcss={PRODUCT_STYLES.alertCard}>
                  <Stack space="space.150">
                    <Inline spread="space-between" alignBlock="center">
                      <Stack space="space.050">
                        <Text size="small" color="color.text.subtle">
                          {alert.driftType} · Jira {alert.issueKey}
                        </Text>
                        <Heading size="small">{alert.decisionTitle}</Heading>
                      </Stack>
                      <Lozenge appearance={SEVERITY_APPEARANCE[alert.severity] || 'default'}>
                        {alert.severity}
                      </Lozenge>
                    </Inline>
                    <Stack space="space.050">
                      <Text size="small"><Strong>Why it matters</Strong></Text>
                      <Text>{alert.message}</Text>
                    </Stack>
                    <Inline space="space.200">
                      <Text size="small"><Strong>Owner:</Strong> {alert.owner || 'Unassigned'}</Text>
                      <Text size="small"><Strong>Needed by:</Strong> {formatDate(alert.expectedDueDate)}</Text>
                      {alert.actualDueDate ? (
                        <Text size="small"><Strong>Jira due:</Strong> {formatDate(alert.actualDueDate)}</Text>
                      ) : null}
                      {alert.daysLate > 0 ? (
                        <Text size="small"><Strong>Schedule impact:</Strong> {alert.daysLate} days</Text>
                      ) : null}
                      {alert.detectedAt ? (
                        <Text size="small"><Strong>Detected:</Strong> {formatDate(alert.detectedAt.slice(0, 10))}</Text>
                      ) : null}
                    </Inline>
                    {linkedPages.length > 0 ? (
                      <Stack space="space.050">
                        <Text size="small"><Strong>Verified decision documentation</Strong></Text>
                        {linkedPages.map((page) => (
                          <Link key={page.pageId} href={page.url} openNewTab>{page.title}</Link>
                        ))}
                      </Stack>
                    ) : null}
                    <Inline space="space.100">
                      <Button appearance="primary" onClick={() => setSelectedDriftAlert(alert)}>
                        Review alert
                      </Button>
                      <Button
                        appearance="subtle"
                        onClick={() => {
                          const decision = decisions.find((item) => item.id === alert.id);
                          if (decision) openDecisionDetails(decision);
                        }}
                      >
                        Open decision
                      </Button>
                    </Inline>
                  </Stack>
                </Box>
              );
            })
          )}
        </Stack>
      </Stack>
    </TabPanel>

    <TabPanel>
      <Stack space="space.300">
        <PageHeader
          eyebrow="APPROVALS"
          title="Review proposed revisions"
          description="Original decisions remain in force until an authorised user approves a proposed change."
          actions={<Button onClick={refreshPendingApprovals}>Refresh approvals</Button>}
        />
        <Inline space="space.150">
          <MetricCard label="Pending" value={drafts.length} detail="Awaiting human review" />
          <MetricCard
            label="Approved"
            value={approvalHistory.filter((item) => item.status === 'approved').length}
            detail="Recorded outcomes"
          />
          <MetricCard
            label="Rejected"
            value={approvalHistory.filter((item) => item.status === 'rejected').length}
            detail="Original decision preserved"
          />
        </Inline>
        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading
              title="Pending requests"
              description="Review the proposal and its delivery rationale before applying."
            />
            {draftRows.length === 0 ? (
              <SectionMessage><Text>No revisions are waiting for approval.</Text></SectionMessage>
            ) : (
              <DynamicTable
                caption="Pending approval requests"
                head={{ cells: [
                  { key: 'title', content: 'Original decision' },
                  { key: 'owner', content: 'Owner' },
                  { key: 'date', content: 'Submitted' },
                  { key: 'status', content: 'Status' },
                  { key: 'proposal', content: 'Proposed revision' },
                  { key: 'action', content: 'Review' },
                ] }}
                rows={draftRows}
              />
            )}
          </Stack>
        </Box>
        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading
              title="Approval history"
              description="Completed outcomes for decision revisions."
            />
            {historyRows.length === 0 ? (
              <SectionMessage><Text>No approval history is available.</Text></SectionMessage>
            ) : (
              <DynamicTable
                caption="Approval history"
                head={{ cells: [
                  { key: 'title', content: 'Decision' },
                  { key: 'owner', content: 'Decision owner' },
                  { key: 'requested', content: 'Requested' },
                  { key: 'resolved', content: 'Resolved' },
                  { key: 'status', content: 'Outcome' },
                  { key: 'wording', content: 'Revision' },
                ] }}
                rows={historyRows}
              />
            )}
          </Stack>
        </Box>
      </Stack>
    </TabPanel>

    <TabPanel>
      <Stack space="space.300">
        <PageHeader
          eyebrow="CONTEXT GRAPH"
          title="Decision relationships"
          description="Explore verified relationships between recorded decisions, Jira work, Confluence documentation and detected drift."
          actions={<Button appearance="primary" onClick={syncGraph}>Sync Teamwork Graph</Button>}
        />
        {contextGraphConfluenceWarning ? (
          <SectionMessage appearance="warning">
            <Text>
              Some linked Confluence pages could not be verified and are hidden.
            </Text>
          </SectionMessage>
        ) : null}
        {contextGraphError ? (
          <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
            <SectionMessage appearance="error">
              <Text>Context Graph could not be loaded: {contextGraphError}</Text>
              <SectionMessageAction onClick={() => load()}>
                Retry loading
              </SectionMessageAction>
            </SectionMessage>
          </Box>
        ) : (
          <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <UpgradedContextGraphView decisions={contextGraph} />
          </Box>
        )}
      </Stack>
    </TabPanel>

    <TabPanel>
      <Stack space="space.300">
        <PageHeader
          eyebrow="INTEGRATIONS"
          title="Connected services"
          description="Review service availability, search permission-accessible Confluence pages and synchronise graph data."
          actions={<Button onClick={syncGraph}>Sync Teamwork Graph</Button>}
        />
        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.150">
            <SectionHeading title="Connection status" description="Current integration availability reported by Optima OS." />
            {integrations ? (
              <Inline space="space.150">
                {Object.entries(integrations).map(([key, value]) => (
                  <Box key={key} padding="space.150" xcss={PRODUCT_STYLES.metric}>
                    <Stack space="space.100">
                      <Text size="small" color="color.text.subtle">
                        {key === 'teamworkGraph'
                          ? 'TEAMWORK GRAPH'
                          : key.toUpperCase()}
                      </Text>
                      <Lozenge appearance={STATUS_APPEARANCE[value] || 'default'}>{value}</Lozenge>
                      <Text size="small">
                        {key === 'confluence'
                          ? 'Search pages you are authorised to view.'
                          : key === 'teamworkGraph'
                            ? 'Decision relationship synchronisation.'
                            : 'Application service status.'}
                      </Text>
                    </Stack>
                  </Box>
                ))}
              </Inline>
            ) : (
              <SectionMessage appearance="warning">
                <Text>Integration status is unavailable.</Text>
              </SectionMessage>
            )}
          </Stack>
        </Box>
        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.200">
            <SectionHeading
              title="Confluence search"
              description="Search pages available to your account by topic or Jira issue key."
            />
          <Inline space="space.100" alignBlock="end">
            <Box>
              <Label labelFor="confluence-search">Search terms or Jira issue key</Label>
              <Textfield
                id="confluence-search"
                maxLength={200}
                placeholder="e.g. launch plan or PROJ-123"
                value={confluenceSearchTerm}
                isDisabled={confluenceSearchLoading}
                onChange={(event) => setConfluenceSearchTerm(event.target.value)}
              />
            </Box>
            <Button
              appearance="primary"
              isDisabled={confluenceSearchLoading}
              onClick={() => runConfluenceSearch(0, false)}
            >
              Search
            </Button>
          </Inline>
          {confluenceSearchLoading ? (
            <Inline space="space.100" alignBlock="center">
              <Spinner size="small" />
              <Text>Searching Confluence...</Text>
            </Inline>
          ) : null}
          {confluenceSearchError ? (
            <SectionMessage appearance="error">
              <Text>{confluenceSearchError}</Text>
            </SectionMessage>
          ) : null}
          {confluenceHasSearched &&
          !confluenceSearchLoading &&
          !confluenceSearchError &&
          confluenceResults.length === 0 &&
          !confluenceHasMore ? (
            <SectionMessage><Text>No matching Confluence pages were found.</Text></SectionMessage>
          ) : null}
          {confluenceResults.slice(0, confluenceVisibleCount).map((page) => {
            const linkedDecisions = contextGraph.filter((decision) =>
              (Array.isArray(decision.confluencePages) ? decision.confluencePages : [])
                .some((linkedPage) => linkedPage.pageId === page.id)
            );
            return (
              <Box key={page.id} padding="space.150" xcss={PRODUCT_STYLES.alertCard}>
                <Stack space="space.100">
                  {page.url ? (
                    <Link href={page.url} openNewTab>{page.title}</Link>
                  ) : (
                    <Strong>{page.title}</Strong>
                  )}
                  {page.relevanceLabel ? (
                    <Text size="small">{page.relevanceLabel}</Text>
                  ) : null}
                  {page.space ? (
                    <Text size="small" color="color.text.subtle">
                      Space: {page.space.name || page.space.key || page.space.id || 'Unknown'}
                    </Text>
                  ) : null}
                  {page.excerpt ? <Text size="small">{page.excerpt}</Text> : null}
                  {contextGraphError ? (
                    <Text size="small" color="color.text.subtle">Decision link status unavailable.</Text>
                  ) : linkedDecisions.length > 0 ? (
                    <Inline space="space.050" alignBlock="center">
                      <Lozenge appearance="new">
                        Linked to {linkedDecisions.length} decision{linkedDecisions.length === 1 ? '' : 's'}
                      </Lozenge>
                      {linkedDecisions.slice(0, 3).map((decision) => (
                        <Button
                          key={decision.id}
                          appearance="subtle"
                          onClick={() => openDecisionDetails(decision)}
                        >
                          {decision.title}
                        </Button>
                      ))}
                    </Inline>
                  ) : (
                    <Lozenge appearance="default">Not linked</Lozenge>
                  )}
                  <Button
                    appearance="primary"
                    isDisabled={confluenceDocumentLoading}
                    onClick={() => openConfluenceDocument(page.id)}
                  >
                    Read document
                  </Button>
                </Stack>
              </Box>
            );
          })}
          {confluenceVisibleCount < confluenceResults.length ||
          (confluenceHasMore && confluenceNextStart !== null) ? (
            <Button
              isDisabled={confluenceSearchLoading}
              onClick={loadMoreConfluenceResults}
            >
              Load more pages
            </Button>
          ) : null}
          </Stack>
        </Box>
      </Stack>
    </TabPanel>
  </Tabs>
<ModalTransition> {graphPublishTarget ? ( <Modal title={ graphPublishTarget.approved ? 'Approve workspace-wide publishing' : 'Withdraw publication' } width="medium" onClose={() => { if (!graphPublishingBusy) { setGraphPublishTarget(null); } }} > <ModalBody> <Stack space="space.200"> <SectionMessage appearance="warning"> <Text> {graphPublishTarget.approved ? 'The decision title, Jira issue reference and associated link may become visible across the Atlassian workspace, including to users without access to the linked Jira issue. Only publish non-confidential information.' : 'This withdraws publishing approval and requests removal of the decision from Teamwork Graph.'} </Text> </SectionMessage>
      <Text>
        <Strong>Decision:</Strong>{' '}
        {graphPublishTarget.decision.title}
      </Text>

      <Text>
        <Strong>Jira issue:</Strong>{' '}
        {graphPublishTarget.decision.issueKey}
      </Text>

      <Inline space="space.100">
        <Button
          isDisabled={graphPublishingBusy}
          onClick={() => setGraphPublishTarget(null)}
        >
          Cancel
        </Button>

        <Button
          appearance="primary"
          isDisabled={graphPublishingBusy}
          onClick={() =>
            updateGraphPublishing(
              graphPublishTarget.decision,
              graphPublishTarget.approved
            )
          }
        >
          {graphPublishingBusy
            ? 'Processing...'
            : graphPublishTarget.approved
              ? 'Confirm workspace-wide publishing'
              : 'Confirm withdrawal'}
        </Button>
      </Inline>
    </Stack>
  </ModalBody>
</Modal>
) : null} </ModalTransition>
  <ModalTransition>
    {decisionFormOpen ? (
      <Modal
        title="Log decision"
        width="medium"
        shouldScrollInViewport
        onClose={() => setDecisionFormOpen(false)}
      >
        <ModalBody>
          <Stack space="space.200">
            <Text color="color.text.subtle">
              Record a business commitment against Jira work. The same validated workflow is available from the dashboard and registry.
            </Text>
            <Box>
              <Label labelFor="decision-title">Decision statement</Label>
              <Textfield
                id="decision-title"
                placeholder="State the business commitment"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
              {formErrors.title ? (
                <Text><Strong>{formErrors.title}</Strong></Text>
              ) : (
                <Text size="small" color="color.text.subtle">Use a specific, verifiable commitment.</Text>
              )}
            </Box>
            <Box>
              <Label labelFor="decision-owner">Accountable owner</Label>
              <Textfield
                id="decision-owner"
                placeholder="Name"
                value={owner}
                onChange={(event) => setOwner(event.target.value)}
              />
            </Box>
            <Box>
              <Label labelFor="decision-issue">Linked Jira issue key</Label>
              <Textfield
                id="decision-issue"
                placeholder="ATL-2"
                value={issueKey}
                onChange={(event) => setIssueKey(event.target.value)}
              />
              {formErrors.issueKey ? (
                <Text><Strong>{formErrors.issueKey}</Strong></Text>
              ) : null}
            </Box>
            <Box>
              <Label labelFor="decision-date">Needed by</Label>
              <Textfield
                id="decision-date"
                type="date"
                value={expectedDueDate}
                onChange={(event) => setExpectedDueDate(event.target.value)}
              />
              {formErrors.expectedDueDate ? (
                <Text><Strong>{formErrors.expectedDueDate}</Strong></Text>
              ) : null}
            </Box>
          </Stack>
        </ModalBody>
        <ModalFooter>
          <Button
            appearance="primary"
            isDisabled={decisionSaving}
            onClick={saveDecision}
          >
            {decisionSaving ? 'Saving decision…' : 'Save decision'}
          </Button>
          <Button
            appearance="subtle"
            isDisabled={decisionSaving}
            onClick={() => setDecisionFormOpen(false)}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>
    ) : null}
    {confluenceDocumentPageId ? (
      <Modal
        title={confluenceDocument ? confluenceDocument.title : 'Confluence document'}
        width="large"
        shouldScrollInViewport
        onClose={closeConfluenceDocument}
      >
        <ModalBody>
          {confluenceDocumentLoading ? (
            <Inline space="space.100" alignBlock="center">
              <Spinner size="small" />
              <Text>Reading page with your Confluence access...</Text>
            </Inline>
          ) : null}
          {confluenceDocumentError ? (
            <SectionMessage appearance="error">
              <Text>{confluenceDocumentError}</Text>
            </SectionMessage>
          ) : null}
          {confluenceDocument ? (
            <Stack space="space.200">
              <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
                <Stack space="space.100">
                  <SectionHeading
                    title={confluenceDocument.title}
                    description={`Page ID ${confluenceDocument.pageId}`}
                  />
                  <Inline space="space.200">
                    <Text>
                      <Strong>Space:</Strong>{' '}
                      {confluenceDocument.space?.name ||
                        confluenceDocument.space?.key ||
                        'Unavailable'}
                    </Text>
                    <Text>
                      <Strong>Author:</Strong> {confluenceDocument.author || 'Not provided'}
                    </Text>
                    <Text>
                      <Strong>Last updated:</Strong>{' '}
                      {formatDateTime(confluenceDocument.lastUpdatedAt)}
                    </Text>
                  </Inline>
                  {confluenceDocument.url ? (
                    <Link href={confluenceDocument.url} openNewTab>
                      Open in Confluence
                    </Link>
                  ) : null}
                </Stack>
              </Box>

              <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
                <Stack space="space.150">
                  <SectionHeading
                    title="Decision links"
                    description="These are explicit document-to-decision links, not similarity matches."
                  />
                  {contextGraphError ? (
                    <SectionMessage appearance="warning">
                      <Text>Decision link information is unavailable until the Context Graph loads.</Text>
                    </SectionMessage>
                  ) : documentLinkedDecisions.length === 0 ? (
                    <Text>No accessible decision links are recorded for this page.</Text>
                  ) : (
                    documentLinkedDecisions.map(({ decision, page }) => {
                      const updatedSinceLinked =
                        confluenceDocument.lastUpdatedAt &&
                        page.linkedAt &&
                        new Date(confluenceDocument.lastUpdatedAt).getTime() >
                          new Date(page.linkedAt).getTime();
                      return (
                        <Inline
                          key={`${decision.id}-${page.pageId}`}
                          spread="space-between"
                          alignBlock="center"
                        >
                          <Stack space="space.050">
                            <Strong>{decision.title}</Strong>
                            <Text size="small" color="color.text.subtle">
                              Owner: {decision.owner || 'Unassigned'} · {decision.issueKey}
                            </Text>
                            {updatedSinceLinked ? (
                              <Lozenge appearance="inprogress">Updated since linked</Lozenge>
                            ) : null}
                          </Stack>
                          <Button
                            appearance="subtle"
                            onClick={() => {
                              closeConfluenceDocument();
                              openDecisionDetails(decision);
                            }}
                          >
                            Open decision
                          </Button>
                        </Inline>
                      );
                    })
                  )}
                </Stack>
              </Box>

              {documentComparisons.length > 0 ? (
                <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
                  <Stack space="space.150">
                    <SectionHeading
                      title="Decision evidence comparison"
                      description="Date evidence is extracted from the page; review the source context before treating it as a discrepancy."
                    />
                    {documentComparisons.map((comparison) => (
                      <SectionMessage
                        key={comparison.decisionId}
                        appearance={
                          comparison.status === 'date_present'
                            ? 'information'
                            : comparison.status === 'review'
                              ? 'warning'
                              : 'information'
                        }
                      >
                        <Stack space="space.050">
                          <Text><Strong>{comparison.title}</Strong></Text>
                          {comparison.status === 'date_present' ? (
                            <Text>
                              Recorded target date {comparison.targetDate} appears in the document. Its context still needs human review.
                            </Text>
                          ) : comparison.status === 'review' ? (
                            <Text>
                              Decision target: {comparison.targetDate || 'not recorded'} · Dates found: {comparison.extractedDates.join(', ')}. The extracted dates may refer to other milestones.
                            </Text>
                          ) : (
                            <Text>
                              No dates were extracted for comparison with the recorded target {comparison.targetDate || 'date'}.
                            </Text>
                          )}
                        </Stack>
                      </SectionMessage>
                    ))}
                  </Stack>
                </Box>
              ) : null}

              <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
                <Stack space="space.150">
                  <SectionHeading
                    title="Document intelligence"
                    description="Extractive signals from the page text; these are not AI interpretations."
                  />
                  {confluenceDocument.insights.summary ? (
                    <Stack space="space.050">
                      <Strong>Concise summary</Strong>
                      <Text>{confluenceDocument.insights.summary}</Text>
                    </Stack>
                  ) : (
                    <Text>No summary can be extracted from the available page text.</Text>
                  )}
                  {renderInsightEvidence('Requirements', confluenceDocument.insights.requirements)}
                  {renderInsightEvidence('Dates and deadlines', confluenceDocument.insights.dates)}
                  {renderInsightEvidence('Owners and responsibilities', confluenceDocument.insights.owners)}
                  {renderInsightEvidence('Commitments and deliverables', confluenceDocument.insights.commitments)}
                  {renderInsightEvidence('Risks and dependencies', confluenceDocument.insights.risksAndDependencies)}
                  {renderInsightEvidence('Jira issue references', confluenceDocument.insights.jiraIssues)}
                  {renderInsightEvidence('Decision references', confluenceDocument.insights.decisionReferences)}
                  <Text size="small" color="color.text.subtle">
                    Extracted details are evidence snippets or explicit references from the document. No AI-generated interpretation is applied.
                  </Text>
                </Stack>
              </Box>

              <Box
                padding="space.200"
                xcss={xcss({
                  backgroundColor: 'color.background.default',
                  borderColor: 'color.border',
                  borderWidth: '1px',
                  borderStyle: 'solid',
                  borderRadius: '6px',
                  overflow: 'auto',
                  maxHeight: '520px',
                })}
              >
                <Stack space="space.100">
                  <SectionHeading title="Page content" />
                  {confluenceDocument.content ? (
                    visibleConfluenceDocumentLines.map((line, index) =>
                      /^#{1,6}\s/.test(line) ? (
                        <Heading key={`document-line-${index}`} size="small">
                          {line.replace(/^#{1,6}\s/, '')}
                        </Heading>
                      ) : (
                        <Text key={`document-line-${index}`}>{line}</Text>
                      )
                    )
                  ) : (
                    <Text>This page has no readable text content.</Text>
                  )}
                  {confluenceDocumentLines.length > visibleConfluenceDocumentLines.length ? (
                    <Text size="small" color="color.text.subtle">
                      Reader display is limited to the first 250 lines. Open the source page for the full document.
                    </Text>
                  ) : null}
                  {confluenceDocument.truncated ? (
                    <SectionMessage appearance="information">
                      <Text>
                        The retrieved text was truncated at the safe content-size limit.
                        {confluenceDocument.url ? ' Open the source page for the complete document.' : ''}
                      </Text>
                    </SectionMessage>
                  ) : null}
                </Stack>
              </Box>
            </Stack>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button appearance="subtle" onClick={closeConfluenceDocument}>Close reader</Button>
        </ModalFooter>
      </Modal>
    ) : null}
    {selectedDriftAlert ? (
      <Modal
        title={`Drift alert · ${selectedDriftAlert.severity}`}
        width="medium"
        shouldScrollInViewport
        onClose={() => setSelectedDriftAlert(null)}
      >
        <ModalBody>
          <Stack space="space.200">
            <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
              <Stack space="space.100">
                <SectionHeading
                  title="Original decision"
                  description={selectedDriftAlert.decisionTitle}
                />
                <Inline space="space.200">
                  <Text><Strong>Owner:</Strong> {selectedDriftAlert.owner || 'Unassigned'}</Text>
                  <Text><Strong>Jira issue:</Strong> {selectedDriftAlert.issueKey}</Text>
                </Inline>
                <Text>
                  <Strong>Commitment needed by:</Strong>{' '}
                  {formatDate(selectedDriftAlert.expectedDueDate)}
                </Text>
              </Stack>
            </Box>
            <Box padding="space.200" xcss={PRODUCT_STYLES.alertCard}>
              <Stack space="space.100">
                <SectionHeading
                  title="What changed"
                  actions={
                    <Lozenge appearance={SEVERITY_APPEARANCE[selectedDriftAlert.severity] || 'default'}>
                      {selectedDriftAlert.severity}
                    </Lozenge>
                  }
                />
                <Text size="small" color="color.text.subtle">
                  {selectedDriftAlert.driftType}
                </Text>
                <Stack space="space.050">
                  <Text size="small"><Strong>Why it matters</Strong></Text>
                  <Text>{selectedDriftAlert.message}</Text>
                </Stack>
                <Inline space="space.200">
                  {selectedDriftAlert.actualDueDate ? (
                    <Text><Strong>Current Jira due date:</Strong> {formatDate(selectedDriftAlert.actualDueDate)}</Text>
                  ) : null}
                  {selectedDriftAlert.issueStatus ? (
                    <Text><Strong>Jira status:</Strong> {selectedDriftAlert.issueStatus}</Text>
                  ) : null}
                  {selectedDriftAlert.daysLate > 0 ? (
                    <Text><Strong>Days late:</Strong> {selectedDriftAlert.daysLate}</Text>
                  ) : null}
                </Inline>
                {selectedDriftAlert.detectedAt ? (
                  <Text size="small" color="color.text.subtle">
                    Detected {formatDate(selectedDriftAlert.detectedAt.slice(0, 10))}
                  </Text>
                ) : null}
              </Stack>
            </Box>
            <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
              <Stack space="space.100">
                <SectionHeading title="Related documentation" />
                {selectedAlertPages.length > 0 ? (
                  selectedAlertPages.map((page) =>
                    page.url ? (
                      <Link key={page.pageId} href={page.url} openNewTab>{page.title}</Link>
                    ) : (
                      <Text key={page.pageId}>{page.title}</Text>
                    )
                  )
                ) : (
                  <Text size="small" color="color.text.subtle">
                    {contextGraphError
                      ? 'Documentation could not be loaded with the current graph data.'
                      : 'No verified Confluence pages are linked to this decision.'}
                  </Text>
                )}
              </Stack>
            </Box>
          </Stack>
        </ModalBody>
        <ModalFooter>
          <Button
            appearance="primary"
            isDisabled={!selectedAlertDecision}
            onClick={() => {
              setSelectedDriftAlert(null);
              if (selectedAlertDecision) openDecisionDetails(selectedAlertDecision);
            }}
          >
            Open decision details
          </Button>
          <Button
            appearance="subtle"
            onClick={() => setSelectedDriftAlert(null)}
          >
            Close
          </Button>
        </ModalFooter>
      </Modal>
    ) : null}
    {selectedDecision ? (
      <Modal
        title={selectedDecision.title}
        width="large"
        shouldScrollInViewport
        onClose={closeDecisionDetails}
      >
        <ModalBody>
          <Stack space="space.200">
            <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
              <Inline space="space.200">
                <Text><Strong>Owner:</Strong> {selectedDecision.owner || 'Unassigned'}</Text>
                <Text><Strong>Jira issue:</Strong> {selectedDecision.issueKey}</Text>
                <Text><Strong>Needed by:</Strong> {formatDate(selectedDecision.expectedDueDate)}</Text>
              </Inline>
            </Box>

            <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
              <Stack space="space.150">
                <SectionHeading
                  title={`Linked Confluence pages (${decisionConfluencePages.length})`}
                  description="Only pages verified as accessible to you are shown."
                />
            {decisionConfluenceLoading ? (
              <Inline space="space.100" alignBlock="center">
                <Spinner size="small" />
                <Text>Verifying linked Confluence pages...</Text>
              </Inline>
            ) : null}
            {decisionConfluenceVerificationFailed ? (
              <SectionMessage appearance="warning">
                <Text>
                  Some linked pages could not be verified and are hidden.
                </Text>
              </SectionMessage>
            ) : null}
            {decisionConfluenceHasUnavailablePages ? (
              <Inline spread="space-between" alignBlock="center">
                <Text>
                  Some linked pages are unavailable and their details are hidden.
                </Text>
                <Button
                  appearance="subtle"
                  isDisabled={confluenceLinkMutationLoading}
                  onClick={unlinkUnavailableConfluencePages}
                >
                  Remove unavailable links
                </Button>
              </Inline>
            ) : null}
            {decisionConfluenceError ? (
              <SectionMessage appearance="error">
                <Text>{decisionConfluenceError}</Text>
              </SectionMessage>
            ) : null}
            {decisionConfluenceSuccess ? (
              <SectionMessage appearance="success">
                <Text>{decisionConfluenceSuccess}</Text>
              </SectionMessage>
            ) : null}
            {!decisionConfluenceLoading &&
            decisionConfluencePages.length === 0 ? (
              <Text>No accessible Confluence pages are linked.</Text>
            ) : null}
            {decisionConfluencePages.map((page) => (
              <Inline
                key={page.pageId}
                spread="space-between"
                alignBlock="center"
              >
                <Stack space="space.050">
                  {page.url ? (
                    <Link href={page.url} openNewTab>{page.title}</Link>
                  ) : (
                    <Strong>{page.title}</Strong>
                  )}
                  <Text size="small">
                    {page.spaceName || page.spaceKey || 'Confluence'} | Linked{' '}
                    {page.linkedAt ? page.linkedAt.slice(0, 10) : ''}
                  </Text>
                </Stack>
                <Inline space="space.050">
                  <Button
                    appearance="subtle"
                    isDisabled={confluenceDocumentLoading}
                    onClick={() => openConfluenceDocument(page.pageId)}
                  >
                    Read
                  </Button>
                  <Button
                    appearance="subtle"
                    isDisabled={confluenceLinkMutationLoading}
                    onClick={() => unlinkDecisionConfluencePage(page.pageId)}
                  >
                    Unlink
                  </Button>
                </Inline>
              </Inline>
            ))}
              </Stack>
            </Box>

            <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
              <Stack space="space.150">
                <SectionHeading
                  title="Search and link pages"
                  description="Find Confluence pages you can access, then attach them to this decision."
                />
            <Inline space="space.100" alignBlock="end">
              <Box>
                <Label labelFor="decision-confluence-search">
                  Search pages you can access
                </Label>
                <Textfield
                  id="decision-confluence-search"
                  maxLength={200}
                  value={decisionPageSearchTerm}
                  isDisabled={decisionPageSearchLoading}
                  onChange={(event) =>
                    setDecisionPageSearchTerm(event.target.value)
                  }
                />
              </Box>
              <Button
                appearance="primary"
                isDisabled={decisionPageSearchLoading}
                onClick={() => searchDecisionConfluencePages(0, false)}
              >
                Search
              </Button>
            </Inline>
            {decisionPageSearchLoading ? (
              <Inline space="space.100" alignBlock="center">
                <Spinner size="small" />
                <Text>Searching Confluence...</Text>
              </Inline>
            ) : null}
            {decisionPageSearchError ? (
              <SectionMessage appearance="error">
                <Text>{decisionPageSearchError}</Text>
              </SectionMessage>
            ) : null}
            {decisionPageSearchHasSearched &&
            !decisionPageSearchLoading &&
            !decisionPageSearchError &&
            decisionPageSearchResults.length === 0 &&
            !decisionPageSearchHasMore ? (
              <Text>No matching Confluence pages were found.</Text>
            ) : null}
            {decisionPageSearchResults.map((page) => {
              const alreadyLinked = decisionConfluencePages.some(
                (linkedPage) => linkedPage.pageId === page.id
              );
              return (
                <Box
                  key={page.id}
                  padding="space.150"
                  backgroundColor="background.default"
                >
                  <Stack space="space.050">
                    <Inline spread="space-between" alignBlock="center">
                      {page.url ? (
                        <Link href={page.url} openNewTab>{page.title}</Link>
                      ) : (
                        <Strong>{page.title}</Strong>
                      )}
                      {alreadyLinked ? (
                        <Text size="small">Already linked</Text>
                      ) : (
                        <Checkbox
                          label={`Select ${page.title}`}
                          value={page.id}
                          isChecked={selectedConfluencePageIds.includes(page.id)}
                          onChange={(event) =>
                            setSelectedConfluencePageIds((current) =>
                              updateSelectedPageIds(current, event)
                            )
                          }
                        />
                      )}
                    </Inline>
                    {page.excerpt ? (
                      <Text size="small">{page.excerpt}</Text>
                    ) : null}
                  </Stack>
                </Box>
              );
            })}
            {decisionPageSearchHasMore &&
            decisionPageSearchNextStart !== null ? (
              <Button
                isDisabled={decisionPageSearchLoading}
                onClick={() =>
                  searchDecisionConfluencePages(
                    decisionPageSearchNextStart,
                    true
                  )
                }
              >
                Load more pages
              </Button>
            ) : null}
            <Button
              appearance="primary"
              isDisabled={
                confluenceLinkMutationLoading ||
                selectedConfluencePageIds.length === 0
              }
              onClick={linkSelectedConfluencePages}
            >
              {confluenceLinkMutationLoading
                ? 'Saving links...'
                : `Link selected pages (${selectedConfluencePageIds.length})`}
            </Button>
              </Stack>
            </Box>
          </Stack>
        </ModalBody>
        <ModalFooter>
          <Button appearance="subtle" onClick={closeDecisionDetails}>
            Close details
          </Button>
        </ModalFooter>
      </Modal>
    ) : null}
  </ModalTransition>
</Stack>
); };
ForgeReconciler.render( <React.StrictMode> <App /> </React.StrictMode> );

