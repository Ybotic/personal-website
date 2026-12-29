// solid: behind white text. bright: light and particles.
export const TYPES = {
  Normal: ['#5F6072', '#E7E5DC'], Fire: ['#C2410C', '#FF8A3D'], Water: ['#1D5FD1', '#5CB3FF'], Electric: ['#946200', '#FFE14D'],
  Grass: ['#15803D', '#7BE07B'], Ice: ['#0B7285', '#A5F0FF'], Fighting: ['#B42318', '#FF7A59'], Poison: ['#7E22CE', '#CF7BFF'],
  Ground: ['#8A4B14', '#E0A766'], Flying: ['#4A63BD', '#C3D4FF'], Psychic: ['#BE185D', '#FF86C2'], Bug: ['#57700B', '#CDEB4B'],
  Rock: ['#75601C', '#D9C07A'], Ghost: ['#5B3F8C', '#A78BFA'], Dragon: ['#4338CA', '#8B8CFF'], Dark: ['#3B3642', '#9A86B8'],
  Steel: ['#47617A', '#D5E6F5'], Fairy: ['#B0307A', '#FFB3E3'], Stellar: ['#4338CA', '#FFFFFF'], '???': ['#5F6072', '#FFFFFF'],
};
export const solid = (type) => (TYPES[type] ?? TYPES.Normal)[0];
export const bright = (type) => (TYPES[type] ?? TYPES.Normal)[1];
export const chip = (type) => `<span class="type" style="--type:${solid(type)};--bright:${bright(type)}">${type}</span>`;
