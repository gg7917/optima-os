
const nonEmptyString = (value) =>
  typeof value === 'string' ? value.trim() : '';

export const buildContextGraphModel = (decisions) => {
  const nodesById = new Map();
  const edgesById = new Map();
  const groups = [];

  const addNode = (node) => {
    if (!nodesById.has(node.id)) {
      nodesById.set(node.id, node);
    }
  };

  for (const decision of Array.isArray(decisions) ? decisions : []) {
    if (!decision || typeof decision.id !== 'string' || !decision.id) {
      continue;
    }

    const decisionNodeId = `decision:${decision.id}`;
    const group = { decisionNodeId, edgeIds: [] };

    const alert =
      decision.alert && typeof decision.alert === 'object'
        ? decision.alert
        : null;

    addNode({
      id: decisionNodeId,
      type: 'decision',
      label: nonEmptyString(decision.title) || 'Decision',
      details: {
        owner: nonEmptyString(decision.owner) || 'Unassigned',
        issueKey: nonEmptyString(decision.issueKey),
        expectedDueDate: nonEmptyString(decision.expectedDueDate),
        createdAt: nonEmptyString(decision.createdAt),
        riskStatus: alert
          ? nonEmptyString(alert.severity) || 'At risk'
          : 'In sync',
      },
    });

    const connect = (node, relationship, evidence, evidenceType) => {
      addNode(node);

      const edgeId = `${decisionNodeId}->${node.id}`;

      edgesById.set(edgeId, {
        id: edgeId,
        source: decisionNodeId,
        target: node.id,
        relationship,
        evidence,
        evidenceType,
      });

      if (!group.edgeIds.includes(edgeId)) {
        group.edgeIds.push(edgeId);
      }
    };

    const owner = nonEmptyString(decision.owner);

    if (owner) {
      connect(
        {
          id: `owner:${owner}`,
          type: 'owner',
          label: owner,
          details: { role: 'Decision owner' },
        },
        'owned by',
        'Owner recorded on the decision.',
        'decision_record'
      );
    }

    const issueKey = nonEmptyString(decision.issueKey);

    if (issueKey) {
      connect(
        {
          id: `jira:${issueKey}`,
          type: 'jira',
          label: issueKey,
          details: {
            summary: nonEmptyString(decision.issueSummary),
          },
        },
        'depends on',
        `Jira issue ${issueKey} is linked on the decision record.`,
        'decision_record'
      );
    }

    for (const page of Array.isArray(decision.confluencePages)
      ? decision.confluencePages
      : []) {
      if (!page || typeof page.pageId !== 'string' || !page.pageId) {
        continue;
      }

      const title =
        nonEmptyString(page.title) || 'Confluence page';

      connect(
        {
          id: `confluence:${page.pageId}`,
          type: 'confluence',
          label: title,
          details: {
            url: nonEmptyString(page.url),
            spaceName: nonEmptyString(page.spaceName),
            spaceKey: nonEmptyString(page.spaceKey),
          },
        },
        'supported by',
        `Confluence page "${title}" is manually linked to the decision.`,
        'manual_link'
      );
    }

    if (alert) {
      const severity =
        nonEmptyString(alert.severity) || 'Drift';

      const driftType = nonEmptyString(alert.driftType);

      connect(
        {
          id: `alert:${decision.id}`,
          type: 'alert',
          label: driftType
            ? `${severity}: ${driftType}`
            : `${severity} alert`,
          details: {
            severity,
            message: nonEmptyString(alert.message),
            detectedAt: nonEmptyString(alert.detectedAt),
          },
        },
        'affected by',
        nonEmptyString(alert.message) ||
          'A drift alert is recorded for this decision.',
        'detected_alert'
      );
    }

    groups.push(group);
  }

  return {
    nodes: Array.from(nodesById.values()),
    edges: Array.from(edgesById.values()),
    groups,
  };
};

export const filterContextGraphGroups = (
  graph,
  {
    query = '',
    nodeTypes = {},
    risk = 'all',
    relationship = 'all',
  } = {}
) => {
  const nodesById = new Map(
    (graph.nodes || []).map((node) => [node.id, node])
  );

  const edgesById = new Map(
    (graph.edges || []).map((edge) => [edge.id, edge])
  );

  const normalizedQuery = nonEmptyString(query).toLowerCase();

  return (graph.groups || [])
    .map((group) => {
      const decision = nodesById.get(group.decisionNodeId);

      if (!decision || nodeTypes.decision === false) {
        return null;
      }

      const allEdges = group.edgeIds
        .map((id) => edgesById.get(id))
        .filter(Boolean);

      // Risk must be calculated before display filtering.
      const alerts = allEdges
        .map((edge) => nodesById.get(edge.target))
        .filter((node) => node && node.type === 'alert');

      const hasDrift = alerts.length > 0;

      const isHighRisk = alerts.some((node) =>
        ['critical', 'high'].includes(
          nonEmptyString(node.details.severity).toLowerCase()
        )
      );

      if (risk === 'drift' && !hasDrift) return null;
      if (risk === 'high' && !isHighRisk) return null;
      if (risk === 'in-sync' && hasDrift) return null;

      const visibleEdges = allEdges.filter((edge) => {
        const target = nodesById.get(edge.target);

        if (!target || nodeTypes[target.type] === false) {
          return false;
        }

        return (
          relationship === 'all' ||
          edge.relationship === relationship
        );
      });

      if (
        relationship !== 'all' &&
        visibleEdges.length === 0
      ) {
        return null;
      }

      const searchableNodes = [
        decision,
        ...visibleEdges
          .map((edge) => nodesById.get(edge.target))
          .filter(Boolean),
      ];

      const searchableText = searchableNodes
        .flatMap((node) => [
          node.label,
          ...Object.values(node.details || {}),
        ])
        .filter((value) => typeof value === 'string')
        .join(' ')
        .toLowerCase();

      if (
        normalizedQuery &&
        !searchableText.includes(normalizedQuery)
      ) {
        return null;
      }

      return {
        ...group,
        edgeIds: visibleEdges.map((edge) => edge.id),
      };
    })
    .filter(Boolean);
};

export const getContextGraphConnections = (graph, nodeId) => {
  return (graph.edges || []).filter(
    (edge) =>
      edge.source === nodeId ||
      edge.target === nodeId
  );
};

export const getContextGraphStats = (graph) => {
  const counts = {
    decision: 0,
    jira: 0,
    confluence: 0,
    owner: 0,
    alert: 0,
    relationships: (graph.edges || []).length,
  };

  for (const node of graph.nodes || []) {
    if (Object.prototype.hasOwnProperty.call(counts, node.type)) {
      counts[node.type] += 1;
    }
  }

  return counts;
};
