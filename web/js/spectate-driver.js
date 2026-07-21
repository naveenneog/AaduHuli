// Aadu Huli deterministic AI-vs-AI driver with exact ai:0 / ai:1 RNG accounting.
import { bestMove } from './logic.js';

function actionFromMove(move) {
  if (move.type === 'pass') return { type: 'pass' };
  if (move.type === 'place') return { type: 'place', to: move.to };
  if (move.type === 'move') return { type: 'move', from: move.from, to: move.to };
  if (move.type === 'jump') return { type: 'jump', from: move.from, to: move.to, over: move.over };
  throw new RangeError('unsupported Aadu Huli spectate move');
}

export function createAhSpectateDriver({ level = 2 } = {}) {
  if (!Number.isSafeInteger(level) || level < 1 || level > 3) throw new RangeError('AH spectate level must be 1..3');
  return Object.freeze({
    next({ state, rng }) {
      if (state.winner != null) return null;
      const side = state.turn;
      const stream = rng.stream(side === 'G' ? 'ai:0' : 'ai:1');
      const before = stream.draws;
      const move = bestMove(state, level, stream);
      const draws = stream.draws - before;
      if (!move) return { side, action: { type: 'pass' }, ...(draws ? { rngUses: [{ stream: stream.name, draws }] } : {}) };
      return {
        side,
        action: actionFromMove(move),
        ...(draws ? { rngUses: [{ stream: stream.name, draws }] } : {}),
      };
    },
  });
}
