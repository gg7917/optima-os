export const compareDocumentDates = (document, linkedDecisions) => {
  const dates = Array.isArray(document && document.insights && document.insights.dates)
    ? document.insights.dates
    : [];
  return (Array.isArray(linkedDecisions) ? linkedDecisions : [])
    .map(({ decision }) => {
      if (!decision || typeof decision.id !== 'string') return null;
      const targetDate =
        typeof decision.expectedDueDate === 'string'
          ? decision.expectedDueDate
          : '';
      const targetAppears = Boolean(targetDate && dates.includes(targetDate));
      return {
        decisionId: decision.id,
        title: typeof decision.title === 'string' ? decision.title : 'Decision',
        targetDate,
        extractedDates: dates,
        status: targetAppears ? 'date_present' : dates.length ? 'review' : 'no_date_evidence',
      };
    })
    .filter(Boolean);
};
