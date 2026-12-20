import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL('../src/frontend/main-ui-kit/context-graph-model.js', import.meta.url),
  'utf8'
);
const frontend = await readFile(
  new URL('../src/frontend/main-ui-kit/jira-global-page.jsx', import.meta.url),
  'utf8'
);
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { buildContextGraphModel, filterContextGraphGroups } = await import(sourceUrl);

test('builds decision, owner, linked Jira, Confluence, and alert nodes from recorded data', () => {
  const graph = buildContextGraphModel([
    {
      id: 'DEC-1',
      title: 'Release decision',
      owner: 'Team A',
      issueKey: 'OPS-42',
      issueSummary: 'Complete release checks',
      expectedDueDate: '2026-12-20',
      confluencePages: [
        {
          pageId: '123',
          title: 'Release checklist',
          url: 'https://example.atlassian.net/wiki/pages/123',
        },
      ],
      alert: {
        severity: 'High',
        driftType: 'Due date slipped',
        message: 'Issue is overdue.',
      },
    },
  ]);

  assert.deepEqual(
    graph.nodes.map(({ id, type }) => [id, type]),
    [
      ['decision:DEC-1', 'decision'],
      ['owner:Team A', 'owner'],
      ['jira:OPS-42', 'jira'],
      ['confluence:123', 'confluence'],
      ['alert:DEC-1', 'alert'],
    ]
  );
  assert.deepEqual(
    graph.edges.map(({ source, target, relationship }) => [
      source,
      target,
      relationship,
    ]),
    [
      ['decision:DEC-1', 'owner:Team A', 'owned by'],
      ['decision:DEC-1', 'jira:OPS-42', 'depends on'],
      ['decision:DEC-1', 'confluence:123', 'supported by'],
      ['decision:DEC-1', 'alert:DEC-1', 'affected by'],
    ]
  );
});

test('deduplicates shared entities and does not invent absent relationships', () => {
  const graph = buildContextGraphModel([
    {
      id: 'DEC-1',
      title: 'Decision one',
      issueKey: 'OPS-42',
      confluencePages: [{ pageId: '123', title: 'Shared page' }],
    },
    {
      id: 'DEC-2',
      title: 'Decision two',
      issueKey: 'OPS-42',
      confluencePages: [{ pageId: '123', title: 'Shared page' }],
    },
  ]);

  assert.equal(graph.nodes.filter((node) => node.type === 'jira').length, 1);
  assert.equal(graph.nodes.filter((node) => node.type === 'confluence').length, 1);
  assert.equal(graph.edges.length, 4);

  const emptyGraph = buildContextGraphModel([
    { id: 'DEC-3', title: 'Unlinked decision' },
  ]);
  assert.equal(emptyGraph.nodes.length, 1);
  assert.deepEqual(emptyGraph.edges, []);
});

test('filters graph clusters by entity type, search text, and drift severity', () => {
  const graph = buildContextGraphModel([
    {
      id: 'DEC-1',
      title: 'Release rollout',
      issueKey: 'OPS-42',
      confluencePages: [{ pageId: '123', title: 'Runbook' }],
      alert: { severity: 'Critical', driftType: 'Due date slipped' },
    },
    {
      id: 'DEC-2',
      title: 'Quarterly review',
      issueKey: 'OPS-43',
    },
  ]);

  assert.deepEqual(
    filterContextGraphGroups(graph, { risk: 'high' }).map((group) => group.decisionNodeId),
    ['decision:DEC-1']
  );
  assert.deepEqual(
    filterContextGraphGroups(graph, { query: 'runbook' }).map((group) => group.decisionNodeId),
    ['decision:DEC-1']
  );
  const withoutConfluence = filterContextGraphGroups(graph, {
    nodeTypes: { confluence: false },
  }).find((group) => group.decisionNodeId === 'decision:DEC-1');
  assert.equal(
    withoutConfluence.edgeIds.some((edgeId) => edgeId.includes('confluence:')),
    false
  );
  const documentedOnly = filterContextGraphGroups(graph, {
    relationship: 'supported by',
  });
  assert.deepEqual(
    documentedOnly.map((group) => group.decisionNodeId),
    ['decision:DEC-1']
  );
});


const graphView = await readFile(
  new URL(
    '../src/frontend/main-ui-kit/context-graph-view.jsx',
    import.meta.url
  ),
  'utf8'
);

test('dashboard mounts the upgraded context graph component', () => {
  assert.match(
    frontend,
    /import UpgradedContextGraphView from '\.\/context-graph-view'/
  );

  assert.match(
    frontend,
    /<UpgradedContextGraphView decisions=\{contextGraph\}\s*\/>/
  );
});

test('upgraded graph includes filters, selection, evidence and entity inspection', () => {
  assert.match(graphView, /Relationship explorer/);
  assert.match(graphView, /Decision network/);
  assert.match(graphView, /ENTITY TYPES/);
  assert.match(graphView, /RISK STATUS/);
  assert.match(graphView, /RELATIONSHIPS/);
  assert.match(graphView, /Reset view/);
  assert.match(graphView, /Compact view/);
  assert.match(graphView, /Detailed view/);
  assert.match(graphView, /Entity details/);
  assert.match(graphView, /Relationship evidence/);
  assert.match(graphView, /Open Confluence page/);
  assert.match(graphView, /Focus on connected decisions/);
  assert.match(graphView, /getContextGraphConnections/);
  assert.match(graphView, /getContextGraphStats/);
  assert.match(graphView, /filterContextGraphGroups/);
  assert.match(graphView, /setSelectedNodeId/);
  assert.match(graphView, /setSelectedEdgeId/);
  assert.match(graphView, /setQuery/);
  assert.match(graphView, /setRisk/);
  assert.match(graphView, /setRelationship/);
  assert.match(graphView, /setNodeTypes/);
});

test('risk classification remains correct when alert nodes are hidden', () => {
  const graph = buildContextGraphModel([
    {
      id: 'DEC-1',
      title: 'Delayed release',
      issueKey: 'OPS-42',
      alert: {
        severity: 'High',
        message: 'Release is delayed',
      },
    },
    {
      id: 'DEC-2',
      title: 'Scheduled release',
      issueKey: 'OPS-43',
    },
  ]);

  const highRisk = filterContextGraphGroups(graph, {
    risk: 'high',
    nodeTypes: { alert: false },
  });

  assert.deepEqual(
    highRisk.map((group) => group.decisionNodeId),
    ['decision:DEC-1']
  );

  assert.equal(
    highRisk[0].edgeIds.some((id) => id.includes('alert:')),
    false
  );

  const inSync = filterContextGraphGroups(graph, {
    risk: 'in-sync',
    nodeTypes: { alert: false },
  });

  assert.deepEqual(
    inSync.map((group) => group.decisionNodeId),
    ['decision:DEC-2']
  );
});

test('relationship filtering does not alter decision risk classification', () => {
  const graph = buildContextGraphModel([
    {
      id: 'DEC-1',
      title: 'Delayed decision',
      issueKey: 'OPS-42',
      alert: { severity: 'Critical' },
    },
    {
      id: 'DEC-2',
      title: 'Healthy decision',
      issueKey: 'OPS-43',
    },
  ]);

  const result = filterContextGraphGroups(graph, {
    risk: 'high',
    relationship: 'depends on',
  });

  assert.deepEqual(
    result.map((group) => group.decisionNodeId),
    ['decision:DEC-1']
  );

  assert.equal(result[0].edgeIds.length, 1);
});

