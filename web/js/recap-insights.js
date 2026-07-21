// Aadu Huli deterministic recap candidates. Facts only; no search or locale-dependent decisions.
import { legalMoves } from './logic.js';

export const AH_RECAP_KEYS = Object.freeze({
  openLanding: 'ah.recap.open-landing',
  captureSwing: 'ah.recap.capture.swing',
  captureFinal: 'ah.recap.capture.final',
  tigersNarrowed: 'ah.recap.tigers.narrowed',
  tigersNearlyTrapped: 'ah.recap.tigers.nearly-trapped',
  tigersTrappedWin: 'ah.recap.tigers.trapped-win',
});

const moveKey = (move) => `${move.type}:${move.from ?? ''}:${move.over ?? ''}:${move.to ?? ''}`;
const moveFocus = (action) => [action.over, action.to].filter((value) => Number.isSafeInteger(value));

export function analyzeAhTransition({ before, after, entry, next }, context) {
  const candidates = [];
  const action = entry.action;

  if (action?.type === 'jump') {
    const terminal = after.winner === 'T';
    candidates.push({
      kind: terminal ? 'capture-final' : 'capture-swing',
      score: terminal ? 1000 : 90 + 20 * after.goatsCaptured,
      sentenceKey: terminal ? AH_RECAP_KEYS.captureFinal : AH_RECAP_KEYS.captureSwing,
      params: { captured: after.goatsCaptured, goal: after.captureGoal },
      focus: moveFocus(action),
      terminal,
    });
  }

  if (entry.side !== 'G' || !context.budget.consume(2)) return candidates;
  const beforeTigerMoves = legalMoves(before, 'T');
  const afterTigerMoves = legalMoves(after, 'T');
  const mobilityDrop = beforeTigerMoves.length - afterTigerMoves.length;

  if (after.winner === 'G') {
    candidates.push({
      kind: 'tigers-trapped-win',
      score: 1000,
      sentenceKey: AH_RECAP_KEYS.tigersTrappedWin,
      params: {},
      focus: moveFocus(action),
      terminal: true,
    });
  } else if (mobilityDrop > 0) {
    const nearly = afterTigerMoves.length <= 2;
    candidates.push({
      kind: nearly ? 'tigers-nearly-trapped' : 'tiger-mobility-drop',
      score: (nearly ? 160 : 60) + 15 * mobilityDrop,
      sentenceKey: nearly ? AH_RECAP_KEYS.tigersNearlyTrapped : AH_RECAP_KEYS.tigersNarrowed,
      params: { before: beforeTigerMoves.length, after: afterTigerMoves.length },
      focus: moveFocus(action),
    });
  }

  if (next?.entry?.action?.type === 'jump' && next.entry.side === 'T') {
    const beforeJumps = new Set(beforeTigerMoves.filter((move) => move.type === 'jump').map(moveKey));
    const afterJumps = afterTigerMoves.filter((move) => move.type === 'jump');
    const newlyAvailable = afterJumps.filter((move) => !beforeJumps.has(moveKey(move))).length;
    const jump = next.entry.action;
    candidates.push({
      kind: 'open-landing',
      score: 70 + 12 * newlyAvailable,
      sentenceKey: AH_RECAP_KEYS.openLanding,
      params: {},
      focus: moveFocus(jump),
      coexistsWithTerminal: next.after?.winner === 'T',
    });
  }

  return candidates;
}

export const analyzeTransition = analyzeAhTransition;
