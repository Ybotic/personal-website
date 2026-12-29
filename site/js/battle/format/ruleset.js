// The battle format, in one place. To move to a new regulation, update this
// file and rebuild the lists beside it (scripts/build-battle-data.mjs).
// Nothing else in the game knows which regulation it is playing.

import { POKEMON, ITEMS } from './legal.js';

export const RULESET = {
  id: 'M-D',
  name: 'Regulation Set M-D',
  game: 'Pokémon Champions',
  from: '2026-12-02T02:00:00Z',
  until: '2027-03-03T01:59:59Z',
  sources: {
    rules: 'https://news.pokemon-home.com/en/page/878.html',
    pokemon: 'https://web-view.app.pokemonchampions.jp/battle/pages/events/rs179440087330payxlf/en/pokemon.html',
    items: 'https://web-view.app.pokemonchampions.jp/battle/pages/events/rs179440087330payxlf/en/item.html',
  },

  pokemon: new Set(POKEMON), // species and forms, exactly as listed
  items: new Set(ITEMS),

  level: 50,               // everyone battles at 50
  team: 6,                 // both trainers see each other's six first
  bring: 4,                // Double Battles: choose 4 of your 6
  active: 2,
  moves: 4,
  statPoints: { total: 66, each: 32 }, // Champions' replacement for EVs; IVs are always 31
  uniqueSpecies: true,     // no two with the same Pokédex number
  uniqueItems: true,       // "Duplicate held items are not allowed."
  megasPerBattle: 1,       // "You can use Mega Evolution only one time per battle."

  // Pokémon Showdown's implementation. The mod supplies Champions' stats, moves
  // and abilities; the rules check that each set is obtainable in the game.
  engine: {
    mod: 'champions',
    battle: ['Obtainable', 'Species Clause', 'Item Clause = 1', 'Adjust Level = 50', 'HP Percentage Mod', 'Max Team Size = 4'],
    legality: ['Obtainable', 'Species Clause', 'Nickname Clause', 'Item Clause = 1', 'Adjust Level = 50', 'Min Team Size = 4', 'Max Team Size = 6'],
    banlist: ['Mythical', 'Restricted Legendary'],
  },
};
