import React from 'react';
import { Box, Heading, Inline, Stack, Text, xcss } from '@forge/react';

export const PRODUCT_STYLES = {
  pageHeader: xcss({
    backgroundColor: 'color.background.default',
    borderTopColor: 'color.border',
    borderTopWidth: '1px',
    borderTopStyle: 'solid',
  }),
  panel: xcss({
    backgroundColor: 'color.background.default',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '6px',
  }),
  metric: xcss({
    backgroundColor: 'color.background.default',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '6px',
    minWidth: '160px',
    minHeight: '104px',
  }),
  alertCard: xcss({
    backgroundColor: 'color.background.default',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '6px',
  }),
  filterBar: xcss({
    backgroundColor: 'color.background.default',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '6px',
  }),
};

const METRIC_TONES = {
  default: PRODUCT_STYLES.metric,
  blue: xcss({
    backgroundColor: 'color.background.accent.blue.subtlest',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '6px',
    minWidth: '160px',
    minHeight: '104px',
  }),
  green: xcss({
    backgroundColor: 'color.background.accent.green.subtlest',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '6px',
    minWidth: '160px',
    minHeight: '104px',
  }),
  purple: xcss({
    backgroundColor: 'color.background.accent.purple.subtlest',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '6px',
    minWidth: '160px',
    minHeight: '104px',
  }),
  red: xcss({
    backgroundColor: 'color.background.accent.red.subtlest',
    borderColor: 'color.border',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '6px',
    minWidth: '160px',
    minHeight: '104px',
  }),
};

export const PageHeader = ({
  eyebrow,
  title,
  description,
  actions,
  compact = false,
}) => (
  <Box padding={compact ? 'space.100' : 'space.200'} xcss={PRODUCT_STYLES.pageHeader}>
    <Inline spread="space-between" alignBlock="center">
      <Stack space={compact ? 'space.050' : 'space.100'}>
        {eyebrow ? (
          <Text size="small" color="color.text.subtle">{eyebrow}</Text>
        ) : null}
        <Heading size={compact ? 'small' : 'medium'}>{title}</Heading>
        <Text color="color.text.subtle">{description}</Text>
      </Stack>
      {actions ? <Inline space="space.100">{actions}</Inline> : null}
    </Inline>
  </Box>
);

export const MetricCard = ({ label, value, detail, tone = 'default' }) => (
  <Box padding="space.200" xcss={METRIC_TONES[tone] || METRIC_TONES.default}>
    <Stack space="space.050">
      <Text size="small" color="color.text.subtle">{label}</Text>
      <Heading size="medium">{value}</Heading>
      <Text size="small" color="color.text.subtle">{detail}</Text>
    </Stack>
  </Box>
);

export const SectionHeading = ({ title, description, actions }) => (
  <Inline spread="space-between" alignBlock="center">
    <Stack space="space.050">
      <Heading size="small">{title}</Heading>
      {description ? (
        <Text size="small" color="color.text.subtle">{description}</Text>
      ) : null}
    </Stack>
    {actions ? <Inline space="space.100">{actions}</Inline> : null}
  </Inline>
);
