// Battle sets for the six Pokémon in the sidebar, keyed by the name shown there.
// Levels follow Pokémon Showdown's random doubles, where stronger species get
// lower levels, so any four of these are a fair match for a random team.
// A Pokémon added to the sidebar without a set here gets a random one.

export const SETS = {
  'Mega Gengar': {
    // Starts as Gengar and Mega Evolves mid-battle, as in the games
    species: 'Gengar', item: 'Gengarite', ability: 'Cursed Body', level: 80,
    moves: ['Shadow Ball', 'Sludge Bomb', 'Icy Wind', 'Protect'],
  },
  Archaludon: {
    species: 'Archaludon', item: 'Leftovers', ability: 'Stamina', level: 77,
    moves: ['Electro Shot', 'Flash Cannon', 'Dragon Pulse', 'Protect'],
  },
  Vivillon: {
    species: 'Vivillon', item: 'Focus Sash', ability: 'Compound Eyes', level: 88,
    moves: ['Hurricane', 'Sleep Powder', 'Pollen Puff', 'Rage Powder'],
  },
  Incineroar: {
    species: 'Incineroar', item: 'Sitrus Berry', ability: 'Intimidate', level: 78,
    moves: ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot'],
  },
  Rillaboom: {
    species: 'Rillaboom', item: 'Miracle Seed', ability: 'Grassy Surge', level: 81,
    moves: ['Fake Out', 'Grassy Glide', 'Wood Hammer', 'U-turn'],
  },
  Politoed: {
    species: 'Politoed', item: 'Sitrus Berry', ability: 'Drizzle', level: 83,
    moves: ['Muddy Water', 'Ice Beam', 'Helping Hand', 'Protect'],
  },
};
