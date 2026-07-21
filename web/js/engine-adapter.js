import { applyMove, legalMoves, newGame, validateAaduRuleset } from './logic.js';
import { createRngSuite } from './rng.js';
import { hashState } from './state-hash.js';

export const ENGINE = Object.freeze({ version: 'ah-engine-v1' });
export const RULESET = Object.freeze({ id: 'ah.base', version: 1 });

const sameMove = (left, right) => left.type === right.type
  && left.to === right.to
  && (left.from ?? null) === (right.from ?? null)
  && (left.over ?? null) === (right.over ?? null);

export function toAction(move) {
  if (!move || typeof move !== 'object') throw new TypeError('Aadu Huli action must be a move object');
  if (move.type === 'pass') return { type: 'pass' };
  if (move.type === 'place') return { type: 'place', to: move.to };
  if (move.type === 'move') return { type: 'move', from: move.from, to: move.to };
  if (move.type === 'jump') return { type: 'jump', from: move.from, to: move.to, over: move.over };
  throw new RangeError(`Unsupported Aadu Huli action type: ${move.type}`);
}

export function validateReplayAction(action) {
  if (!action || typeof action !== 'object' || Array.isArray(action)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(action))) {
    throw new TypeError('Aadu Huli replay action must be a plain object');
  }
  const fields = {
    pass: ['type'],
    place: ['type', 'to'],
    move: ['type', 'from', 'to'],
    jump: ['type', 'from', 'to', 'over'],
  }[action.type];
  if (!fields || Object.keys(action).length !== fields.length
    || fields.some((field) => !Object.hasOwn(action, field))) {
    throw new TypeError('Aadu Huli replay action has invalid fields');
  }
  for (const field of fields) {
    if (field !== 'type' && (!Number.isSafeInteger(action[field]) || action[field] < 0 || action[field] > 255)) {
      throw new TypeError(`Aadu Huli replay action ${field} is invalid`);
    }
  }
  return true;
}

export const validateReplaySide = (side) => side === 'G' || side === 'T';

export function canonicalState(state) {
  return {
    rows: state.board.rows,
    cells: state.cells,
    phase: state.phase,
    turn: state.turn,
    goatsToPlace: state.goatsToPlace,
    goatsCaptured: state.goatsCaptured,
    captureGoal: state.captureGoal,
    winner: state.winner,
  };
}

function advanceRng(rng, uses = []) {
  for (const use of uses) {
    if (!use || typeof use.stream !== 'string' || !Number.isSafeInteger(use.draws) || use.draws < 0) {
      throw new TypeError('rngUses entries must be { stream, draws } with non-negative draws');
    }
    const stream = rng.stream(use.stream);
    for (let draw = 0; draw < use.draws; draw += 1) stream.nextU32();
  }
}

export function createEngineAdapter({ setupOptions = {}, ruleset = null } = {}) {
  const activeRuleset = ruleset ? validateAaduRuleset(ruleset) : null;
  const rulesetReference = activeRuleset
    ? Object.freeze({ id: activeRuleset.id, version: activeRuleset.version })
    : RULESET;
  const newState = (options = {}) => newGame({
    ...setupOptions,
    ...options,
    ...(activeRuleset ? { ruleset: activeRuleset } : {}),
  });
  const applyLive = (state, action) => {
    const move = toAction(action);
    if (move.type === 'pass') {
      if (state.winner || legalMoves(state).length) throw new RangeError('Illegal Aadu Huli pass');
      return { ...state, turn: state.turn === 'G' ? 'T' : 'G', event: { type: 'pass', side: state.turn } };
    }
    const legal = legalMoves(state).find((candidate) => sameMove(candidate, move));
    if (!legal) throw new RangeError(`Illegal Aadu Huli action: ${JSON.stringify(move)}`);
    return applyMove(state, legal);
  };
  const adapter = {
    newState,
    applyLive,
    ruleset: rulesetReference,
    setup(log = {}) {
      if (log.ruleset && (log.ruleset.id !== rulesetReference.id
        || log.ruleset.version !== rulesetReference.version)) {
        throw new RangeError(`Aadu ruleset mismatch: expected ${rulesetReference.id}@${rulesetReference.version}`);
      }
      const options = log.setup?.options || log.setup || setupOptions;
      return {
        state: newState(options),
        rng: createRngSuite({
          algorithm: log.rng?.algorithm === 'migrated' ? undefined : log.rng?.algorithm,
          seed: log.rng?.seed ?? 0,
        }),
      };
    },
    apply(state, entry, rng) {
      advanceRng(rng, entry.rngUses);
      return applyLive(state, entry.action);
    },
    restore(log, saved) {
      const rows = saved.state.board?.rows ?? saved.state.rows ?? setupOptions.rows;
      const base = newState({ ...setupOptions, rows, captureGoal: saved.state.captureGoal });
      const state = {
        ...base,
        ...saved.state,
        board: base.board,
        cells: saved.state.cells.slice(),
        rules: base.rules,
        event: null,
      };
      const rng = createRngSuite({
        algorithm: log.rng.algorithm === 'migrated' ? undefined : log.rng.algorithm,
        seed: log.rng.seed,
      });
      if (saved.rngState) rng.restore(saved.rngState);
      return { state, rng };
    },
    hash: (state) => hashState(canonicalState(state)),
  };
  return Object.freeze(adapter);
}
