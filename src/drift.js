import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { loadAll, todayStr, daysBetween } from './util';
import { syncDecisions } from './graph-sync';

const severityFor = (days) => (days >= 7 ? 'Critical' : days >= 3 ? 'High' : 'Medium');

const evaluate = (d, issue, today) => {
  const needed = d.expectedDueDate;
  const actual = issue.fields.duedate || null;
  const status = issue.fields.status || {};
  const category = status.statusCategory && status.statusCategory.key;

  if (category === 'done') return null;

  if (actual && actual > needed) {
    const days = daysBetween(actual, needed);
    return {
      label: 'Due date slipped',
      severity: severityFor(days),
      daysLate: days,
      message: `${d.issueKey} is now due ${actual}, but this decision needs it by ${needed} (${days} days late).`,
    };
  }
  if (actual && actual < needed) {
    const daysEarlier = daysBetween(needed, actual);
    return {
      label: 'Due date differs',
      severity: 'Medium',
      daysLate: 0,
      message: `${d.issueKey} is now due ${actual}, ${daysEarlier} days earlier than this decision's deadline of ${needed}.`,
    };
  }
  if (today > needed) {
    const days = daysBetween(today, needed);
    return {
      label: 'Overdue',
      severity: days >= 3 ? 'Critical' : 'High',
      daysLate: days,
      message: `${d.issueKey} was needed by ${needed} and is still ${status.name || 'open'} (${days} days overdue).`,
    };
  }
  if (category === 'new' && daysBetween(needed, today) <= 3) {
    return {
      label: 'At risk',
      severity: 'Medium',
      daysLate: 0,
      message: `${d.issueKey} has not been started and this decision needs it by ${needed}.`,
    };
  }
  if (!actual) {
    return {
      label: 'No due date',
      severity: 'Medium',
      daysLate: 0,
      message: `${d.issueKey} has no due date, so this decision cannot be checked against the work.`,
    };
  }
  return null;
};

const fetchIssue = async (key) => {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${key}?fields=summary,duedate,status`);
  if (!res.ok) return null;
  return res.json();
};

const applyToDecision = async (d, issue, today) => {
  const alertKey = `alert:${d.id}`;
  const finding = evaluate(d, issue, today);

  if (!finding) {
    try {
      await kvs.delete(alertKey);
    } catch (e) {
      // no alert existed
    }
    return null;
  }

  const prev = await kvs.get(alertKey);
  const alert = {
    id: d.id,
    decisionTitle: d.title,
    owner: d.owner,
    issueKey: d.issueKey,
    issueSummary: issue.fields.summary,
    issueStatus: issue.fields.status && issue.fields.status.name,
    expectedDueDate: d.expectedDueDate,
    actualDueDate: issue.fields.duedate || null,
    daysLate: finding.daysLate,
    severity: finding.severity,
    driftType: finding.label,
    message: finding.message,
    detectedAt: prev && prev.detectedAt ? prev.detectedAt : new Date().toISOString(),
  };
  await kvs.set(alertKey, alert);
  return alert;
};

export const checkIssue = async (key) => {
  const issue = await fetchIssue(key);
  if (!issue) return 0;
  const decisions = (await loadAll('decision:')).filter((d) => d.issueKey === key);
  const today = todayStr();
  for (const d of decisions) {
    await applyToDecision(d, issue, today);
  }
  return decisions.length;
};

export const scanAll = async () => {
  const decisions = await loadAll('decision:');
  const keys = Array.from(new Set(decisions.map((d) => d.issueKey)));
  const today = todayStr();
  let alerts = 0;
  for (const key of keys) {
    const issue = await fetchIssue(key);
    if (!issue) continue;
    for (const d of decisions.filter((x) => x.issueKey === key)) {
      const a = await applyToDecision(d, issue, today);
      if (a) alerts += 1;
    }
  }
  return { checked: decisions.length, alerts };
};

export const syncAfterChange = async () => {
  try {
    await syncDecisions();
  } catch (e) {
    console.error('Automatic Teamwork Graph sync failed');
  }
};

export const onIssueUpdated = async (event) => {
  const key = event && event.issue && event.issue.key;
  if (!key) return;
  await checkIssue(key);
  await syncAfterChange();
};

export const scheduledScan = async () => {
  await scanAll();
  await syncAfterChange();
};