import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { loadAll, addDays, getSiteUrl, issueLink } from './util';
import {
  createJiraPermissionChecker,
  filterRecordsByIssuePermission,
} from './jira-permissions';
import { archiveResolvedDraft } from './approval-history';
import { createDecisionLock } from './decision-lock'
const KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/;
const RANK = { Critical: 0, High: 1, Medium: 2 };
const withDecisionLock = createDecisionLock({
  setLock: (key, value, options) =>
    kvs.set(key, value, options),
  getLock: (key) => kvs.get(key),
  deleteLock: (key) => kvs.delete(key),
});
const hasJiraPermission = createJiraPermissionChecker(({ issueKey, permission }) =>
  api
    .asUser()
    .requestJira(
      route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=${permission}`
    )
);

const readIssue = async (rawKey, requiredPermission = 'BROWSE_PROJECTS') => {
  const key = String(rawKey || '').trim().toUpperCase();
  if (!KEY_PATTERN.test(key)) {
    return { error: `"${rawKey}" is not a valid Jira issue key like ATL-2.` };
  }
  if (!(await hasJiraPermission(key, requiredPermission))) {
    return {
      error: `You do not have permission to access Jira issue ${key}.`,
    };
  }
  const res = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/issue/${key}?fields=summary,duedate,status,assignee,issuelinks`
    );
  if (!res.ok) {
    console.warn('[Optima] Draft action could not read the linked Jira issue.');
    return { error: `Jira issue ${key} was not found.` };
  }
  return { key, issue: await res.json() };
};

export const getDriftAlerts = async (payload) => {
  const wanted =
    payload && payload.severity ? String(payload.severity).toLowerCase() : null;
  const base = await getSiteUrl();
  const alerts = await filterRecordsByIssuePermission(
    await loadAll('alert:'),
    'BROWSE_PROJECTS',
    hasJiraPermission
  );
  const orderedAlerts = alerts
    .filter((a) => !wanted || a.severity.toLowerCase() === wanted)
    .sort((a, b) => (RANK[a.severity] ?? 3) - (RANK[b.severity] ?? 3) || b.daysLate - a.daysLate)
    .map((a) => ({ ...a, issueUrl: issueLink(base, a.issueKey) }));

  if (orderedAlerts.length === 0) {
    return {
      message: 'No drift alerts are available for Jira issues you can access.',
      alerts: [],
    };
  }
  return {
    count: orderedAlerts.length,
    note: 'Use issueUrl exactly as given when linking to Jira issues.',
    alerts: orderedAlerts,
  };
};

export const getImpactMap = async (payload) => {
  const found = await readIssue(payload && payload.issueKey);
  if (found.error) return { error: found.error };
  const { key, issue } = found;
  const base = await getSiteUrl();

  const decisions = (await loadAll('decision:')).filter((d) => d.issueKey === key);
  const alerts = await loadAll('alert:');

  const affected = decisions.map((d) => {
    const alert = alerts.find((a) => a.id === d.id);
    return {
      decisionId: d.id,
      decision: d.title,
      owner: d.owner || 'unassigned',
      neededBy: d.expectedDueDate,
      drifting: Boolean(alert),
      driftType: alert ? alert.driftType : 'None',
      daysLate: alert ? alert.daysLate : 0,
      severity: alert ? alert.severity : 'None',
    };
  });

  const linkedIssues = (issue.fields.issuelinks || []).map((l) => {
    const other = l.outwardIssue || l.inwardIssue;
    return {
      issueKey: other && other.key,
      relation: l.type && l.type.name,
      summary: other && other.fields && other.fields.summary,
    };
  }).filter((linkedIssue) => linkedIssue.issueKey);
  const visibleLinkedIssues = await filterRecordsByIssuePermission(
    linkedIssues,
    'BROWSE_PROJECTS',
    hasJiraPermission
  );

  const people = new Set();
  affected.forEach((a) => a.owner !== 'unassigned' && people.add(a.owner));
  if (issue.fields.assignee) people.add(issue.fields.assignee.displayName);

  return {
    note: 'Use the url fields exactly as given when linking to Jira issues.',
    issue: {
      key,
      url: issueLink(base, key),
      summary: issue.fields.summary,
      status: issue.fields.status && issue.fields.status.name,
      dueDate: issue.fields.duedate || 'not set',
      assignee: issue.fields.assignee ? issue.fields.assignee.displayName : 'unassigned',
    },
    decisionsAffected: affected,
    linkedIssues: visibleLinkedIssues.map(({ issueKey, ...linkedIssue }) => ({
      ...linkedIssue,
      key: issueKey,
      url: issueLink(base, issueKey),
    })),
    peopleToNotify: Array.from(people),
  };
};

export const draftRevisedDecision = async (payload) => {
  console.info('[Optima] Revised-decision action invoked.');
  const found = await readIssue(payload && payload.issueKey, 'EDIT_ISSUE');
  if (found.error) return { error: found.error };
  const { key, issue } = found;
  const base = await getSiteUrl();

  const actual = issue.fields.duedate;
  if (!actual) {
    console.info('[Optima] Draft action skipped: linked Jira issue has no due date.');
    return { message: `${key} has no due date, so there is nothing to revise. Set a due date in Jira first.` };
  }

  const decisions = (await loadAll('decision:')).filter((d) => d.issueKey === key);
  const slipped = decisions.filter((d) => actual > d.expectedDueDate);

  if (slipped.length === 0) {
    console.info(
      `[Optima] Draft action found no slipped decisions among ${decisions.length} linked decision(s).`
    );
    return {
      message: `No decisions linked to ${key} have a slipped due date, so no revision is needed. Other alerts, such as overdue or at-risk, are fixed by doing or rescheduling the work.`,
    };
  }

 
const drafts = [];

for (const candidate of slipped) {
  const savedDraft = await withDecisionLock(
    candidate.id,
    async () => {
      const d = await kvs.get(`decision:${candidate.id}`);

      if (
        !d ||
        d.issueKey !== key ||
        actual <= d.expectedDueDate
      ) {
        return null;
      }

      const existing = await kvs.get(`draft:${d.id}`);

      // Preserve a revision already awaiting approval.
      if (existing?.status === 'pending') {
        return existing;
      }

      // Preserve previously resolved revisions.
      if (
        existing &&
        ['approved', 'rejected'].includes(existing.status)
      ) {
        await archiveResolvedDraft(existing);
      }

      const newLaunch = addDays(actual, 1);

      const draft = {
        id: d.id,
        revisionId: globalThis.crypto.randomUUID(),
        issueKey: key,
        issueSummary: issue.fields.summary,
        decisionTitle: d.originalTitle || d.title,
        owner: d.owner || 'unassigned',
        oldNeededBy: d.expectedDueDate,
        newNeededBy: actual,
        suggestedLaunchDate: newLaunch,

        reason:
          `${key} (${issue.fields.summary}) is now due ` +
          `${actual}, but this decision needed it by ` +
          `${d.expectedDueDate}.`,

        wording:
          `Revised: take effect on ${newLaunch}, ` +
          `one day after ${key} is complete on ${actual}.`,

        status: 'pending',
        createdAt: new Date().toISOString(),
      };

      await kvs.set(`draft:${d.id}`, draft);

      return draft;
    }
  );

  if (savedDraft) {
    drafts.push(savedDraft);
  }
}


  const storedPendingIds = new Set(
    (await loadAll('draft:'))
      .filter((draft) => draft.status === 'pending')
      .map((draft) => draft.id)
  );
  if (drafts.some((draft) => !storedPendingIds.has(draft.id))) {
    throw new Error('Could not verify the pending approval in Forge storage.');
  }
  console.info(
    `[Optima] Verified ${drafts.length} pending approval request(s) in Forge KVS.`
  );

  return {
    requiresHumanApproval: true,
    issueUrl: issueLink(base, key),
    note: 'Drafts are saved under Pending approvals on the Optima OS page. A person must approve them there. Nothing has been changed yet.',
    drafts,
  };
};