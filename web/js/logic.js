// Huli Kuri (Aadu Huli / Puli Aatam) — pure rules engine. No DOM, no I/O.
//
// The board is a triangular lattice of `rows` rows (row r has r+1 nodes),
// giving a classic tiger-and-goats intersection graph. Straight lines run in
// three axes (horizontal, down-left, down-right); a tiger captures by jumping
// over an adjacent goat to the empty node beyond, along any of those lines.
//
// Original intent (research): the goats are individually weak but, united, can
// immobilise the stronger tigers — teamwork contains raw force. So the two
// sides are deliberately ASYMMETRIC and must never be flattened into a
// symmetric abstract game.
import { createRuleset } from './ruleset.js';

export const ROWS = 6;            // 6 rows -> 21 nodes (fits 3 tigers + 15 goats)
export const GOATS = 15;
export const TIGERS = 3;
export const CAPTURE_GOAL = 6;    // tigers win when they have taken this many goats

// ---------------------------------------------------------------- board graph
// Node (r,i) sits at world x = i - r/2, y = r. Three lattice axes, six directions.
const DIRS = [
  [0, 1], [0, -1],     // horizontal  (right / left)
  [1, 0], [-1, 0],     // down-left / up-right
  [1, 1], [-1, -1],    // down-right / up-left
];

export function buildBoard(rows = ROWS) {
  const nodes = [];
  const index = new Map();
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i <= r; i++) {
      const id = nodes.length;
      index.set(r * 100 + i, id);
      nodes.push({ id, r, i, x: i - r / 2, y: r });
    }
  }
  const at = (r, i) => (r >= 0 && r < rows && i >= 0 && i <= r) ? index.get(r * 100 + i) : undefined;
  const adj = nodes.map(() => []);
  const jumps = nodes.map(() => []);   // { over, to } collinear pairs
  for (const n of nodes) {
    for (const [dr, di] of DIRS) {
      const a = at(n.r + dr, n.i + di);
      if (a === undefined) continue;
      adj[n.id].push(a);
      const b = at(n.r + 2 * dr, n.i + 2 * di);
      if (b !== undefined) jumps[n.id].push({ over: a, to: b });
    }
  }
  return { rows, nodes, adj, jumps, at, count: nodes.length };
}

export function validateAaduRuleset(spec) {
  const ruleset = createRuleset(spec, { game: 'ah' });
  const { board, tigers, goats, capture, win } = ruleset;
  if (!board || board.kind !== 'graph' || !Array.isArray(board.nodes)
    || !Array.isArray(board.edges) || !Array.isArray(board.jumps)) {
    throw new TypeError('Aadu ruleset requires graph nodes, edges and jumps');
  }
  const ids = board.nodes.map((node) => node?.id);
  if (ids.some((id) => !Number.isInteger(id)) || new Set(ids).size !== ids.length
    || ids.some((id, index) => id !== index)) {
    throw new RangeError('Aadu ruleset node ids must be contiguous from zero');
  }
  const validNode = (id) => Number.isInteger(id) && id >= 0 && id < ids.length;
  for (const edge of board.edges) {
    if (!Array.isArray(edge) || edge.length !== 2 || !validNode(edge[0]) || !validNode(edge[1])
      || edge[0] === edge[1]) throw new RangeError('Aadu ruleset contains an invalid edge');
  }
  for (const jump of board.jumps) {
    if (!Array.isArray(jump) || jump.length !== 3 || jump.some((id) => !validNode(id))
      || new Set(jump).size !== 3) throw new RangeError('Aadu ruleset contains an invalid jump');
  }
  if (!tigers || !Number.isSafeInteger(tigers.count) || tigers.count < 1
    || !Array.isArray(tigers.starts) || tigers.starts.length !== tigers.count
    || new Set(tigers.starts).size !== tigers.starts.length || tigers.starts.some((id) => !validNode(id))) {
    throw new RangeError('Aadu ruleset contains invalid tiger starts/count');
  }
  if (!goats || !Number.isSafeInteger(goats.count) || goats.count < 1
    || typeof goats.placeBeforeMoving !== 'boolean') {
    throw new RangeError('Aadu ruleset contains invalid goat rules');
  }
  if (!capture || capture.mode !== 'jump' || typeof capture.forced !== 'boolean'
    || !Number.isSafeInteger(capture.goal) || capture.goal < 1) {
    throw new RangeError('Aadu ruleset contains invalid capture rules');
  }
  if (win?.tiger !== 'captureGoal' || win?.goat !== 'immobilizeAllTigers') {
    throw new RangeError('Aadu ruleset contains unsupported win rules');
  }
  return ruleset;
}

export function buildBoardFromRuleset(spec) {
  const ruleset = validateAaduRuleset(spec);
  const nodes = ruleset.board.nodes.map((node) => ({ ...node }));
  const adj = nodes.map(() => []);
  for (const [left, right] of ruleset.board.edges) {
    adj[left].push(right);
    adj[right].push(left);
  }
  const directionRank = new Map(DIRS.map(([dr, di], index) => [`${dr},${di}`, index]));
  for (const node of nodes) {
    adj[node.id].sort((left, right) => {
      const a = nodes[left], b = nodes[right];
      const ar = directionRank.get(`${a.r - node.r},${a.i - node.i}`) ?? Number.MAX_SAFE_INTEGER;
      const br = directionRank.get(`${b.r - node.r},${b.i - node.i}`) ?? Number.MAX_SAFE_INTEGER;
      return ar - br || left - right;
    });
  }
  const jumps = nodes.map(() => []);
  for (const [from, over, to] of ruleset.board.jumps) jumps[from].push({ over, to });
  const index = new Map(nodes
    .filter((node) => Number.isInteger(node.r) && Number.isInteger(node.i))
    .map((node) => [`${node.r},${node.i}`, node.id]));
  const rows = nodes.reduce((max, node) => Math.max(max, Number.isInteger(node.r) ? node.r + 1 : 0), 0);
  const at = (r, i) => index.get(`${r},${i}`);
  return { rows, nodes, adj, jumps, at, count: nodes.length };
}

// Tigers start at the apex and the two base corners (the classic opening).
export function tigerStarts(board) {
  const base = board.rows - 1;
  return [0, board.at(base, 0), board.at(base, base)];
}

// ---------------------------------------------------------------- game state
export function newGame(opts = {}) {
  const ruleset = opts.ruleset ? validateAaduRuleset(opts.ruleset) : null;
  const board = ruleset ? buildBoardFromRuleset(ruleset) : buildBoard(opts.rows || ROWS);
  const cells = new Array(board.count).fill(null);   // null | 'T' | 'G'
  for (const t of ruleset ? ruleset.tigers.starts : tigerStarts(board)) cells[t] = 'T';
  return {
    board,
    cells,
    phase: 'placement',                 // 'placement' | 'movement'
    turn: 'G',                          // goats place first
    goatsToPlace: ruleset ? ruleset.goats.count : (opts.goats ?? GOATS),
    goatsCaptured: 0,
    captureGoal: ruleset ? ruleset.capture.goal : (opts.captureGoal ?? CAPTURE_GOAL),
    rules: {
      id: ruleset?.id ?? 'ah.base',
      version: ruleset?.version ?? 1,
      goatsPlaceBeforeMoving: ruleset?.goats.placeBeforeMoving ?? true,
      forcedCapture: ruleset?.capture.forced ?? false,
      tigerWin: ruleset?.win.tiger ?? 'captureGoal',
      goatWin: ruleset?.win.goat ?? 'immobilizeAllTigers',
    },
    winner: null,
    lastMove: null,
    event: null,
  };
}

function clone(s) { return { ...s, cells: s.cells.slice() }; }

// ---------------------------------------------------------------- legal moves
// A move is one of:
//   { type:'place', to }                     goat placement (placement phase)
//   { type:'move',  from, to }               step to an adjacent empty node
//   { type:'jump',  from, to, over }         tiger jumps a goat and captures it
export function legalMoves(state, side = state.turn) {
  const { board, cells } = state;
  const moves = [];
  if (side === 'G') {
    if (state.phase === 'placement' && state.goatsToPlace > 0) {
      for (let n = 0; n < board.count; n++) if (cells[n] === null) moves.push({ type: 'place', to: n });
    }
    if (state.phase !== 'placement' || !(state.rules?.goatsPlaceBeforeMoving ?? true)) {
      for (let n = 0; n < board.count; n++) {
        if (cells[n] !== 'G') continue;
        for (const a of board.adj[n]) if (cells[a] === null) moves.push({ type: 'move', from: n, to: a });
      }
    }
  } else {
    const steps = [], captures = [];
    for (let n = 0; n < board.count; n++) {
      if (cells[n] !== 'T') continue;
      for (const a of board.adj[n]) if (cells[a] === null) steps.push({ type: 'move', from: n, to: a });
      for (const j of board.jumps[n]) if (cells[j.over] === 'G' && cells[j.to] === null) {
        captures.push({ type: 'jump', from: n, to: j.to, over: j.over });
      }
    }
    moves.push(...(state.rules?.forcedCapture && captures.length ? captures : [...steps, ...captures]));
  }
  return moves;
}

export function movesFrom(state, node) {
  return legalMoves(state).filter((m) => (m.type === 'place' ? m.to === node : m.from === node));
}

// ---------------------------------------------------------------- apply move
export function applyMove(state, move) {
  const s = clone(state);
  const ev = { type: move.type, side: state.turn, from: move.from ?? null, to: move.to, over: null, captured: false };
  if (move.type === 'place') {
    s.cells[move.to] = 'G';
    s.goatsToPlace -= 1;
    if (s.goatsToPlace === 0) s.phase = 'movement';
  } else if (move.type === 'move') {
    s.cells[move.from] = null;
    s.cells[move.to] = state.turn;
  } else if (move.type === 'jump') {
    s.cells[move.from] = null;
    s.cells[move.over] = null;
    s.cells[move.to] = 'T';
    s.goatsCaptured += 1;
    ev.over = move.over; ev.captured = true;
  }
  s.lastMove = { ...move, side: state.turn };
  s.turn = state.turn === 'G' ? 'T' : 'G';
  s.event = ev;
  resolveWin(s);
  return s;
}

function resolveWin(s) {
  if ((s.rules?.tigerWin ?? 'captureGoal') === 'captureGoal' && s.goatsCaptured >= s.captureGoal) { s.winner = 'T'; return; }
  // goats win when every tiger is immobilised (no step and no jump anywhere)
  if ((s.rules?.goatWin ?? 'immobilizeAllTigers') === 'immobilizeAllTigers'
    && legalMoves(s, 'T').length === 0) s.winner = 'G';
}

// count of goats currently on the board
export function goatsOnBoard(state) {
  let c = 0; for (const v of state.cells) if (v === 'G') c++; return c;
}

// ---------------------------------------------------------------- evaluation
// Score from the GOATS' perspective (higher = better for goats). Tigers try to
// minimise it. This single asymmetric heuristic drives both AIs.
export function evaluate(state) {
  if (state.winner === 'G') return 100000;
  if (state.winner === 'T') return -100000;
  const tigerMoves = legalMoves(state, 'T');
  let threats = 0;
  for (const m of tigerMoves) if (m.type === 'jump') threats++;
  const mobility = tigerMoves.length;
  const survivors = goatsOnBoard(state) + state.goatsToPlace;   // goats still in play
  return (
    -1200 * state.goatsCaptured   // every captured goat is a real loss
    - 90 * threats                // immediate capture threats are dangerous
    - 6 * mobility                // pen tigers in: less tiger movement is better
    + 40 * survivors              // keep the flock alive
  );
}

// ---------------------------------------------------------------- move ordering
// Ranks candidate moves and, for the huge goat-placement branching factor,
// keeps only the strongest K so the search stays fast.
function orderedMoves(state, limit) {
  const moves = legalMoves(state);
  if (moves.length <= 1) return moves;
  const goats = state.turn === 'G';
  const scored = moves.map((mv) => {
    const ns = applyMove(state, mv);
    let s = evaluate(ns);
    if (mv.type === 'jump') s += goats ? 0 : 300;   // tigers love captures
    return { mv, s };
  });
  scored.sort((a, b) => goats ? b.s - a.s : a.s - b.s);
  const keep = limit || (state.phase === 'placement' ? 10 : 14);
  return scored.slice(0, keep).map((x) => x.mv);
}

function search(state, depth, alpha, beta) {
  if (state.winner) return evaluate(state) + (state.winner === 'G' ? depth : -depth);
  if (depth <= 0) return evaluate(state);
  const goats = state.turn === 'G';
  const moves = orderedMoves(state);
  if (moves.length === 0) {                 // no move -> pass the turn
    const passed = clone(state); passed.turn = goats ? 'T' : 'G';
    return search(passed, depth - 1, alpha, beta);
  }
  if (goats) {
    let best = -Infinity;
    for (const mv of moves) {
      best = Math.max(best, search(applyMove(state, mv), depth - 1, alpha, beta));
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }
    return best;
  }
  let best = Infinity;
  for (const mv of moves) {
    best = Math.min(best, search(applyMove(state, mv), depth - 1, alpha, beta));
    beta = Math.min(beta, best);
    if (alpha >= beta) break;
  }
  return best;
}

// Pick a move for the side to move. `level` is search depth in plies (1..4).
// An optional seeded generator breaks equal-score ties without affecting search order.
export function bestMove(state, level = 2, rng = null) {
  const moves = orderedMoves(state);
  if (moves.length === 0) return null;
  if (moves.length === 1) return rng ? rng.pick(moves) : moves[0];
  const goats = state.turn === 'G';
  let bestMoves = [], bestScore = goats ? -Infinity : Infinity;
  for (const mv of moves) {
    const ns = applyMove(state, mv);
    const sc = ns.winner ? evaluate(ns) : search(ns, level - 1, -Infinity, Infinity);
    if (goats ? sc > bestScore : sc < bestScore) { bestScore = sc; bestMoves = [mv]; }
    else if (sc === bestScore) bestMoves.push(mv);
  }
  return rng ? rng.pick(bestMoves) : bestMoves[0];
}

// ---------------------------------------------------------------- world data
// A "world" re-skins the same rules with a theme + the learning intent text.
export function validateWorld(w) {
  const need = (c, m) => { if (!c) throw new Error(`world ${w && w.id}: ${m}`); };
  need(w && typeof w === 'object', 'not an object');
  need(typeof w.id === 'string', 'missing id');
  need(w.title, 'missing title');
  const hex = /^#[0-9a-fA-F]{6}$/;
  for (const k of ['bg', 'board', 'node', 'tiger', 'goat', 'accent', 'text']) {
    need(hex.test((w.theme || {})[k] || ''), `theme.${k} must be a #rrggbb colour`);
  }
  need(w.sides && w.sides.tiger && w.sides.goat, 'sides.tiger/goat labels required');
  need(typeof w.intent === 'string' && w.intent.length > 12, 'intent line required');
  for (const k of ['tigerCapture', 'goatBlock', 'tigerWin', 'goatWin']) {
    const bank = (w.teachings || {})[k];
    need(Array.isArray(bank) && bank.length > 0, `teachings.${k} bank required`);
    for (const t of bank) need(t && t.text && t.text.length > 8, `teachings.${k} lines must be substantial`);
  }
  return true;
}
