// The domain's sound, synthesised live with Web Audio: no audio files needed.
// To use a recording of your own for the activation, set data-audio on the
// widget in index.html; it then replaces the spoken line.

const LOUDNESS = 0.5; // leaves headroom for the detonation

export class Sound {
  constructor(clipUrl) {
    const ctx = this.ctx = new AudioContext();
    this.clipUrl = clipUrl;
    this.muted = false;
    this.live = new Set(); // things to stop when the domain closes

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    this.volume = ctx.createGain();
    this.volume.gain.value = LOUDNESS;
    this.out = ctx.createGain();
    this.out.connect(limiter).connect(this.volume).connect(ctx.destination);

    // A huge, dark hall
    const hall = ctx.createConvolver();
    const seconds = 4.5;
    const buffer = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        low += (Math.random() * 2 - 1 - low) * (0.65 - 0.55 * t); // the tail gets duller
        d[i] = low * (1 - t) ** 3.2;
      }
    }
    hall.buffer = buffer;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.5;
    this.wet.connect(hall).connect(this.out);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;

    if (clipUrl) {
      this.clip = fetch(clipUrl)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${clipUrl}: ${r.status}`))))
        .then((data) => ctx.decodeAudioData(data))
        .catch((err) => { console.warn('Domain audio clip not loaded:', err.message); return null; });
    }
    speechSynthesis?.getVoices(); // starts loading the list
  }

  get now() { return this.ctx.currentTime; }

  setMuted(muted) {
    this.muted = muted;
    this.volume.gain.setTargetAtTime(muted ? 0 : LOUDNESS, this.now, 0.03);
    if (muted) speechSynthesis?.cancel();
  }

  // A gain node with an envelope: points are [seconds from now, level]
  shape(points, { wet = 0.5, pan = 0, dry = 1 } = {}) {
    const { ctx } = this;
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.gain.setValueAtTime(0.0001, this.now);
    for (const [t, level] of points) g.gain.linearRampToValueAtTime(Math.max(level, 0.0001), this.now + t);
    g.connect(p);
    if (dry) { const d = ctx.createGain(); d.gain.value = dry; p.connect(d).connect(this.out); }
    if (wet) { const w = ctx.createGain(); w.gain.value = wet; p.connect(w).connect(this.wet); }
    return g;
  }

  tone(type, from, to, length, points, options = {}) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, this.now);
    o.frequency.exponentialRampToValueAtTime(to, this.now + (options.glide ?? length));
    o.connect(this.shape(points, options));
    o.start();
    o.stop(this.now + length);
    this.track(o);
    return o;
  }

  hiss(filter, from, to, length, points, options = {}) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.Q.value = options.q ?? 1;
    f.frequency.setValueAtTime(from, this.now);
    f.frequency.exponentialRampToValueAtTime(to, this.now + length);
    s.connect(f).connect(this.shape(points, options));
    s.start(this.now, Math.random() * 2);
    s.stop(this.now + length);
    this.track(s);
  }

  track(node) {
    this.live.add(node);
    node.onended = () => this.live.delete(node);
  }

  // Cut everything that is still sounding, leaving the hall to ring out
  hush(fade = 0.05) {
    const old = this.out.gain;
    old.cancelScheduledValues(this.now);
    old.setTargetAtTime(0, this.now, fade / 3);
    const nodes = [...this.live];
    this.live.clear();
    setTimeout(() => {
      nodes.forEach((n) => { try { n.stop(); } catch {} });
      old.cancelScheduledValues(this.now);
      old.setValueAtTime(1, this.now);
    }, fade * 1000 + 20);
  }

  /* ---------- Moments ---------- */

  cast(length) {
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const L = length;
    this.tone('sine', 34, 62, L, [[0.3, 0.5], [L - 0.05, 0.75], [L, 0]], { wet: 0.2 });
    this.tone('sawtooth', 41, 164, L, [[L * 0.5, 0.03], [L - 0.05, 0.12], [L, 0]], { wet: 0.5 });
    this.tone('sawtooth', 41.6, 247, L, [[L * 0.5, 0.02], [L - 0.05, 0.08], [L, 0]], { wet: 0.5, pan: 0.4 });
    this.hiss('bandpass', 180, 5200, L, [[L * 0.6, 0.06], [L - 0.05, 0.42], [L, 0]], { q: 1.4, wet: 0.4 });
    // A heartbeat that speeds up
    for (const t of [0.15, 0.95, 1.6, 2.1, 2.5, 2.8, 3.0]) {
      if (t > L - 0.1) break;
      this.later(t, () => this.tone('sine', 92, 38, 0.3, [[0.008, 0.9], [0.28, 0]], { wet: 0.25, glide: 0.12 }));
    }
    for (let i = 0; i < 14; i++) this.later(0.5 + Math.random() * (L - 0.8), () => this.crackle());
  }

  later(seconds, play) {
    const epoch = this.epoch;
    setTimeout(() => { if (epoch === this.epoch && this.ctx.state === 'running') play(); }, seconds * 1000);
  }

  cancelPending() { this.epoch = (this.epoch ?? 0) + 1; }

  crackle() {
    this.hiss('highpass', 2500, 6000, 0.09, [[0.002, 0.25], [0.08, 0]], { pan: Math.random() * 1.6 - 0.8, wet: 0.5 });
  }

  // The spoken line: your clip if there is one, else a Japanese system voice
  async say(line, isActivation) {
    if (this.clip) {
      if (!isActivation) return;
      const buffer = await this.clip;
      if (buffer) {
        const s = this.ctx.createBufferSource();
        s.buffer = buffer;
        s.connect(this.shape([[0.01, 1.1]], { wet: 0.25 }));
        s.start();
        this.track(s);
        return;
      }
    }
    if (this.muted || !window.speechSynthesis) return;
    const voices = speechSynthesis.getVoices().filter((v) => v.lang.replace('_', '-').startsWith('ja'));
    if (!voices.length) return; // read by any other voice it would be nonsense
    const words = new SpeechSynthesisUtterance(line);
    words.voice = voices.find((v) => /otoya|keita|ichiro|male|hattori/i.test(v.name)) ?? voices[0];
    words.lang = 'ja-JP';
    words.pitch = 0.45;
    words.rate = 0.72;
    speechSynthesis.speak(words);
  }

  slash() {
    this.hiss('bandpass', 7000, 900, 0.5, [[0.01, 0.6], [0.45, 0]], { q: 0.8, wet: 0.7 });
    this.tone('triangle', 1760, 1740, 1.4, [[0.005, 0.12], [1.3, 0]], { wet: 0.9 });
    this.tone('triangle', 2637, 2620, 1.2, [[0.005, 0.07], [1.1, 0]], { wet: 0.9, pan: 0.5 });
  }

  slam(i) {
    this.tone('sine', 120, 42, 0.45, [[0.004, 0.75], [0.42, 0]], { wet: 0.5, glide: 0.18 });
    this.hiss('lowpass', 2400, 200, 0.22, [[0.003, 0.4], [0.2, 0]], { wet: 0.5, pan: i % 2 ? 0.25 : -0.25 });
  }

  detonate() {
    this.tone('sine', 150, 21, 3.4, [[0.005, 1.4], [0.5, 1], [3.3, 0]], { glide: 1.1, wet: 0.25 });
    this.tone('square', 70, 24, 1.2, [[0.004, 0.3], [1.1, 0]], { glide: 0.5, wet: 0.5 });
    this.hiss('lowpass', 9000, 90, 2.8, [[0.004, 1.1], [0.25, 0.5], [2.7, 0]], { wet: 0.9 });
    this.hiss('highpass', 3000, 7000, 0.9, [[0.004, 0.6], [0.8, 0]], { wet: 0.7 });
    // Glass, everywhere
    for (let i = 0; i < 46; i++) this.later(0.01 + Math.random() ** 2.2 * 1.9, () => this.shard(0.13));
  }

  shard(level = 0.08) {
    const f = 1900 + Math.random() * 5600;
    const pan = Math.random() * 1.8 - 0.9;
    this.tone('sine', f, f * 0.985, 0.5, [[0.002, level], [0.12 + Math.random() * 0.35, 0]], { wet: 0.7, pan });
    this.tone('sine', f * 2.71, f * 2.7, 0.2, [[0.002, level * 0.5], [0.12, 0]], { wet: 0.5, pan });
  }

  flight(length) {
    this.hiss('bandpass', 260, 3800, length, [[length * 0.7, 0.5], [length - 0.05, 0.7], [length, 0]], { q: 0.7, wet: 0.6 });
    this.tone('sawtooth', 55, 440, length, [[length - 0.05, 0.1], [length, 0]], { wet: 0.8 });
    this.tone('sine', 220, 1320, length, [[length - 0.05, 0.08], [length, 0]], { wet: 0.9, pan: -0.4 });
  }

  arrive() {
    this.tone('sine', 72, 28, 4, [[0.01, 1.2], [3.9, 0]], { glide: 1.6, wet: 0.4 });
    this.hiss('lowpass', 5000, 160, 3, [[0.01, 0.4], [2.9, 0]], { wet: 0.9 });
    [220, 329.6, 440, 659.3, 987.8].forEach((f, i) => this.later(i * 0.09, () => (
      this.tone('sine', f, f, 5, [[0.01, 0.12], [4.9, 0]], { wet: 1, pan: i * 0.35 - 0.7 })
    )));
    this.ambience();
  }

  // The endless choir: slowly drifting voices around an open A minor 9
  ambience() {
    const { ctx } = this;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 650;
    filter.Q.value = 0.6;
    const sweep = ctx.createOscillator();
    const depth = ctx.createGain();
    sweep.frequency.value = 0.06;
    depth.gain.value = 330;
    sweep.connect(depth).connect(filter.frequency);
    sweep.start();
    this.track(sweep);
    filter.connect(this.shape([[4, 0.55]], { wet: 0.9, dry: 0.5 }));

    for (const f of [55, 82.4, 110, 164.8, 246.9, 261.6, 329.6]) {
      for (const detune of [-8, 7]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = detune + Math.random() * 3;
        g.gain.value = 0.045 * (110 / Math.max(110, f)) ** 0.4;
        o.connect(g).connect(filter);
        o.start();
        this.track(o);
      }
    }
    const sub = ctx.createOscillator();
    sub.frequency.value = 36.7;
    sub.connect(this.shape([[3, 0.35]], { wet: 0 }));
    sub.start();
    this.track(sub);

    const scale = [880, 987.8, 1318.5, 1480, 1760, 1975.5, 2637];
    const twinkle = () => {
      const f = scale[Math.floor(Math.random() * scale.length)];
      this.tone('sine', f, f, 3, [[0.02, 0.035], [2.9, 0]], { wet: 1, dry: 0.2, pan: Math.random() * 1.8 - 0.9 });
      this.later(0.5 + Math.random() * 2.2, twinkle);
    };
    this.later(1.5, twinkle);
  }

  // Blue: a hum that rises while the pointer is held
  blue() {
    const o = this.ctx.createOscillator();
    const level = this.shape([[0.15, 0.22]], { wet: 0.5 });
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(48, this.now);
    o.frequency.exponentialRampToValueAtTime(210, this.now + 1.8);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(160, this.now);
    f.frequency.exponentialRampToValueAtTime(1500, this.now + 1.8);
    o.connect(f).connect(level);
    o.start();
    this.track(o);
    return () => {
      level.gain.cancelScheduledValues(this.now);
      level.gain.setTargetAtTime(0, this.now, 0.03);
      try { o.stop(this.now + 0.2); } catch {}
    };
  }

  red(power) {
    this.tone('sine', 190, 32, 1, [[0.004, 0.35 + power * 0.6], [0.95, 0]], { glide: 0.35, wet: 0.5 });
    this.hiss('lowpass', 6000, 200, 0.8, [[0.004, 0.2 + power * 0.4], [0.75, 0]], { wet: 0.7 });
  }

  purple() {
    this.tone('sine', 240, 20, 3.2, [[0.006, 1.5], [0.6, 1], [3.1, 0]], { glide: 1.3, wet: 0.5 });
    this.tone('sawtooth', 420, 30, 2, [[0.01, 0.3], [1.9, 0]], { glide: 1, wet: 0.9 });
    this.hiss('lowpass', 12000, 80, 3, [[0.01, 1], [2.9, 0]], { wet: 1 });
    for (let i = 0; i < 24; i++) this.later(Math.random() * 1.2, () => this.shard(0.09));
  }

  freeze() {
    this.cancelPending();
    this.hush(0.35);
    speechSynthesis?.cancel();
    this.later(0.45, () => {
      this.tone('sine', 1200, 38, 1.1, [[0.5, 0.2], [1.02, 0.6], [1.1, 0]], { wet: 0.5 });
      this.hiss('bandpass', 6000, 140, 1.1, [[0.8, 0.4], [1.1, 0]], { wet: 0.7 });
    });
  }

  land(count) {
    for (let i = 0; i < Math.min(3, count); i++) this.shard(0.07);
  }

  sealed() {
    this.tone('sine', 98, 36, 1.6, [[0.005, 0.8], [1.5, 0]], { glide: 0.4, wet: 0.5 });
    [880, 1318.5, 1760, 2637].forEach((f, i) => this.later(0.03 + i * 0.06, () => (
      this.tone('sine', f, f, 2.4, [[0.004, 0.11], [2.3, 0]], { wet: 0.8, pan: i * 0.4 - 0.6 })
    )));
  }

  pause(paused) {
    if (paused) this.ctx.suspend(); else this.ctx.resume();
  }
}
