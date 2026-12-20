
import React, { useMemo, useState } from 'react';

import {
  Box,
  Stack,
  Inline,
  Text,
  Heading,
  Button,
  Textfield,
  Lozenge,
  Link,
  Strong,
  xcss,
} from '@forge/react';

import {
  buildContextGraphModel,
  filterContextGraphGroups,
  getContextGraphConnections,
  getContextGraphStats,
} from './context-graph-model';

const TYPES = {
  decision: {
    label: 'Decision',
    appearance: 'inprogress',
    background: 'color.background.accent.blue.subtlest',
  },
  jira: {
    label: 'Jira issue',
    appearance: 'moved',
    background: 'color.background.accent.yellow.subtlest',
  },
  confluence: {
    label: 'Confluence',
    appearance: 'new',
    background: 'color.background.accent.purple.subtlest',
  },
  owner: {
    label: 'Owner',
    appearance: 'success',
    background: 'color.background.accent.green.subtlest',
  },
  alert: {
    label: 'Drift alert',
    appearance: 'removed',
    background: 'color.background.accent.red.subtlest',
  },
};

const DEFAULT_TYPES = {
  decision: true,
  jira: true,
  confluence: true,
  owner: true,
  alert: true,
};

const styles = {
  panel: xcss({
    backgroundColor: 'color.background.default',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '12px',
    padding: '16px',
  }),

  canvas: xcss({
    backgroundColor: 'color.background.neutral',
    borderRadius: '12px',
    padding: '16px',
  }),

  metric: xcss({
    backgroundColor: 'color.background.default',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '8px',
    padding: '12px',
    minWidth: '110px',
  }),

  cluster: xcss({
    backgroundColor: 'color.background.default',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '12px',
    padding: '16px',
  }),

  inspector: xcss({
    backgroundColor: 'color.background.default',
    borderColor: 'color.border.brand',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '8px',
    padding: '12px',
  }),

  relationship: xcss({
    backgroundColor: 'color.background.neutral',
    borderRadius: '8px',
    padding: '8px',
  }),
};

const nodeStyles = Object.fromEntries(
  Object.entries(TYPES).map(([type, config]) => [
    type,
    xcss({
      backgroundColor: config.background,
      borderColor: 'color.border',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderRadius: '16px',
      padding: '12px',
    }),
  ])
);

const selectedNodeStyles = Object.fromEntries(
  Object.entries(TYPES).map(([type, config]) => [
    type,
    xcss({
      backgroundColor: config.background,
      borderColor: 'color.border.brand',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderRadius: '16px',
      padding: '12px',
    }),
  ])
);

const DETAIL_LABELS = {
  owner: 'Owner',
  issueKey: 'Jira issue',
  expectedDueDate: 'Target date',
  createdAt: 'Created',
  riskStatus: 'Risk status',
  summary: 'Summary',
  spaceName: 'Space',
  spaceKey: 'Space key',
  severity: 'Severity',
  message: 'Description',
  detectedAt: 'Detected',
  role: 'Role',
};

const ContextGraphView = ({ decisions }) => {
  const [query, setQuery] = useState('');
  const [risk, setRisk] = useState('all');
  const [relationship, setRelationship] = useState('all');
  const [nodeTypes, setNodeTypes] = useState(DEFAULT_TYPES);
  const [selectedNodeId, setSelectedNodeId] = useState('');
  const [selectedEdgeId, setSelectedEdgeId] = useState('');
  const [focused, setFocused] = useState(false);
  const [compact, setCompact] = useState(false);

  const graph = useMemo(
    () => buildContextGraphModel(decisions),
    [decisions]
  );

  const stats = useMemo(
    () => getContextGraphStats(graph),
    [graph]
  );

  const nodesById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node])),
    [graph]
  );

  const edgesById = useMemo(
    () => new Map(graph.edges.map((edge) => [edge.id, edge])),
    [graph]
  );

  const visibleGroups = useMemo(
    () =>
      filterContextGraphGroups(graph, {
        query,
        risk,
        relationship,
        nodeTypes,
      }),
    [graph, query, risk, relationship, nodeTypes]
  );

  const visibleEdgeIds = new Set(
    visibleGroups.flatMap((group) => group.edgeIds)
  );

  const visibleNodeIds = new Set();

  visibleGroups.forEach((group) => {
    visibleNodeIds.add(group.decisionNodeId);

    group.edgeIds.forEach((id) => {
      const edge = edgesById.get(id);
      if (edge) visibleNodeIds.add(edge.target);
    });
  });

  const selectedNode = visibleNodeIds.has(selectedNodeId)
    ? nodesById.get(selectedNodeId)
    : null;

  const selectedEdge = visibleEdgeIds.has(selectedEdgeId)
    ? edgesById.get(selectedEdgeId)
    : null;

  const connectedEdges = selectedNode
    ? getContextGraphConnections(graph, selectedNode.id)
    : [];

  const connectedIds = new Set(
    connectedEdges.flatMap((edge) => [
      edge.source,
      edge.target,
    ])
  );

  const displayedGroups =
    focused && selectedNode
      ? visibleGroups.filter(
          (group) =>
            group.decisionNodeId === selectedNode.id ||
            group.edgeIds.some((id) => {
              const edge = edgesById.get(id);
              return edge && edge.target === selectedNode.id;
            })
        )
      : visibleGroups;

  const selectNode = (id) => {
    setSelectedEdgeId('');
    setSelectedNodeId(
      selectedNodeId === id ? '' : id
    );
  };

  const selectEdge = (id) => {
    setSelectedEdgeId(id);
    setSelectedNodeId('');
    setFocused(false);
  };

  const reset = () => {
    setQuery('');
    setRisk('all');
    setRelationship('all');
    setNodeTypes({ ...DEFAULT_TYPES });
    setSelectedNodeId('');
    setSelectedEdgeId('');
    setFocused(false);
    setCompact(false);
  };

  const renderInspector = (node) => {
    const connections = getContextGraphConnections(
      graph,
      node.id
    ).filter((edge) => visibleEdgeIds.has(edge.id));

    return (
      <Box xcss={styles.inspector}>
        <Stack space="space.150">
          <Inline
            spread="space-between"
            alignBlock="center"
          >
            <Heading size="small">Entity details</Heading>

            <Button
              appearance="subtle"
              onClick={() => {
                setSelectedNodeId('');
                setFocused(false);
              }}
            >
              Close
            </Button>
          </Inline>

          <Strong>{node.label}</Strong>

          {Object.entries(node.details || {})
            .filter(([key, value]) =>
              key !== 'url' && Boolean(value)
            )
            .map(([key, value]) => (
              <Stack key={key} space="space.050">
                <Text
                  size="small"
                  color="color.text.subtle"
                >
                  {DETAIL_LABELS[key] || key}
                </Text>

                <Text>{String(value)}</Text>
              </Stack>
            ))}

          {node.type === 'confluence' &&
          node.details.url ? (
            <Link
              href={node.details.url}
              openNewTab
            >
              Open Confluence page
            </Link>
          ) : null}

          <Heading size="small">
            Relationships ({connections.length})
          </Heading>

          {connections.map((edge) => {
            const otherId =
              edge.source === node.id
                ? edge.target
                : edge.source;

            const other = nodesById.get(otherId);

            return (
              <Box
                key={edge.id}
                xcss={styles.relationship}
              >
                <Stack space="space.050">
                  <Text size="small">
                    {edge.relationship}
                  </Text>

                  <Strong>
                    {other?.label || 'Related entity'}
                  </Strong>

                  <Button
                    appearance="subtle"
                    onClick={() => selectEdge(edge.id)}
                  >
                    View evidence
                  </Button>
                </Stack>
              </Box>
            );
          })}

          <Button
            appearance="default"
            onClick={() => setFocused(!focused)}
          >
            {focused
              ? 'Show all decisions'
              : 'Focus on connected decisions'}
          </Button>
        </Stack>
      </Box>
    );
  };

  const renderNode = (node) => {
    if (!node || !TYPES[node.type]) return null;

    const config = TYPES[node.type];

    const isSelected = selectedNodeId === node.id;
    const isConnected =
      selectedNode && connectedIds.has(node.id);

    const connections = getContextGraphConnections(
      graph,
      node.id
    );

    const shared =
      node.type !== 'decision' &&
      connections.length > 1;

    return (
      <Stack space="space.100">
        <Box
          xcss={
            isSelected || isConnected
              ? selectedNodeStyles[node.type]
              : nodeStyles[node.type]
          }
        >
          <Stack space="space.100">
            <Inline
              space="space.100"
              alignBlock="center"
            >
              <Lozenge appearance={config.appearance}>
                {config.label}
              </Lozenge>

              {shared ? (
                <Lozenge appearance="default">
                  Shared
                </Lozenge>
              ) : null}
            </Inline>

            <Button
              appearance="subtle"
              isSelected={isSelected}
              shouldFitContainer
              onClick={() => selectNode(node.id)}
            >
              {node.label}
            </Button>

            {node.type === 'decision' ? (
              <Lozenge
                appearance={
                  node.details.riskStatus === 'In sync'
                    ? 'success'
                    : 'removed'
                }
              >
                {node.details.riskStatus}
              </Lozenge>
            ) : null}

            {!compact ? (
              <Text
                size="small"
                color="color.text.subtle"
              >
                {connections.length} relationship(s)
              </Text>
            ) : null}

            {isSelected &&
            node.type === 'confluence' &&
            node.details.url ? (
              <Link
                href={node.details.url}
                openNewTab
              >
                Open document
              </Link>
            ) : null}
          </Stack>
        </Box>

        {isSelected ? renderInspector(node) : null}
      </Stack>
    );
  };

  return (
    <Stack space="space.200">

      {/* Overview metrics */}
      <Inline space="space.100" shouldWrap>
        {[
          ['Decisions', stats.decision],
          ['Jira issues', stats.jira],
          ['Documents', stats.confluence],
          ['Owners', stats.owner],
          ['Drift alerts', stats.alert],
          ['Relationships', stats.relationships],
        ].map(([label, count]) => (
          <Box key={label} xcss={styles.metric}>
            <Stack space="space.050">
              <Text
                size="small"
                color="color.text.subtle"
              >
                {label}
              </Text>

              <Heading size="large">{count}</Heading>
            </Stack>
          </Box>
        ))}
      </Inline>

      {/* Graph toolbar */}
      <Box xcss={styles.panel}>
        <Stack space="space.150">
          <Inline
            spread="space-between"
            alignBlock="center"
            shouldWrap
          >
            <Heading size="medium">
              Relationship explorer
            </Heading>

            <Inline space="space.100">
              <Button
                onClick={() => setCompact(!compact)}
              >
                {compact ? 'Detailed view' : 'Compact view'}
              </Button>

              <Button onClick={reset}>
                Reset view
              </Button>
            </Inline>
          </Inline>

          <Textfield
            placeholder="Search decisions, issues, documents or owners..."
            value={query}
            onChange={(event) =>
              setQuery(event.target.value)
            }
          />

          <Text
            size="small"
            color="color.text.subtle"
          >
            ENTITY TYPES
          </Text>

          <Inline space="space.100" shouldWrap>
            {Object.entries(TYPES)
              .filter(([type]) => type !== 'decision')
              .map(([type, config]) => (
                <Button
                  key={type}
                  appearance="default"
                  isSelected={nodeTypes[type]}
                  onClick={() =>
                    setNodeTypes((previous) => ({
                      ...previous,
                      [type]: !previous[type],
                    }))
                  }
                >
                  {config.label}
                </Button>
              ))}
          </Inline>

          <Text
            size="small"
            color="color.text.subtle"
          >
            RISK STATUS
          </Text>

          <Inline space="space.100" shouldWrap>
            {[
              ['all', 'All decisions'],
              ['drift', 'At risk'],
              ['high', 'High risk'],
              ['in-sync', 'In sync'],
            ].map(([value, label]) => (
              <Button
                key={value}
                isSelected={risk === value}
                onClick={() => setRisk(value)}
              >
                {label}
              </Button>
            ))}
          </Inline>

          <Text
            size="small"
            color="color.text.subtle"
          >
            RELATIONSHIPS
          </Text>

          <Inline space="space.100" shouldWrap>
            {[
              ['all', 'All'],
              ['depends on', 'Dependencies'],
              ['supported by', 'Documents'],
              ['owned by', 'Ownership'],
              ['affected by', 'Drift'],
            ].map(([value, label]) => (
              <Button
                key={value}
                isSelected={relationship === value}
                onClick={() => setRelationship(value)}
              >
                {label}
              </Button>
            ))}
          </Inline>
        </Stack>
      </Box>

      {/* Relationship evidence */}
      {selectedEdge ? (
        <Box xcss={styles.inspector}>
          <Stack space="space.150">
            <Inline
              spread="space-between"
              alignBlock="center"
            >
              <Heading size="small">
                Relationship evidence
              </Heading>

              <Button
                appearance="subtle"
                onClick={() => setSelectedEdgeId('')}
              >
                Close
              </Button>
            </Inline>

            <Strong>
              {nodesById.get(selectedEdge.source)?.label}
            </Strong>

            <Lozenge appearance="inprogress">
              {selectedEdge.relationship}
            </Lozenge>

            <Strong>
              {nodesById.get(selectedEdge.target)?.label}
            </Strong>

            <Text>{selectedEdge.evidence}</Text>

            <Lozenge appearance="success">
              Recorded evidence
            </Lozenge>
          </Stack>
        </Box>
      ) : null}

      {/* Main relationship canvas */}
      <Box xcss={styles.canvas}>
        <Stack space="space.200">
          <Inline
            spread="space-between"
            alignBlock="center"
            shouldWrap
          >
            <Heading size="medium">
              Decision network
            </Heading>

            <Text size="small">
              {displayedGroups.length} decision(s)
            </Text>
          </Inline>

          {displayedGroups.length === 0 ? (
            <Box xcss={styles.panel}>
              <Stack space="space.100">
                <Heading size="small">
                  No matching decisions
                </Heading>

                <Text>
                  Try changing your search or filters.
                </Text>

                <Button onClick={reset}>
                  Clear filters
                </Button>
              </Stack>
            </Box>
          ) : null}

          {displayedGroups.map((group) => {
            const decision = nodesById.get(
              group.decisionNodeId
            );

            const edges = group.edgeIds
              .map((id) => edgesById.get(id))
              .filter(Boolean);

            return (
              <Box
                key={group.decisionNodeId}
                xcss={styles.cluster}
              >
                <Stack space="space.200">
                  {renderNode(decision)}

                  {edges.length > 0 ? (
                    <Inline
                      alignInline="center"
                      space="space.100"
                    >
                      <Text color="color.text.subtle">
                        │
                      </Text>
                    </Inline>
                  ) : null}

                  <Inline
                    space="space.150"
                    alignInline="center"
                    alignBlock="start"
                    shouldWrap
                  >
                    {edges.map((edge) => (
                      <Stack
                        key={edge.id}
                        space="space.100"
                      >
                        <Button
                          appearance="subtle"
                          isSelected={
                            selectedEdgeId === edge.id
                          }
                          onClick={() =>
                            selectEdge(edge.id)
                          }
                        >
                          {edge.relationship} ↓
                        </Button>

                        {renderNode(
                          nodesById.get(edge.target)
                        )}
                      </Stack>
                    ))}
                  </Inline>

                  {edges.length === 0 ? (
                    <Text
                      size="small"
                      color="color.text.subtle"
                    >
                      No visible relationships.
                    </Text>
                  ) : null}
                </Stack>
              </Box>
            );
          })}
        </Stack>
      </Box>

      {/* Entity legend */}
      <Box xcss={styles.panel}>
        <Inline space="space.150" shouldWrap>
          {Object.entries(TYPES).map(
            ([type, config]) => (
              <Lozenge
                key={type}
                appearance={config.appearance}
              >
                {config.label}
              </Lozenge>
            )
          )}
        </Inline>
      </Box>

    </Stack>
  );
};

export default ContextGraphView;
