import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { append, checkpoint, createLog, setResult } from '../web/js/action-log.js';
import { evaluateAchievements, validateAchievementRegistry } from '../web/js/achievements.js';
import { createAhAchievementEvaluators } from '../web/js/achievement-insights.js';
import { createEngineAdapter, ENGINE, RULESET } from '../web/js/engine-adapter.js';
import { createRngSuite } from '../web/js/rng.js';

const readJson = async (relative) => JSON.parse(await readFile(new URL(relative, import.meta.url), 'utf8'));
const blankProfile = () => ({
  schema: 1,
  game: 'ah',
  installId: 'actor-0001',
  createdAt: 1,
  updatedAt: 1,
  counters: {},
  daily: { ordinals: [] },
});

function logFrom(adapter, state, actions) {
  const rng = createRngSuite({ seed: 'ah-achievement-test' });
  const log = createLog({ game: 'ah', engine: ENGINE, ruleset: RULESET, rng });
  checkpoint(log, { afterAction: 0, state: JSON.parse(JSON.stringify(state)) });
  let next = state;
  for (const action of actions) {
    const side = next.turn;
    next = adapter.applyLive(next, action);
    append(log, { side, action, stateHash: adapter.hash(next) });
  }
  if (next.winner) setResult(log, { winner: next.winner, afterAction: log.actions.length });
  return { log, state: next };
}

test('AH registry is valid and every content id has English source text', async () => {
  const registry = await readJson('../web/achievements/registry.json');
  const content = await readJson('../web/achievements/content.en.json');
  assert.equal(validateAchievementRegistry(registry), true);
  assert.equal(registry.achievements.length, 9);
  for (const achievement of registry.achievements) {
    assert.equal(typeof content[achievement.titleKey], 'string');
    assert.equal(typeof content[achievement.descKey], 'string');
  }
});

test('AH craft evaluators prove capture and both terminal win forms from canonical logs', async () => {
  const adapter = createEngineAdapter();
  const evaluators = createAhAchievementEvaluators({ adapter });

  const tigerReady = adapter.newState();
  tigerReady.cells[1] = 'G';
  tigerReady.turn = 'T';
  tigerReady.goatsCaptured = 5;
  const hunt = logFrom(adapter, tigerReady, [{ type: 'jump', from: 0, over: 1, to: 3 }]);
  assert.equal(evaluators['ah.capture-count']({ log: hunt.log }), 1);
  assert.equal(evaluators['ah.tiger-capture-goal-win']({ log: hunt.log }), 1);
  assert.equal(evaluators['ah.goat-immobilization-win']({ log: hunt.log }), 0);

  const puzzle = await readJson('../web/puzzles/ah.puzzle.close-apex.json');
  const wallReady = adapter.restore({
    rng: { algorithm: 'xoshiro128ss-v1', seed: 'ah-achievement-test' },
  }, {
    state: puzzle.position.state,
    rngState: null,
  }).state;
  const wall = logFrom(adapter, wallReady, [{ type: 'place', to: 1 }]);
  assert.equal(evaluators['ah.goat-immobilization-win']({ log: wall.log }), 1);
  assert.equal(evaluators['ah.captureless-goat-win']({ log: wall.log }), 1);

  const registry = await readJson('../web/achievements/registry.json');
  const earned = evaluateAchievements(registry, {
    profile: blankProfile(),
    log: wall.log,
    finalState: wall.state,
    context: { source: 'live' },
    evaluators,
  }).filter((result) => result.earned).map((result) => result.id);
  assert.deepEqual(earned, ['living-wall', 'untouched-flock']);
});
