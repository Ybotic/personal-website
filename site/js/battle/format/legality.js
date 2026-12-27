// Is this Pokémon, or this team, allowed? Two checks must both agree:
//   1. the official lists of eligible Pokémon and held items (legal.js)
//   2. Pokémon Showdown's team validator with Champions data: abilities,
//      moves, Stat Points, Mega Stones and the team clauses
// Returns a list of problems in plain English; an empty list means legal.

import { Dex, TeamValidator, toID, champions } from '../../../vendor/showdown.min.js';
import { RULESET } from './ruleset.js';

export const dex = Dex.mod(RULESET.engine.mod, champions);
export const BATTLE_FORMAT = 'gen9portfoliobattle';

Dex.formats.extend([
  { section: 'Portfolio' },
  { name: '[Gen 9] Portfolio Battle', mod: RULESET.engine.mod, gameType: 'doubles', ruleset: RULESET.engine.battle },
  { name: '[Gen 9] Portfolio Legality', mod: RULESET.engine.mod, gameType: 'doubles', ruleset: RULESET.engine.legality, banlist: RULESET.engine.banlist },
]);
const validator = new TeamValidator(Dex.formats.get('gen9portfoliolegality'));

// Just the species: can it take part at all?
export function speciesProblem(name) {
  const species = dex.species.get(name);
  if (!species.exists) return `${name} isn’t a Pokémon this game knows.`;
  if (RULESET.pokemon.has(species.id)) return null;
  const forms = [...RULESET.pokemon].map((id) => dex.species.get(id)).filter((s) => s.num === species.num);
  if (forms.length) return `${species.name} isn’t eligible in ${RULESET.name}. Only ${forms.map((f) => f.name).join(' and ')} is.`;
  return `${species.name} isn’t on the official list of eligible Pokémon for ${RULESET.name}.`;
}

export function setProblems(set) {
  const problems = [];
  const species = speciesProblem(set.species);
  if (species) problems.push(species);
  if (set.item && !RULESET.items.has(toID(set.item))) problems.push(`${set.item} isn’t an eligible held item in ${RULESET.name}.`);
  if (set.level !== RULESET.level) problems.push(`Everyone battles at level ${RULESET.level}.`);
  if (set.moves.length > RULESET.moves) problems.push(`A Pokémon can know ${RULESET.moves} moves.`);
  const points = Object.values(set.evs);
  if (points.some((n) => n > RULESET.statPoints.each)) problems.push(`No stat can have more than ${RULESET.statPoints.each} Stat Points.`);
  if (points.reduce((a, b) => a + b, 0) > RULESET.statPoints.total) problems.push(`${set.species} has more than ${RULESET.statPoints.total} Stat Points.`);
  if (!problems.length) problems.push(...(validator.validateSet(structuredClone(set), {}) ?? []));
  return problems;
}

export function teamProblems(team) {
  const problems = team.flatMap(setProblems);
  if (RULESET.uniqueSpecies && new Set(team.map((s) => dex.species.get(s.species).num)).size < team.length) problems.push('Two Pokémon share a species.');
  const items = team.map((s) => toID(s.item)).filter(Boolean);
  if (RULESET.uniqueItems && new Set(items).size < items.length) problems.push('Two Pokémon hold the same item.');
  if (!problems.length) problems.push(...(validator.validateTeam(structuredClone(team)) ?? []));
  return problems;
}
