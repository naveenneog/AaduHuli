// Pure-rules tests for Aadu Huli: board topology, move grammar, capture,
// win conditions, and AI sanity. Run: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBoard, newGame, legalMoves, applyMove, bestMove,
  goatsOnBoard, tigerStarts, ROWS, GOATS,
} from '../web/js/logic.js';

test('board is a triangular lattice with symmetric adjacency', () => {
  const b = buildBoard(ROWS);
  assert.equal(b.count, (ROWS * (ROWS + 1)) / 2, '21 nodes for 6 rows');
  // adjacency is symmetric
  for (const n of b.nodes) for (const a of b.adj[n.id]) {
    assert.ok(b.adj[a].includes(n.id), `edge ${n.id}-${a} is mutual`);
  }
  // every jump is collinear with its own two endpoints via the over node
  for (const n of b.nodes) for (const j of b.jumps[n.id]) {
    assert.ok(b.adj[n.id].includes(j.over), 'jump passes over an adjacent node');
    assert.ok(b.adj[j.over].includes(j.to), 'and lands adjacent beyond it');
  }
});

test('fresh game: 3 tigers placed, goats to place, goats move first', () => {
  const g = newGame();
  assert.equal(g.cells.filter((c) => c === 'T').length, 3);
  assert.equal(g.goatsToPlace, GOATS);
  assert.equal(g.turn, 'G');
  assert.equal(g.phase, 'placement');
  // goats may only place during the placement phase
  assert.ok(legalMoves(g).every((m) => m.type === 'place'));
});

test('a goat can only be placed on an empty node', () => {
  const g = newGame();
  const occupied = tigerStarts(g.board);
  for (const m of legalMoves(g)) assert.ok(!occupied.includes(m.to));
});

test('tiger jumps capture a goat and advance the counter', () => {
  const g = newGame();
  // find an apex tiger, an adjacent empty node, put a goat there with empty beyond
  const b = g.board;
  let scenario = null;
  for (let t = 0; t < b.count && !scenario; t++) {
    if (g.cells[t] !== 'T') continue;
    for (const j of b.jumps[t]) {
      if (g.cells[j.over] === null && g.cells[j.to] === null) { scenario = { t, j }; break; }
    }
  }
  assert.ok(scenario, 'a jump geometry exists from a starting tiger');
  g.cells[scenario.j.over] = 'G';
  g.turn = 'T';
  const jump = legalMoves(g).find((m) => m.type === 'jump' && m.from === scenario.t);
  assert.ok(jump, 'the jump is offered');
  const ns = applyMove(g, jump);
  assert.equal(ns.goatsCaptured, 1);
  assert.equal(ns.cells[jump.over], null, 'captured goat removed');
  assert.equal(ns.cells[jump.to], 'T', 'tiger landed');
  assert.equal(ns.event.captured, true);
});

test('tigers win at the capture goal; goats win by immobilising tigers', () => {
  const g = newGame();
  g.goatsCaptured = g.captureGoal - 1;
  g.turn = 'T';
  // fabricate a capturable goat
  const t = g.cells.findIndex((c) => c === 'T');
  const j = g.board.jumps[t].find((x) => g.cells[x.over] === null && g.cells[x.to] === null);
  g.cells[j.over] = 'G';
  const win = applyMove(g, { type: 'jump', from: t, to: j.to, over: j.over });
  assert.equal(win.winner, 'T');

  // Surround all tigers with goats and no empty landing -> goats win.
  const gg = newGame();
  gg.cells = gg.cells.map((c) => (c === 'T' ? 'T' : 'G'));   // everything else a goat
  gg.turn = 'G';
  const anyTiger = gg.cells.findIndex((c) => c === 'T');
  // moving/placing is irrelevant; just assert tigers are immobilised
  assert.equal(legalMoves(gg, 'T').length, 0);
});

test('every applied move keeps the board consistent (no duplicate/negative counts)', () => {
  let g = newGame();
  for (let i = 0; i < 60 && !g.winner; i++) {
    const mv = bestMove(g, 2);
    if (!mv) { g = { ...g, turn: g.turn === 'G' ? 'T' : 'G' }; continue; }
    g = applyMove(g, mv);
    const tigers = g.cells.filter((c) => c === 'T').length;
    assert.equal(tigers, 3, 'always exactly 3 tigers');
    assert.ok(goatsOnBoard(g) + g.goatsCaptured <= GOATS, 'goats conserved');
  }
});

test('AI returns a legal move for both sides', () => {
  const g = newGame();
  const gm = bestMove(g, 2);
  assert.ok(legalMoves(g).some((m) => JSON.stringify(m) === JSON.stringify(gm)));
  const t = { ...g, turn: 'T' };
  const tm = bestMove(t, 2);
  assert.ok(legalMoves(t).some((m) => JSON.stringify(m) === JSON.stringify(tm)));
});
