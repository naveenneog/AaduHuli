import test from 'node:test';
import assert from 'node:assert/strict';
import { createLog, verify } from '../web/js/action-log.js';
import {
  createEngineAdapter, ENGINE, RULESET, validateReplayAction, validateReplaySide,
} from '../web/js/engine-adapter.js';
import { createRngSuite } from '../web/js/rng.js';
import { verifyReplay } from '../web/js/replay-format.js';
import { buildSpectateLog } from '../web/js/spectate.js';
import { createAhSpectateDriver } from '../web/js/spectate-driver.js';

function generate(seed = 'ah-driver-test') {
  const adapter = createEngineAdapter();
  const rng = createRngSuite({ seed });
  const log = createLog({ game: 'ah', engine: ENGINE, ruleset: RULESET, world: 'parampare', rng });
  const driver = createAhSpectateDriver({ level: 1 });
  return {
    adapter,
    generated: buildSpectateLog({ log, adapter, driver, maxActions: 40, repetition: 3 }),
  };
}

test('AH spectate driver produces deterministic canonical AI actions', () => {
  const first = generate();
  const second = generate();
  assert.equal(JSON.stringify(first.generated), JSON.stringify(second.generated));
  assert.equal(first.generated.log.actions.length > 0, true);
  assert.equal(first.generated.log.actions.every(({ side }) => side === 'G' || side === 'T'), true);
  assert.deepEqual(verify(first.generated.log, first.adapter), { ok: true });
});

test('AH spectate output passes the strict replay boundary', () => {
  const { adapter, generated } = generate('ah-driver-replay');
  assert.equal(verifyReplay(generated.log, adapter, {
    game: 'ah',
    engine: ENGINE,
    ruleset: RULESET,
    validateAction: validateReplayAction,
    validateSide: validateReplaySide,
  }).ok, true);
});

test('AH driver declares exactly the selected side AI stream draws', () => {
  const adapter = createEngineAdapter();
  const rng = createRngSuite({ seed: 'ah-driver-draws' });
  const state = adapter.newState();
  const decision = createAhSpectateDriver({ level: 1 }).next({ state, rng, actionIndex: 0 });
  assert.equal(decision.side, 'G');
  assert.deepEqual(decision.rngUses, [{ stream: 'ai:0', draws: 1 }]);
});
