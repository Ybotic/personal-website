// The site's own sounds: soft little plucks, synthesised so there is nothing
// to download. (The battle and the domain have their own.)

let on = true;
try { on = localStorage.getItem('sound') !== 'off'; } catch {}

export const soundOn = () => on;
export function setSound(value) {
  on = value;
  try { localStorage.setItem('sound', value ? 'on' : 'off'); } catch {}
}

const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51]; // C major pentatonic: any order sounds fine
const TILES = [...SCALE.slice(0, 7), 698.46]; // one each, in the order of index.html; the last, Say hi, is an F5
const VOLUME = 0.16;

let ctx = null;
let out = null;

// Browsers only allow sound once the visitor has pressed something
function ready() {
  if (!on || navigator.userActivation?.hasBeenActive === false) return false;
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = VOLUME;
    out.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return true;
}

function tone(from, to, length, level, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + length * 0.6);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + length);
}

// Like a kalimba: a round note with a short, bright tick on top
function pluck(note, level = 1, delay = 0) {
  tone(note, note, 0.42, level, delay);
  tone(note * 4, note * 4, 0.07, level * 0.18, delay);
}

const SOUNDS = {
  tile: (i) => pluck(TILES[i % TILES.length]),
  lift: () => tone(260, 520, 0.12, 0.8),
  swap: () => pluck(SCALE[Math.floor(Math.random() * 5)], 0.4),
  drop: () => { tone(420, 170, 0.14, 1); pluck(SCALE[0], 0.35, 0.05); },
  shuffle: () => { for (let i = 0; i < 7; i++) pluck(SCALE[Math.floor(Math.random() * SCALE.length)], 0.5, i * 0.05); },
  theme: (dark) => (dark ? [4, 2, 0] : [0, 2, 4]).forEach((n, i) => pluck(SCALE[n], 0.7, i * 0.08)),
  open: () => { pluck(SCALE[2], 0.7); pluck(SCALE[4], 0.7, 0.07); },
  close: () => { pluck(SCALE[4], 0.7); pluck(SCALE[2], 0.7, 0.07); },
};

export const sounds = Object.fromEntries(
  Object.entries(SOUNDS).map(([name, play]) => [name, (...args) => { if (ready()) play(...args); }])
);
