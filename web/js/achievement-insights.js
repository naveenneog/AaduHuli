// Aadu Huli achievement evidence derived only from the canonical completed action log.
import { derive } from './action-log.js';
import { legalMoves } from './logic.js';

function collect(log, adapter) {
  if (!adapter || typeof adapter.apply !== 'function') {
    throw new TypeError('Aadu Huli achievement evaluators require an action-log adapter');
  }
  const replayed = derive(log, adapter, 0);
  let state = replayed.state;
  let captures = 0;
  for (const entry of log.actions) {
    const before = state;
    state = adapter.apply(state, entry, replayed.rng);
    captures += Math.max(0, state.goatsCaptured - before.goatsCaptured);
  }
  return {
    captures,
    goatImmobilizationWin: state.winner === 'G' && legalMoves(state, 'T').length === 0 ? 1 : 0,
    tigerCaptureGoalWin: state.winner === 'T' && state.goatsCaptured >= state.captureGoal ? 1 : 0,
    capturelessGoatWin: state.winner === 'G' && state.goatsCaptured === 0 ? 1 : 0,
  };
}

export function createAhAchievementEvaluators({ adapter } = {}) {
  const stats = (log) => collect(log, adapter);
  return Object.freeze({
    'ah.capture-count': ({ log }) => stats(log).captures,
    'ah.goat-immobilization-win': ({ log }) => stats(log).goatImmobilizationWin,
    'ah.tiger-capture-goal-win': ({ log }) => stats(log).tigerCaptureGoalWin,
    'ah.captureless-goat-win': ({ log }) => stats(log).capturelessGoatWin,
  });
}
