import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const manifest = await readFile(new URL('../manifest.yml', import.meta.url), 'utf8');
const backend = await readFile(new URL('../src/backend.js', import.meta.url), 'utf8');

test('revalidates linked pages through the existing user-authorized CQL search endpoint', () => {
  assert.match(
    backend,
    /createConfluencePageLookup\([\s\S]*?requestConfluence\([\s\S]*?\/wiki\/rest\/api\/content\/search\?cql=\$\{cql\}/
  );
  assert.match(manifest, /^\s+- search:confluence\s*$/m);
  assert.match(backend, /api\s*\.asUser\(\)\s*\.requestConfluence/);
});
