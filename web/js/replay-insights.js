// Aadu Huli per-move replay narration. One finite content-ID descriptor per action.

export const AH_REPLAY_KEYS = Object.freeze({
  goatPlace: 'ah.replay.goat.place',
  goatMove: 'ah.replay.goat.move',
  tigerMove: 'ah.replay.tiger.move',
  tigerCapture: 'ah.replay.tiger.capture',
  pass: 'ah.replay.turn.pass',
});

const focus = (action) => [action.from, action.over, action.to]
  .filter((value) => Number.isSafeInteger(value));

export function describeAhTransition({ after, entry }) {
  const action = entry.action;
  if (action.type === 'place') {
    return { key: AH_REPLAY_KEYS.goatPlace, params: { to: action.to }, focus: focus(action) };
  }
  if (action.type === 'jump') {
    return {
      key: AH_REPLAY_KEYS.tigerCapture,
      params: { captured: after.goatsCaptured, goal: after.captureGoal },
      focus: focus(action),
    };
  }
  if (action.type === 'move') {
    return {
      key: entry.side === 'G' ? AH_REPLAY_KEYS.goatMove : AH_REPLAY_KEYS.tigerMove,
      params: { from: action.from, to: action.to },
      focus: focus(action),
    };
  }
  if (action.type === 'pass') return { key: AH_REPLAY_KEYS.pass, params: {}, focus: [] };
  return null;
}

export const describeTransition = describeAhTransition;

