import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AH_RECAP_KEYS, analyzeAhTransition } from '../web/js/recap-insights.js';
import { createEngineAdapter } from '../web/js/engine-adapter.js';

const loadPuzzle = async (id) => JSON.parse(await readFile(
  new URL(`../web/assets/puzzles/ah/${id}.json`, import.meta.url),
  'utf8',
));
const hydrate = (adapter, saved) => {
  const base = adapter.newState({ rows: saved.rows, captureGoal: saved.captureGoal });
  return {
    ...base,
    ...saved,
    board: base.board,
    cells: saved.cells.slice(),
    rules: base.rules,
    event: null,
  };
};
const context = {
  budget: { consume: () => true },
  maxAlternatives: 64,
};

test('AH capture candidate records the swing and focused jump', async () => {
  const adapter = createEngineAdapter();
  const puzzle = await loadPuzzle('ah.puzzle.first-leap');
  const before = hydrate(adapter, puzzle.position.state);
  const action = puzzle.solution[0];
  const after = adapter.applyLive(before, action);
  const candidates = analyzeAhTransition({
    before,
    after,
    entry: { side: 'T', action },
    next: null,
  }, context);
  assert.deepEqual(candidates, [{
    kind: 'capture-swing',
    score: 110,
    sentenceKey: 'ah.recap.capture.swing',
    params: { captured: 1, goal: 6 },
    focus: [1, 3],
    terminal: false,
  }]);
});

test('AH immobilization candidate is terminal and evidence-based', async () => {
  const adapter = createEngineAdapter();
  const puzzle = await loadPuzzle('ah.puzzle.close-apex');
  const before = hydrate(adapter, puzzle.position.state);
  const action = puzzle.solution[0];
  const after = adapter.applyLive(before, action);
  const candidates = analyzeAhTransition({
    before,
    after,
    entry: { side: 'G', action },
    next: null,
  }, context);
  const decisive = candidates.find((candidate) => candidate.kind === 'tigers-trapped-win');
  assert.equal(after.winner, 'G');
  assert.equal(decisive.score, 1000);
  assert.equal(decisive.sentenceKey, 'ah.recap.tigers.trapped-win');
  assert.equal(decisive.terminal, true);
});

test('AH sentence bank covers every detector content ID', async () => {
  const catalog = JSON.parse(await readFile(
    new URL('../web/recaps/content.en.json', import.meta.url),
    'utf8',
  ));
  assert.deepEqual(Object.keys(catalog).sort(), Object.values(AH_RECAP_KEYS).sort());
  assert.ok(Object.values(catalog).every((text) => typeof text === 'string' && text.length > 12));
});
