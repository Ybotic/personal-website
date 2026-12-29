// Runs the battle off the main thread, so the opponent can think ahead
// without the animations stuttering.

import { Match, alternatives, describe, scout } from './engine.js';
import { RULESET } from './format/ruleset.js';

let match = null;

const turn = () => ({ events: match.events(), request: match.request() });

const actions = {
  describe: ({ names }) => ({ mons: names.map(describe), ruleset: { id: RULESET.id, name: RULESET.name, game: RULESET.game, bring: RULESET.bring, points: RULESET.statPoints.total, until: RULESET.until, source: RULESET.sources.rules } }),
  alternatives: ({ names }) => alternatives(names).map(describe),
  scout: ({ avoid }) => scout(avoid),
  start(options) {
    match = new Match(options);
    return { ...turn(), sprites: match.foeSprites(), foes: match.foes() };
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
  if (type === 'start' || type === 'choose') match.think();
};
