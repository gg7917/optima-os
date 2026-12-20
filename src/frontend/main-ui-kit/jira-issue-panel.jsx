import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Lozenge,
  SectionMessage,
  SectionMessageAction,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { PageHeader, PRODUCT_STYLES, SectionHeading } from './ui-design-system';

const App = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDecisions = useCallback(() => {
    setLoading(true);
    setError('');
    invoke('getIssueDecisions')
      .then((result) => {
        if (!result || !Array.isArray(result.decisions)) {
          throw new Error('Invalid decision response.');
        }
        setData(result);
      })
      .catch(() => {
        setData(null);
        setError('Could not load decisions for this Jira issue. Try again.');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadDecisions();
  }, [loadDecisions]);

  if (loading) {
    return (
      <Stack space="space.200">
        <PageHeader
          eyebrow="OPTIMA OS"
          title="Decision dependencies"
          description="Business decisions connected to this Jira issue."
        />
        <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
          <Stack space="space.100">
            <Spinner />
            <Text>Loading decisions for this issue...</Text>
          </Stack>
        </Box>
      </Stack>
    );
  }
  if (error) {
    return (
      <Stack space="space.200">
        <PageHeader
          eyebrow="OPTIMA OS"
          title="Decision dependencies"
          description="Business decisions connected to this Jira issue."
        />
        <SectionMessage appearance="error">
          <Text>{error}</Text>
          <SectionMessageAction onClick={loadDecisions}>Retry</SectionMessageAction>
        </SectionMessage>
      </Stack>
    );
  }
  if (data.decisions.length === 0) {
    return (
      <Stack space="space.200">
        <PageHeader
          eyebrow="OPTIMA OS"
          title="Decision dependencies"
          description="Business decisions connected to this Jira issue."
        />
        <SectionMessage>
          <Text>No decisions currently depend on this issue.</Text>
        </SectionMessage>
      </Stack>
    );
  }

  return (
    <Stack space="space.200">
      <PageHeader
        eyebrow="OPTIMA OS · ISSUE CONTEXT"
        title={`${data.decisions.length} decision${data.decisions.length === 1 ? '' : 's'} depend on this issue`}
        description="Review the commitments affected by this work and their current drift signals."
      />
      <Box padding="space.200" xcss={PRODUCT_STYLES.panel}>
        <Stack space="space.150">
          <SectionHeading title="Affected decisions" />
      {data.decisions.map((d) => (
        <Box key={d.id} padding="space.200" xcss={PRODUCT_STYLES.alertCard}>
          <Stack space="space.100">
            <Lozenge appearance={d.alert ? 'removed' : 'success'}>
              {d.alert ? d.alert.severity : 'In sync'}
            </Lozenge>
            <Strong>{d.title}</Strong>
            <Text size="small">Owner: {d.owner || 'Unassigned'} · Needed by: {d.expectedDueDate}</Text>
            {d.alert && d.alert.message ? (
              <SectionMessage appearance="warning"><Text>{d.alert.message}</Text></SectionMessage>
            ) : null}
          </Stack>
        </Box>
      ))}
        </Stack>
      </Box>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);