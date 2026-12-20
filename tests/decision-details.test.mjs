import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL('../src/frontend/main-ui-kit/decision-details.js', import.meta.url),
  'utf8'
);
const sourceUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const {
  loadDecisionConfluencePages,
  openDecisionDetails,
} = await import(sourceUrl);

const makeState = () => {
  const values = {};
  const setters = {};
  for (const key of [
    'selectedDecisionId',
    'decisionConfluencePages',
    'decisionConfluenceLoading',
    'decisionConfluenceError',
    'decisionConfluenceVerificationFailed',
    'decisionConfluenceHasUnavailablePages',
    'decisionPageSearchTerm',
    'decisionPageSearchResults',
    'decisionPageSearchError',
    'decisionPageSearchHasSearched',
    'decisionPageSearchHasMore',
    'decisionPageSearchNextStart',
    'selectedConfluencePageIds',
  ]) {
    const setterName = `set${key[0].toUpperCase()}${key.slice(1)}`;
    setters[setterName] = (value) => {
      values[key] = value;
    };
  }
  return { values, setters };
};

const makeLoadActions = (state, invoke) => ({
  invoke,
  setLoading: state.setters.setDecisionConfluenceLoading,
  setError: state.setters.setDecisionConfluenceError,
  setPages: state.setters.setDecisionConfluencePages,
  setVerificationFailed: state.setters.setDecisionConfluenceVerificationFailed,
  setHasUnavailablePages: state.setters.setDecisionConfluenceHasUnavailablePages,
});

test('opening details selects the matching decision and loads pages by its ID', async () => {
  const state = makeState();
  const calls = [];
  let resolveInvoke;
  const invokeResult = new Promise((resolve) => {
    resolveInvoke = resolve;
  });
  const loadPages = (decisionId) =>
    loadDecisionConfluencePages(
      decisionId,
      makeLoadActions(state, async (resolverName, payload) => {
        calls.push({ resolverName, payload });
        return invokeResult;
      })
    );

  const opening = openDecisionDetails(
    { id: 'DEC-42', issueKey: 'AT-1' },
    {
      ...state.setters,
      loadDecisionConfluencePages: loadPages,
    }
  );

  assert.equal(state.values.selectedDecisionId, 'DEC-42');
  assert.equal(state.values.decisionPageSearchTerm, 'AT-1');
  assert.equal(state.values.decisionConfluenceLoading, true);
  assert.deepEqual(calls, [
    {
      resolverName: 'getDecisionConfluencePages',
      payload: { decisionId: 'DEC-42' },
    },
  ]);

  resolveInvoke({
    pages: [{ pageId: '123', title: 'Decision notes' }],
    verificationFailed: false,
    hasUnavailablePages: false,
  });
  await opening;

  assert.deepEqual(state.values.decisionConfluencePages, [
    { pageId: '123', title: 'Decision notes' },
  ]);
  assert.equal(state.values.decisionConfluenceLoading, false);
  assert.equal(state.values.decisionConfluenceError, '');
});

test('resolver permission errors are shown and loading always clears', async () => {
  const state = makeState();

  await loadDecisionConfluencePages(
    'DEC-42',
    makeLoadActions(state, async () => {
      throw new Error('You do not have permission to view this decision.');
    })
  );

  assert.equal(
    state.values.decisionConfluenceError,
    'You do not have permission to view this decision.'
  );
  assert.deepEqual(state.values.decisionConfluencePages, []);
  assert.equal(state.values.decisionConfluenceLoading, false);
});

test('invalid resolver responses are surfaced instead of appearing as empty links', async () => {
  const state = makeState();

  await loadDecisionConfluencePages(
    'DEC-42',
    makeLoadActions(state, async () => ({ records: [] }))
  );

  assert.equal(
    state.values.decisionConfluenceError,
    'Could not load linked Confluence pages. Please try again.'
  );
  assert.equal(state.values.decisionConfluenceLoading, false);
});
