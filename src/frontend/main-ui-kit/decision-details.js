const fallbackErrorMessage =
  'Could not load linked Confluence pages. Please try again.';

const getErrorMessage = (error) =>
  error && typeof error.message === 'string' && error.message.trim()
    ? error.message
    : fallbackErrorMessage;

export const loadDecisionConfluencePages = async (
  decisionId,
  {
    invoke,
    setLoading,
    setError,
    setPages,
    setVerificationFailed,
    setHasUnavailablePages,
  }
) => {
  setLoading(true);
  setError('');
  setVerificationFailed(false);
  setHasUnavailablePages(false);

  try {
    const result = await invoke('getDecisionConfluencePages', { decisionId });
    if (result && result.error) {
      throw new Error(getErrorMessage(result.error));
    }
    if (!result || !Array.isArray(result.pages)) {
      throw new Error(fallbackErrorMessage);
    }

    setPages(result.pages);
    setVerificationFailed(Boolean(result.verificationFailed));
    setHasUnavailablePages(Boolean(result.hasUnavailablePages));
  } catch (error) {
    setPages([]);
    setError(getErrorMessage(error));
  } finally {
    setLoading(false);
  }
};

export const openDecisionDetails = async (decision, actions) => {
  const decisionId =
    decision && typeof decision.id === 'string' ? decision.id : '';
  if (!decisionId) {
    actions.setSelectedDecisionId(null);
    actions.setDecisionConfluenceError(
      'Could not open this decision because its ID is unavailable.'
    );
    return;
  }

  actions.setSelectedDecisionId(decisionId);
  actions.setDecisionConfluencePages([]);
  actions.setDecisionConfluenceVerificationFailed(false);
  actions.setDecisionConfluenceHasUnavailablePages(false);
  actions.setDecisionPageSearchTerm(decision.issueKey || '');
  actions.setDecisionPageSearchResults([]);
  actions.setDecisionPageSearchError('');
  actions.setDecisionPageSearchHasSearched(false);
  actions.setDecisionPageSearchHasMore(false);
  actions.setDecisionPageSearchNextStart(null);
  actions.setSelectedConfluencePageIds([]);

  await actions.loadDecisionConfluencePages(decisionId);
};
