// My sets for the six Pokémon in the sidebar, keyed by the name shown there.
// Together they are one legal team in the current format (format/ruleset.js):
// six different species, six different items, 66 Stat Points each.
// Stat Points are written HP/Atk/Def/SpA/SpD/Spe.

const set = (species, item, ability, nature, points, moves, more = {}) => {
  const [hp, atk, def, spa, spd, spe] = points.split('/').map(Number);
  return { name: species, species, item, ability, nature, moves, level: 50, gender: '', shiny: false, evs: { hp, atk, def, spa, spd, spe }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, ...more };
};

export const SETS = {
  // Enters as Gengar and Mega Evolves mid-battle, as in the games
  'Mega Gengar': set('Gengar', 'Gengarite', 'Cursed Body', 'Timid', '2/0/0/32/0/32', ['Shadow Ball', 'Sludge Bomb', 'Icy Wind', 'Protect']),
  Archaludon: set('Archaludon', 'Leftovers', 'Stamina', 'Calm', '32/0/1/1/21/11', ['Electro Shot', 'Flash Cannon', 'Dragon Pulse', 'Protect']),
  Vivillon: set('Vivillon-Fancy', 'Focus Sash', 'Compound Eyes', 'Timid', '2/0/0/32/0/32', ['Hurricane', 'Sleep Powder', 'Pollen Puff', 'Rage Powder'], {
    name: 'Vivillon',
    note: 'The official list has Vivillon only in its Fancy Pattern, so that is the pattern it battles in. Patterns are purely cosmetic.',
  }),
  Incineroar: set('Incineroar', 'Sitrus Berry', 'Intimidate', 'Careful', '32/0/6/0/3/25', ['Fake Out', 'Flare Blitz', 'Throat Chop', 'Parting Shot']),
  Rillaboom: set('Rillaboom', 'Miracle Seed', 'Grassy Surge', 'Adamant', '24/32/0/0/4/6', ['Fake Out', 'Grassy Glide', 'Wood Hammer', 'U-turn']),
  Politoed: set('Politoed', 'Mystic Water', 'Drizzle', 'Modest', '7/0/0/32/0/27', ['Muddy Water', 'Ice Beam', 'Helping Hand', 'Protect']),
};
