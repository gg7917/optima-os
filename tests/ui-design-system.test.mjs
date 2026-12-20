import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('shared surfaces use the default white host surface instead of neutral grey', async () => {
  const designSystem = await readFile(
    new URL('../src/frontend/main-ui-kit/ui-design-system.jsx', import.meta.url),
    'utf8'
  );
  const globalPage = await readFile(
    new URL('../src/frontend/main-ui-kit/jira-global-page.jsx', import.meta.url),
    'utf8'
  );

  assert.equal((designSystem.match(/backgroundColor: 'color\.background\.default'/g) || []).length, 5);
  assert.doesNotMatch(designSystem, /backgroundColor: 'color\.background\.neutral'/);
  assert.doesNotMatch(globalPage, /backgroundColor: 'color\.background\.neutral'/);
});

test('the Rovo dashboard is removed without removing Atlassian Rovo configuration', async () => {
  const globalPage = await readFile(
    new URL('../src/frontend/main-ui-kit/jira-global-page.jsx', import.meta.url),
    'utf8'
  );
  const manifest = await readFile(
    new URL('../manifest.yml', import.meta.url),
    'utf8'
  );

  assert.equal((globalPage.match(/<TabPanel>/g) || []).length, 6);
  assert.doesNotMatch(globalPage, /<Tab>Rovo<\/Tab>|Rovo Intelligence|Suggested Rovo prompt/);
  assert.match(manifest, /rovo:agent:/);
  assert.match(manifest, /rovo:mcp:/);
  assert.match(manifest, /key: draft-revised-decision/);
});

test('the shared page header uses a subtle top-only neutral border', async () => {
  const designSystem = await readFile(
    new URL('../src/frontend/main-ui-kit/ui-design-system.jsx', import.meta.url),
    'utf8'
  );
  const pageHeaderStyles = designSystem.match(/pageHeader: xcss\(\{([\s\S]*?)\}\)/);

  assert.ok(pageHeaderStyles);
  assert.match(pageHeaderStyles[1], /borderTopColor: 'color\.border'/);
  assert.match(pageHeaderStyles[1], /borderTopWidth: '1px'/);
  assert.match(pageHeaderStyles[1], /borderTopStyle: 'solid'/);
  assert.doesNotMatch(pageHeaderStyles[1], /borderColor:|borderWidth:|borderStyle:|boxShadow:/);
});
