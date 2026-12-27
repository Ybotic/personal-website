// What each type looks like, and how each move is delivered.

// main / hot / deep colours, and the particle it is made of
export const LOOK = {
  Normal: { main: '#E9E4D4', hot: '#FFFFFF', deep: '#A7A08C', shape: 'star' },
  Fire: { main: '#FF7A1F', hot: '#FFE08A', deep: '#C21E08', shape: 'flame' },
  Water: { main: '#3FA0FF', hot: '#D8F3FF', deep: '#1557C4', shape: 'drop' },
  Electric: { main: '#FFD928', hot: '#FFFDE0', deep: '#E08A00', shape: 'spark' },
  Grass: { main: '#58C44A', hot: '#DDFFB0', deep: '#1E7A35', shape: 'leaf' },
  Ice: { main: '#8FE4FF', hot: '#FFFFFF', deep: '#3A9BD8', shape: 'shard' },
  Fighting: { main: '#FF6A3D', hot: '#FFE9D0', deep: '#A51D16', shape: 'star' },
  Poison: { main: '#B14CE0', hot: '#F0B8FF', deep: '#5C1C8A', shape: 'bubble' },
  Ground: { main: '#C98A4A', hot: '#F6DCA8', deep: '#6E3F17', shape: 'rock' },
  Flying: { main: '#A9C4FF', hot: '#FFFFFF', deep: '#5C7EE0', shape: 'slash' },
  Psychic: { main: '#FF5FA8', hot: '#FFE0F2', deep: '#A01D86', shape: 'glow' },
  Bug: { main: '#B5D629', hot: '#F6FFB8', deep: '#5C7A08', shape: 'glow' },
  Rock: { main: '#B89F5C', hot: '#F0E2B0', deep: '#5F4C1E', shape: 'rock' },
  Ghost: { main: '#7B5BE0', hot: '#D6C4FF', deep: '#22104E', shape: 'wisp' },
  Dragon: { main: '#5A62FF', hot: '#C8F0FF', deep: '#8A1FD0', shape: 'glow' },
  Dark: { main: '#6B4A94', hot: '#E3C7FF', deep: '#0E0818', shape: 'smoke' },
  Steel: { main: '#BFD3E6', hot: '#FFFFFF', deep: '#5E7690', shape: 'spark' },
  Fairy: { main: '#FF9BD6', hot: '#FFF3FB', deep: '#D8489E', shape: 'star' },
};
export const lookOf = (type) => LOOK[type] ?? LOOK.Normal;
export const earthy = (type) => type === 'Ground' || type === 'Rock';
export const matte = (type) => earthy(type) || type === 'Grass';

const DELIVERY = {
  rush: 'grassyglide',
  slam: 'highhorsepower woodhammer headlongrush wavecrash doubleedge ironhead bodypress',
  comet: 'flareblitz bravebird',
  slash: 'knockoff throatchop nightslash kowtowcleave leafblade sacredsword direclaw',
  clap: 'fakeout',
  flurry: 'closecombat dualwingbeat tripleaxel',
  spin: 'darkestlariat',
  phase: 'suckerpunch shadowsneak phantomforce',
  beam: 'hydropump dragonenergy',
  cannon: 'electroshot solarbeam overheat',
  chain: 'thunderbolt electroweb',
  orb: 'shadowball weatherball energyball',
  moon: 'moonblast',
  lob: 'sludgebomb pollenpuff gunkshot',
  volley: 'iciclespear bulletseed scaleshot psyshock dragondarts',
  sky: 'thunder',
  meteor: 'dracometeor rockslide eruption makeitrain',
  quake: 'earthquake bulldoze',
  spikes: 'stoneedge earthpower',
  wave: 'muddywater surf',
  gust: 'icywind blizzard heatwave',
  tornado: 'hurricane leafstorm',
  burst: 'discharge dazzlinggleam explosion',
  crush: 'psychic expandingforce lastrespects',
  shout: 'partingshot taunt snarl',
  song: 'perishsong',
  cheer: 'helpinghand followme coaching',
  powder: 'ragepowder',
};
const NAMED = Object.fromEntries(Object.entries(DELIVERY).flatMap(([style, ids]) => ids.split(' ').map((id) => [id, style])));
const KIND = new Set(['self', 'allies', 'adjacentAllyOrSelf', 'adjacentAlly', 'allyTeam']);

export function styleOf(m) {
  if (NAMED[m.id]) return NAMED[m.id];
  if (m.guards) return 'shield';
  if (m.category === 'Status') {
    if (m.powder) return 'powder';
    if (m.field) return 'field';
    if (m.heals) return 'heal';
    if (m.sound) return 'shout';
    return KIND.has(m.target) ? 'boost' : 'hex';
  }
  if (m.contact) return m.power >= 110 ? 'slam' : 'rush';
  if (m.sound) return 'shout';
  if (m.target === 'allAdjacent' || m.target === 'allAdjacentFoes') return { Water: 'wave', Ground: 'quake', Rock: 'meteor', Electric: 'burst', Fairy: 'burst' }[m.type] ?? 'gust';
  if (m.category === 'Physical') return earthy(m.type) ? 'spikes' : 'volley';
  if (m.type === 'Electric') return 'chain';
  if (m.type === 'Psychic') return 'crush';
  return m.power >= 85 && !['Ghost', 'Poison', 'Grass', 'Bug'].includes(m.type) ? 'beam' : 'orb';
}
