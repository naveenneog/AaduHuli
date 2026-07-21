import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEngineAdapter } from '../web/js/engine-adapter.js';
import { AH_REPLAY_KEYS, describeAhTransition } from '../web/js/replay-insights.js';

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

test('AH replay narration describes a capture from the derived transition', async () => {
  const adapter = createEngineAdapter();
  const puzzle = await loadPuzzle('ah.puzzle.first-leap');
  const before = hydrate(adapter, puzzle.position.state);
  const action = puzzle.solution[0];
  const after = adapter.applyLive(before, action);
  assert.deepEqual(describeAhTransition({
    before,
    after,
    entry: { side: 'T', action },
  }), {
    key: AH_REPLAY_KEYS.tigerCapture,
    params: { captured: 1, goal: 6 },
    focus: [0, 1, 3],
  });
});

test('AH replay sentence bank covers every descriptor key', async () => {
  const catalog = JSON.parse(await readFile(
    new URL('../web/replays/content.en.json', import.meta.url),
    'utf8',
  ));
  assert.deepEqual(Object.keys(catalog).sort(), Object.values(AH_REPLAY_KEYS).sort());
});

