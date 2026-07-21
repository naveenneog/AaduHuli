import test from 'node:test';
import assert from 'node:assert/strict';
import { createLog, verify } from '../web/js/action-log.js';
import {
  createEngineAdapter, ENGINE, RULESET, validateReplayAction, validateReplaySide,
} from '../web/js/engine-adapter.js';
import { legalMoves } from '../web/js/logic.js';
import { verifyReplay } from '../web/js/replay-format.js';
import { createRngSuite } from '../web/js/rng.js';
import { buildSpectateLog, initSpectate } from '../web/js/spectate.js';

function ahInput(seed = 'ah-spectate-test') {
  const adapter = createEngineAdapter();
  const rng = createRngSuite({ seed });
  const log = createLog({ game: 'ah', engine: ENGINE, ruleset: RULESET, world: 'parampare', rng });
  const driver = {
    next({ state, rng: suite }) {
      const side = state.turn;
      const stream = suite.stream(side === 'G' ? 'ai:0' : 'ai:1');
      const before = stream.draws;
      const action = stream.pick(legalMoves(state));
      return {
        side,
        action,
        rngUses: [{ stream: stream.name, draws: stream.draws - before }],
      };
    },
  };
  return { log, adapter, driver };
}

function simpleInput({ terminalAt = null } = {}) {
  const rng = createRngSuite({ seed: 'simple-spectate' });
  const log = createLog({ game: 'xx', engine: { version: 'test' }, ruleset: { id: 'xx', version: 1 }, rng });
  const adapter = {
    setup: (source) => ({
      state: { value: 0, count: 0, winner: null },
      rng: createRngSuite({ algorithm: source.rng.algorithm, seed: source.rng.seed }),
    }),
    apply(state, entry, suite) {
      for (const use of entry.rngUses ?? []) {
        const stream = suite.stream(use.stream);
        for (let draw = 0; draw < use.draws; draw += 1) stream.nextU32();
      }
      const count = state.count + 1;
      return {
        value: state.value ^ 1,
        count,
        winner: terminalAt !== null && count >= terminalAt ? 0 : null,
      };
    },
    hash: (state) => state.value === 0 ? '0000000000000000' : '0000000000000001',
  };
  const driver = { next: ({ state }) => ({ side: state.count % 2, action: { type: 'toggle' } }) };
  return { log, adapter, driver };
}

test('buildSpectateLog is deterministic and exact RNG accounting replays cleanly', () => {
  const first = buildSpectateLog({ ...ahInput(), maxActions: 20 });
  const second = buildSpectateLog({ ...ahInput(), maxActions: 20 });
  assert.equal(first.result.reason, 'max-actions');
  assert.equal(first.log.actions.length, 20);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(first.log.actions.every((entry) => entry.rngUses?.length === 1), true);
  assert.deepEqual(verify(first.log, createEngineAdapter()), { ok: true });
  assert.equal(verifyReplay(first.log, createEngineAdapter(), {
    game: 'ah',
    engine: ENGINE,
    ruleset: RULESET,
    validateAction: validateReplayAction,
    validateSide: validateReplaySide,
  }).ok, true);
});

test('repetition and terminal stops are deterministic and separately labelled', () => {
  const repeated = buildSpectateLog({ ...simpleInput(), maxActions: 20, repetition: 3 });
  assert.equal(repeated.result.reason, 'repetition');
  assert.equal(repeated.result.afterAction, 4);
  assert.deepEqual(repeated.log.result, {
    kind: 'spectate-stop',
    reason: 'repetition',
    afterAction: 4,
    stateHash: '0000000000000000',
  });

  const terminal = buildSpectateLog({ ...simpleInput({ terminalAt: 3 }), maxActions: 20 });
  assert.equal(terminal.result.reason, 'terminal');
  assert.equal(terminal.result.winner, 0);
  assert.deepEqual(terminal.log.result, { winner: 0, afterAction: 3 });
});

test('driver boundary rejects state mutation, noncanonical draws, and incorrect rngUses', () => {
  const mutation = ahInput();
  mutation.driver = {
    next({ state }) {
      state.goatsCaptured += 1;
      return { side: state.turn, action: legalMoves(state)[0] };
    },
  };
  assert.throws(() => buildSpectateLog({ ...mutation, maxActions: 1 }), /must not mutate state/);

  const presentation = ahInput();
  presentation.driver = {
    next({ state, rng }) {
      rng.stream('audio').nextU32();
      return { side: state.turn, action: legalMoves(state)[0] };
    },
  };
  assert.throws(() => buildSpectateLog({ ...presentation, maxActions: 1 }), /noncanonical/);

  const mismatch = ahInput();
  mismatch.driver = {
    next({ state, rng }) {
      rng.stream('ai:0').nextU32();
      return { side: state.turn, action: legalMoves(state)[0] };
    },
  };
  assert.throws(() => buildSpectateLog({ ...mismatch, maxActions: 1 }), /do not match/);
});

test('buildSpectateLog never mutates the supplied fresh log', () => {
  const input = simpleInput();
  const before = JSON.stringify(input.log);
  const generated = buildSpectateLog({ ...input, maxActions: 2, repetition: 16 });
  assert.equal(JSON.stringify(input.log), before);
  assert.equal(input.log.actions.length, 0);
  assert.equal(generated.log.actions.length, 2);
});

function replayMock() {
  const calls = [];
  let active = false;
  return {
    calls,
    get active() { return active; },
    load(log) { active = true; calls.push(['load', log.actions.length]); return true; },
    play(options) { calls.push(['play', options]); },
    pause() { calls.push(['pause']); },
    step(delta) { calls.push(['step', delta]); return true; },
    close() { active = false; calls.push(['close']); },
    exportCurrent() { calls.push(['export']); return Promise.resolve('exported'); },
  };
}

test('initSpectate hands off read-only logs, controls playback, and skips safely', async () => {
  const replayUI = replayMock();
  const generated = buildSpectateLog({ ...simpleInput({ terminalAt: 2 }), maxActions: 10 });
  const spectate = initSpectate({
    generate: async () => generated,
    replayUI,
    restoreLive: () => replayUI.calls.push(['restore']),
  });
  assert.equal((await spectate.start()).result.reason, 'terminal');
  assert.equal(spectate.active, true);
  assert.equal(spectate.playing, true);
  assert.equal(replayUI.calls.some(([name, total]) => name === 'load' && total === 2), true);
  assert.equal(replayUI.calls.some(([name]) => name === 'play'), false);
  spectate.setSpeed(100);
  assert.equal(spectate.speed, 100);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(replayUI.calls.some(([name]) => name === 'step'), true);
  assert.equal(await spectate.exportReplay(), 'exported');
  spectate.skip();
  assert.equal(spectate.active, false);
  assert.equal(replayUI.calls.some(([name]) => name === 'close'), true);
  assert.equal(replayUI.calls.some(([name]) => name === 'restore'), false);
});

test('reduced-motion spectate never autoplays and pending generation is cancellable', async () => {
  const replayUI = replayMock();
  const generated = buildSpectateLog({ ...simpleInput({ terminalAt: 2 }), maxActions: 10 });
  const reduced = initSpectate({
    generate: () => generated,
    replayUI,
    reducedMotion: true,
  });
  await reduced.start();
  assert.equal(reduced.autoplay, false);
  assert.equal(replayUI.calls.some(([name]) => name === 'play'), false);
  assert.equal(reduced.step(), true);

  let resolve;
  const pendingReplay = replayMock();
  const pending = initSpectate({
    generate: () => new Promise((done) => { resolve = done; }),
    replayUI: pendingReplay,
  });
  const start = pending.start();
  pending.skip();
  resolve(generated);
  assert.equal(await start, null);
  assert.equal(pendingReplay.calls.some(([name]) => name === 'load'), false);
});
