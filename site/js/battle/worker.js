// Runs the battle off the main thread, so the opponent can think ahead
// without the animations stuttering.

import { Match, describe } from './engine.js';

let match = null;

const turn = () => ({ events: match.events(), request: match.request() });

const actions = {
  describe: ({ names }) => names.map(describe),
  start(options) {
    match = new Match(options);
    return { ...turn(), sprites: match.foeSprites(), foes: match.foeTeam.map((s) => s.species) };
  },
  choose({ choice }) {
    const error = match.choose(choice);
    return { error, ...turn() };
  },
};

onmessage = ({ data: { id, type, ...data } }) => {
  try {
    postMessage({ id, result: actions[type](data) });
  } catch (err) {
    postMessage({ id, failure: err.message });
    return;
  }
  // Use the time you spend choosing
  if (type !== 'describe') match.think();
};
