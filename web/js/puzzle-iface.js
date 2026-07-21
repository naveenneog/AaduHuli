import { legalMoves } from './logic.js';
import { createEngineAdapter } from './engine-adapter.js';

export function makeAhPuzzleIface({ ruleset } = {}) {
  const engine = createEngineAdapter({ ruleset });
  return Object.freeze({
    engine,
    legalActions: (state) => legalMoves(state),
    apply: (state, action) => engine.applyLive(state, action),
    hash: (state) => engine.hash(state),
    isTerminal: (state) => state.winner !== null,
  });
}

export const createPuzzleIface = makeAhPuzzleIface;
