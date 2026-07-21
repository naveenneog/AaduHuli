import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  applyMove,
  buildBoard,
  buildBoardFromRuleset,
  legalMoves,
  newGame,
  validateAaduRuleset,
} from '../web/js/logic.js';
import { createEngineAdapter } from '../web/js/engine-adapter.js';
import { deriveScenario } from '../web/js/scenario.js';

const manifest = JSON.parse(await readFile(
  new URL('../web/rulesets/ah.base.json', import.meta.url),
  'utf8',
));
const openingScenario = JSON.parse(await readFile(
  new URL('../web/scenarios/ah.opening.json', import.meta.url),
  'utf8',
));

test('ah.base is a valid explicit graph reproducing the legacy board exactly', () => {
  const ruleset = validateAaduRuleset(manifest);
  const legacy = buildBoard(6);
  const dataBoard = buildBoardFromRuleset(ruleset);
  assert.equal(dataBoard.count, 21);
  assert.equal(ruleset.board.edges.length, 45);
  assert.equal(ruleset.board.jumps.length, 60);
  assert.deepEqual(dataBoard.nodes, legacy.nodes);
  assert.deepEqual(dataBoard.adj, legacy.adj);
  assert.deepEqual(dataBoard.jumps, legacy.jumps);
  assert.deepEqual(ruleset.tigers.starts, [0, 15, 20]);
});

test('the data ruleset preserves initial state, move ordering and play outcomes', () => {
  const legacyAdapter = createEngineAdapter();
  const dataAdapter = createEngineAdapter({ ruleset: manifest });
  let legacy = legacyAdapter.newState();
  let fromData = dataAdapter.newState();
  assert.equal(dataAdapter.hash(fromData), 'fa0bde13f9dd399a');
  assert.equal(dataAdapter.hash(fromData), legacyAdapter.hash(legacy));

  for (let turn = 0; turn < 16 && !legacy.winner; turn += 1) {
    assert.deepEqual(legalMoves(fromData), legalMoves(legacy));
    const move = legalMoves(legacy)[Math.min(2, legalMoves(legacy).length - 1)];
    legacy = applyMove(legacy, move);
    fromData = applyMove(fromData, move);
    assert.equal(dataAdapter.hash(fromData), legacyAdapter.hash(legacy));
  }
});

test('typed AH parameters control forced capture and goat movement timing', () => {
  const forced = structuredClone(manifest);
  forced.id = 'ah.forced-capture';
  forced.capture.forced = true;
  let state = newGame({ ruleset: forced });
  state = applyMove(state, { type: 'place', to: 1 });
  const tigerMoves = legalMoves(state);
  assert.ok(tigerMoves.length > 0);
  assert.ok(tigerMoves.every((move) => move.type === 'jump'));

  const earlyMovement = structuredClone(manifest);
  earlyMovement.id = 'ah.early-goat-movement';
  earlyMovement.goats.placeBeforeMoving = false;
  state = newGame({ ruleset: earlyMovement });
  state = applyMove(state, { type: 'place', to: 4 });
  state = applyMove(state, { type: 'move', from: 15, to: 10 });
  const goatMoves = legalMoves(state);
  assert.ok(goatMoves.some((move) => move.type === 'place'));
  assert.ok(goatMoves.some((move) => move.type === 'move'));
});

test('the adapter declares and enforces its loaded ruleset version', () => {
  const adapter = createEngineAdapter({ ruleset: manifest });
  assert.deepEqual(adapter.ruleset, { id: 'ah.base', version: 1 });
  assert.throws(() => adapter.setup({
    rng: { algorithm: 'xoshiro128ss-v1', seed: 1 },
    ruleset: { id: 'ah.other', version: 1 },
  }), /ruleset mismatch/);
});

test('the AH scenario derives through the data ruleset into a replay-ready log', () => {
  const adapter = createEngineAdapter({ ruleset: manifest });
  const { state, log, rng } = deriveScenario(openingScenario, adapter);
  assert.equal(log.actions.length, 4);
  assert.deepEqual(log.ruleset, { id: 'ah.base', version: 1 });
  assert.equal(state.turn, 'G');
  assert.equal(state.goatsToPlace, 13);
  assert.equal(state.cells[4], 'G');
  assert.equal(state.cells[10], 'G');
  assert.equal(state.cells[13], 'T');
  assert.equal(rng.seed, log.rng.seed);
});
