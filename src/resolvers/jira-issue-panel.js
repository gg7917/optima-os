import api, { route } from '@forge/api';
import Resolver from '@forge/resolver';
import { loadAll } from '../util';
import { createJiraPermissionChecker } from '../jira-permissions';

const resolver = new Resolver();
const hasJiraPermission = createJiraPermissionChecker(({ issueKey, permission }) =>
  api
    .asUser()
    .requestJira(
      route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=${permission}`
    )
);

resolver.define('getIssueDecisions', async ({ context }) => {
  const rawKey =
    context && context.extension && context.extension.issue && context.extension.issue.key;
  const key = typeof rawKey === 'string' ? rawKey.toUpperCase() : '';
  if (!(await hasJiraPermission(key, 'BROWSE_PROJECTS'))) {
    return { key, decisions: [] };
  }

  const alerts = await loadAll('alert:');
  const decisions = (await loadAll('decision:'))
    .filter((d) => d.issueKey === key)
    .map((decision) => {
      const safeDecision = { ...decision };
      delete safeDecision.confluencePages;
      return {
        ...safeDecision,
        alert: alerts.find((a) => a.id === decision.id) || null,
      };
    });

  return { key, decisions };
});

export const handler = resolver.getDefinitions();