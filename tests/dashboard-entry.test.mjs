
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL(
    '../src/frontend/main-ui-kit/jira-global-page.jsx',
    import.meta.url
  ),
  'utf8'
);

test('dashboard and registry open the same validated decision form', () => {
  assert.match(
    source,
    /<Button appearance="primary" iconBefore="add" onClick=\{openDecisionForm\}>[\s\S]*?Log decision/
  );

  assert.match(source, /title="Log decision"/);

  const decisionFormTriggers =
    source.match(/onClick=\{openDecisionForm\}/g) || [];

  assert.equal(
    decisionFormTriggers.length,
    3,
    'All three decision entry points must use the shared form'
  );

  assert.equal(
    (source.match(/invoke\('saveDecision'/g) || []).length,
    1,
    'Decision creation must use a single save handler'
  );

  assert.match(
    source,
    /setDecisionFormOpen\(false\);[\s\S]*?await load\(\);/
  );

  assert.match(source, /decisionSaving/);
});

test('approval outcomes retain their actual resolution timestamp', async () => {
  const backend = await readFile(
    new URL('../src/backend.js', import.meta.url),
    'utf8'
  );

  assert.match(
    backend,
    /status: 'approved',\s*resolvedAt: new Date\(\)\.toISOString\(\)/
  );

  assert.match(
    backend,
    /status: 'rejected',\s*resolvedAt: new Date\(\)\.toISOString\(\)/
  );
});
