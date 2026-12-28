// Small synthesised effects, plus each Pokémon's cry and the battle music
// from Pokémon Showdown.

let ctx = null;
let out = null;
let muted = false;
try { muted = localStorage.getItem('fight-muted') === '1'; } catch {}

export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  try { localStorage.setItem('fight-muted', value ? '1' : '0'); } catch {}
  if (out) out.gain.value = value ? 0 : 0.35;
  if (theme) theme.muted = value;
}

// Browsers only allow sound after a click, so call this from one
export function wake() {
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.35;
    out.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(type, from, to, length, level = 0.5, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + length);
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + length);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + length);
}

function hiss(filter, from, to, length, level = 0.5, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + length);
  const g = ctx.createGain();
  g.gain.setValueAtTime(level, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + length);
  s.connect(f).connect(g).connect(out);
  s.start(t);
}

export const play = {
  select: () => tone('triangle', 660, 880, 0.09, 0.35),
  back: () => tone('triangle', 520, 330, 0.1, 0.3),
  confirm: () => { tone('triangle', 660, 660, 0.1, 0.4); tone('triangle', 990, 990, 0.18, 0.4, 0.08); },
  slam: () => { tone('sine', 150, 40, 0.4, 1); hiss('lowpass', 3000, 200, 0.25, 0.7); },
  whoosh: () => hiss('bandpass', 300, 2600, 0.35, 0.5),
  ball: () => { tone('sine', 1200, 300, 0.12, 0.4); hiss('highpass', 2500, 6000, 0.3, 0.35, 0.05); },
  charge: () => { tone('sawtooth', 110, 660, 0.45, 0.16); },
  beam: () => { tone('sawtooth', 520, 140, 0.55, 0.22); hiss('bandpass', 1800, 500, 0.5, 0.4); },
  zap: () => { tone('square', 1400, 90, 0.25, 0.22); hiss('highpass', 4000, 1500, 0.3, 0.6); },
  quake: () => { tone('sine', 70, 28, 0.8, 1); hiss('lowpass', 500, 80, 0.8, 1); },
  buff: () => [440, 554, 659, 880].forEach((f, i) => tone('triangle', f, f * 1.02, 0.16, 0.25, i * 0.06)),
  debuff: () => [660, 554, 440, 330].forEach((f, i) => tone('triangle', f, f * 0.96, 0.16, 0.25, i * 0.06)),
  heal: () => [523, 659, 784, 1047].forEach((f, i) => tone('sine', f, f, 0.28, 0.28, i * 0.08)),
  guard: () => { tone('sine', 900, 1300, 0.4, 0.3); tone('sine', 1350, 1800, 0.4, 0.18, 0.05); },
  status: () => tone('sawtooth', 300, 120, 0.35, 0.2),
  hit(power, effect) {
    tone('sine', 200 + power * 60, 45, 0.2 + power * 0.2, 0.7 + power * 0.5);
    hiss('lowpass', effect > 1 ? 7000 : 2200, 200, 0.18 + power * 0.25, effect > 1 ? 1 : 0.6);
    if (effect > 1) tone('square', 330, 90, 0.18, 0.2, 0.03);
  },
  faint: () => tone('sawtooth', 420, 50, 0.8, 0.28),
  win: () => [523, 523, 523, 698, 880, 784, 880, 1047].forEach((f, i) => tone('triangle', f, f, i > 6 ? 0.9 : 0.2, 0.4, [0, 0.13, 0.26, 0.4, 0.62, 0.8, 0.95, 1.1][i])),
  lose: () => [440, 415, 392, 330, 262].forEach((f, i) => tone('triangle', f, f * 0.98, 0.5, 0.3, i * 0.28)),
};

// Cries are filed by species: regional and other forms share one
export function cry({ id, base = id }, rate = 1) {
  if (muted) return null;
  const key = (/mega[xyz]?$/.test(id) ? id.replace(/mega([xyz]?)$/, '-mega$1') : base.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const audio = new Audio(`https://play.pokemonshowdown.com/audio/cries/${key}.mp3`);
  audio.volume = 0.2;
  audio.playbackRate = rate;
  audio.play().catch(() => {}); // a missing cry is not worth interrupting for
  return audio;
}

// The cry of whoever the pointer rests on: only one at a time, and none for
// those it merely passes over. Without a species, drops a cry yet to start.
let resting = 0;
let voice = null;
export function peek(species) {
  clearTimeout(resting);
  if (!species) return;
  resting = setTimeout(() => {
    fadeOut(voice, 80);
    voice = cry(species);
  }, 140);
}

function fadeOut(audio, ms) {
  if (!audio) return;
  const step = audio.volume / 8;
  const timer = setInterval(() => {
    if (audio.volume > step) audio.volume -= step;
    else { audio.pause(); clearInterval(timer); }
  }, ms / 8);
}

/* ---------- Battle music ---------- */

// File, then the seconds where its loop starts and ends
const THEMES = [
  ['hgss-kanto-trainer', 13.003, 94.656], // HeartGold & SoulSilver: Kanto trainer
  ['dpp-rival', 13.888, 66.352],          // Diamond, Pearl & Platinum: rival
  ['oras-trainer', 13.579, 91.548],       // Omega Ruby & Alpha Sapphire: trainer
];
let theme = null;
let played = null;

// A random theme for as long as the battle lasts, never the same twice in a row
export function music(on) {
  fadeOut(theme, 600);
  theme = null;
  if (!on) return;
  const choices = THEMES.filter((t) => t !== played);
  played = choices[Math.floor(Math.random() * choices.length)];
  const [file, start, end] = played;
  const audio = theme = new Audio(`https://play.pokemonshowdown.com/audio/${file}.mp3`);
  audio.volume = 0.18;
  audio.muted = muted;
  audio.ontimeupdate = () => { if (audio.currentTime >= end) audio.currentTime -= end - start; };
  audio.play().catch(() => {}); // the battle goes on without it
}

/* ---------- The crowd ---------- */

let murmur = null;

// A low hum of voices for as long as the arena is open
export function ambience(on) {
  if (!ctx) return;
  if (!on) {
    murmur?.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    const old = murmur?.source;
    murmur = null;
    setTimeout(() => old?.stop(), 1500);
    return;
  }
  if (murmur) return;
  const buffer = ctx.createBuffer(2, ctx.sampleRate * 6, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buffer.getChannelData(c);
    let low = 0;
    for (let i = 0; i < d.length; i++) {
      low += (Math.random() * 2 - 1 - low) * 0.06;
      // Many slow swells make it sound like voices, not wind; whole cycles loop cleanly
      const t = i / d.length * Math.PI * 2;
      d[i] = low * (0.62 + 0.16 * Math.sin(t * 5 + c) + 0.12 * Math.sin(t * 13 + 2) + 0.1 * Math.sin(t * 29 + c * 2));
    }
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 520;
  filter.Q.value = 0.5;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(0.4, ctx.currentTime, 1.2);
  source.connect(filter).connect(gain).connect(out);
  source.start();
  murmur = { source, gain, filter };
}

// The crowd reacts: amount 0..1
export function roar(amount) {
  if (!murmur || muted) return;
  const t = ctx.currentTime;
  murmur.gain.gain.cancelScheduledValues(t);
  murmur.gain.gain.setTargetAtTime(0.4 + amount * 1.7, t, 0.08);
  murmur.gain.gain.setTargetAtTime(0.4, t + 0.35 + amount * 0.6, 0.6);
  murmur.filter.frequency.setTargetAtTime(520 + amount * 620, t, 0.1);
  murmur.filter.frequency.setTargetAtTime(520, t + 0.5, 0.7);
}
