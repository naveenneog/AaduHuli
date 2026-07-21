import test from 'node:test';
import assert from 'node:assert/strict';
import { bestMove, legalMoves } from '../web/js/logic.js';
import {
  createEngineAdapter, toAction, validateReplayAction, validateReplaySide,
} from '../web/js/engine-adapter.js';
import { createRngSuite } from '../web/js/rng.js';
import { append, checkpoint, createLog, derive, truncate, verify } from '../web/js/action-log.js';

const play = (seed, disturbPresentation = false) => {
  const adapter = createEngineAdapter();
  const rng = createRngSuite({ seed });
  let state = adapter.newState();
  const hashes = [adapter.hash(state)];
  const actions = [];
  for (let turn = 0; turn < 12 && !state.winner; turn++) {
    if (disturbPresentation) {
      rng.stream('visual').nextU32();
      rng.stream('audio').nextU32();
    }
    const stream = rng.stream(state.turn === 'G' ? 'ai:0' : 'ai:1');
    const move = bestMove(state, 1, stream);
    if (!move) break;
    const action = toAction(move);
    state = adapter.applyLive(state, action);
    actions.push(action);
    hashes.push(adapter.hash(state));
  }
  return { actions, hashes, rng: rng.snapshot({ canonicalOnly: true }) };
};

test('Aadu adapter exposes stable setup and after-action hashes', () => {
  const adapter = createEngineAdapter();
  const state = adapter.newState();
  assert.equal(adapter.hash(state), 'fa0bde13f9dd399a');
  const move = legalMoves(state)[0];
  const next = adapter.applyLive(state, move);
  assert.notEqual(adapter.hash(next), adapter.hash(state));
  assert.deepEqual(toAction({ ...move, side: 'G', ignored: true }), move);
});

test('Aadu state hashes exclude renderer-only event caches', () => {
  const adapter = createEngineAdapter();
  const state = adapter.applyLive(adapter.newState(), { type: 'place', to: 1 });
  assert.equal(adapter.hash(state), adapter.hash({ ...state, event: { type: 'different' }, lastMove: null }));
});

test('Aadu adapter rejects illegal structured actions', () => {
  const adapter = createEngineAdapter();
  assert.throws(() => adapter.applyLive(adapter.newState(), { type: 'place', to: 0 }), /Illegal/);
  assert.throws(() => toAction({ type: 'teleport', to: 4 }), /Unsupported/);
});

test('Aadu replay action validator is strict and side-aware', () => {
  assert.equal(validateReplayAction({ type: 'place', to: 4 }), true);
  assert.equal(validateReplayAction({ type: 'move', from: 4, to: 1 }), true);
  assert.equal(validateReplayAction({ type: 'jump', from: 0, over: 1, to: 3 }), true);
  assert.equal(validateReplayAction({ type: 'pass' }), true);
  assert.throws(() => validateReplayAction({ type: 'place', to: 4, extra: true }), /fields/);
  assert.throws(() => validateReplayAction({ type: 'jump', from: -1, over: 1, to: 3 }), /from/);
  assert.equal(validateReplaySide('G'), true);
  assert.equal(validateReplaySide('T'), true);
  assert.equal(validateReplaySide(0), false);
});

test('Aadu records a forced pass as a structured deterministic action', () => {
  const adapter = createEngineAdapter();
  const initial = adapter.newState();
  const blocked = { ...initial, phase: 'movement', turn: 'G', goatsToPlace: 0 };
  assert.equal(legalMoves(blocked).length, 0);
  const passed = adapter.applyLive(blocked, { type: 'pass' });
  assert.equal(passed.turn, 'T');
  assert.deepEqual(toAction({ type: 'pass' }), { type: 'pass' });
  assert.throws(() => adapter.applyLive(initial, { type: 'pass' }), /Illegal/);
});

test('Aadu restores a migrated v1 checkpoint and can continue replaying', () => {
  const adapter = createEngineAdapter();
  const legacy = adapter.applyLive(adapter.newState(), { type: 'place', to: 1 });
  const log = createLog({ game: 'ah', rng: { algorithm: 'migrated', seed: 'ah-v1-migration' } });
  checkpoint(log, {
    afterAction: 0,
    state: JSON.parse(JSON.stringify(legacy)),
    stateHash: adapter.hash(legacy),
  });
  const restored = derive(log, adapter);
  assert.equal(adapter.hash(restored.state), adapter.hash(legacy));
  const move = legalMoves(restored.state)[0];
  append(log, { side: restored.state.turn, action: toAction(move), stateHash: adapter.hash(adapter.applyLive(restored.state, move)) });
  assert.doesNotThrow(() => derive(log, adapter));
});

test('Aadu seeded AI produces identical actions and hashes despite presentation draws', () => {
  const first = play('ah-replay-vector', false);
  const second = play('ah-replay-vector', true);
  assert.deepEqual(second.actions, first.actions);
  assert.deepEqual(second.hashes, first.hashes);
  assert.ok(first.rng['ai:0'].draws + first.rng['ai:1'].draws > 0);
  assert.equal(first.rng.rules.draws, 0, 'Aadu rules currently have no chance draws');
});

test('Aadu action-log derive advances AI streams and verifies every state hash', () => {
  const adapter = createEngineAdapter();
  const liveRng = createRngSuite({ seed: 'ah-action-log' });
  const log = createLog({
    game: 'ah',
    engine: { version: 'ah-engine-v1' },
    ruleset: { id: 'ah.base', version: 1 },
    world: 'parampare',
    rng: liveRng,
  });
  let state = adapter.newState();
  for (let i = 0; i < 8 && !state.winner; i += 1) {
    const side = state.turn;
    const streamName = side === 'G' ? 'ai:0' : 'ai:1';
    const stream = liveRng.stream(streamName);
    const before = stream.draws;
    const action = toAction(bestMove(state, 1, stream));
    state = adapter.applyLive(state, action);
    append(log, {
      side,
      action,
      rngUses: [{ stream: streamName, draws: stream.draws - before }],
      stateHash: adapter.hash(state),
    });
    if (i === 3) checkpoint(log, {
      afterAction: 4,
      state: JSON.parse(JSON.stringify(state)),
      rngState: liveRng.snapshot(),
      stateHash: adapter.hash(state),
    });
  }
  const replay = derive(log, adapter);
  assert.equal(adapter.hash(replay.state), adapter.hash(state));
  assert.deepEqual(replay.rng.snapshot({ canonicalOnly: true }), liveRng.snapshot({ canonicalOnly: true }));
  assert.deepEqual(verify(log, adapter), { ok: true });
  const prefixHash = log.actions[4].stateHash;
  truncate(log, 5);
  assert.equal(adapter.hash(derive(log, adapter).state), prefixHash);
});
