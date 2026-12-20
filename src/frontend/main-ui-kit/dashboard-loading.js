export const loadDashboardData = async (invoke) => {
  const decisionData = await invoke('getDecisions');
  const alertData = await invoke('getAlerts');
  const draftData = await invoke('getDrafts');
  const historyData = await invoke('getApprovalHistory');
  let graphData = null;
  let graphError = '';
  try {
    graphData = await invoke('getContextGraph');
  } catch (error) {
    graphError =
      error && typeof error.message === 'string'
        ? error.message
        : 'Could not load Context Graph.';
  }
  const integrationData = await invoke('getIntegrationStatus');

  return {
    decisionData,
    alertData,
    draftData,
    historyData,
    graphData,
    graphError,
    integrationData,
  };
};

export const getGraphSyncAppearance = (result) => {
  if (!result || !result.connected) return 'warning';
  return result.success === false ? 'error' : 'success';
};
