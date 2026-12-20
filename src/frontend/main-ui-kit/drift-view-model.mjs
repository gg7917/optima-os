const SEVERITY_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };

export const summarizeDriftAlerts = (alerts) => {
  const summary = {
    total: alerts.length,
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    categories: [],
  };
  const categories = new Set();

  alerts.forEach((alert) => {
    const severity = String(alert.severity || '').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(summary, severity)) {
      summary[severity] += 1;
    }
    if (alert.driftType) categories.add(alert.driftType);
  });

  summary.categories = Array.from(categories).sort((a, b) => a.localeCompare(b));
  return summary;
};

export const filterDriftAlerts = (alerts, { severity = 'All', category = 'All' } = {}) =>
  alerts
    .filter(
      (alert) =>
        (severity === 'All' || alert.severity === severity) &&
        (category === 'All' || alert.driftType === category)
    )
    .sort(
      (a, b) =>
        (SEVERITY_RANK[a.severity] ?? 4) - (SEVERITY_RANK[b.severity] ?? 4) ||
        (b.daysLate || 0) - (a.daysLate || 0)
    );
