// Small synthesised effects, plus each Pokémon's cry from Pokémon Showdown.

let ctx = null;
let out = null;
let muted = false;
try { muted = localStorage.getItem('fight-muted') === '1'; } catch {}

export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  try { localStorage.setItem('fight-muted', value ? '1' : '0'); } catch {}
  if (out) out.gain.value = value ? 0 : 0.35;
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

export function cry(id, rate = 1) {
  if (muted) return;
  const audio = new Audio(`https://play.pokemonshowdown.com/audio/cries/${id.replace(/-mega.*/, '-mega')}.mp3`);
  audio.volume = 0.22;
  audio.playbackRate = rate;
  audio.play().catch(() => {}); // a missing cry is not worth interrupting for
}
