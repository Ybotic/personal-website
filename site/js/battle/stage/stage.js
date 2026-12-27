// The 3D arena. It shows what it is told (who enters, which move, who was
// hit) and never decides anything about the battle.

import * as T from '../../../vendor/three.min.js';
import { Stadium } from './stadium.js';
import { Actor } from './actor.js';
import { Lens } from './lens.js';
import { Effects } from './effects.js';
import { Clock, clamp, ease, lerp, rand } from './clock.js';

// Where everyone stands and where the camera sits, for wide and tall screens
const WIDE = {
  slots: { p1a: [-3.9, 4.6], p1b: [-0.5, 5.6], p2a: [1.5, -4.2], p2b: [5.3, -3.4] },
  eye: [1.1, 4.7, 17.2], look: [0.75, 1.15, 0], fov: 33,
};
const TALL = {
  slots: { p1a: [-1.75, 5.2], p1b: [1.6, 6], p2a: [-1.6, -3.6], p2b: [1.9, -4.4] },
  eye: [0.9, 6.4, 19.5], look: [0, 0.35, 0], fov: 38,
};
// The six on the title screen, spread in depth like a team photo
const TEAM_WIDE = [[-1.45, 2.7], [1.5, 2.6], [-6.7, -0.9], [4.2, 1.2], [-4.1, 1.1], [6.5, -0.7]];
const TEAM_TALL = [[-1.3, 5.4], [1.45, 5.2], [-1.75, -4.6], [1.75, 0.5], [-1.6, 0.6], [1.7, -4.8]];

// Team selection: the one being looked at stands in front, the rest wait behind
const LINE = [[-5.6, -2.6], [-3.9, -3.9], [-2.4, -4.9], [2.4, -4.9], [3.9, -3.9], [5.6, -2.6]];
const FRONT = [0, 3.4];

const v = (a) => new T.Vector3(...a);

export class Stage {
  // Throws if this device can't do it; the caller then uses the flat stage.
  constructor(host, { mood, calm }) {
    this.host = host;
    this.calm = calm;
    const canvas = this.canvas = document.createElement('canvas');
    canvas.className = 'world';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = this.gl = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl.capabilities.isWebGL2 || !gl.extensions.has('EXT_color_buffer_float')) { gl.dispose(); throw new Error('No HDR rendering here'); }
    gl.setPixelRatio(1);
    gl.toneMapping = T.NoToneMapping;
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = T.PCFShadowMap;
    this.tier = matchMedia('(pointer: coarse)').matches ? 1 : 0; // 0 best, 3 lightest
    this.clock = new Clock();
    this.stadium = new Stadium(gl, mood, { crowd: this.tier ? 0.55 : 1, shadow: this.tier ? 1024 : 2048 });
    this.camera = new T.PerspectiveCamera(33, 1, 0.5, 190);
    this.lens = new Lens(gl);
    this.effects = new Effects(this);
    this.actors = {};
    this.pointer = new T.Vector2();
    this.drift = new T.Vector2();
    this.pose = { eye: v([0, 5, 18]), look: v([0, 1, 0]), fov: 33 };
    this.goal = null;       // a closer shot, blended over the base pose
    this.push = 0;
    this.trauma = 0;
    this.slow = [];
    this.settling = 1;
    this.smooth = 0;
    host.prepend(canvas);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onLost?.(); });
    this.abort = new AbortController();
    addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.pointer.set(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1); }, { signal: this.abort.signal, passive: true });
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(host);
    this.scene('battle');
    this.resize();
    this.ready = this.rehearse().then(() => {
      if (this.gone) return;
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    });
  }

  // Before anyone sees the arena: compile every shader, then time a few frames
  // and start at a quality this device can keep up with
  async rehearse() {
    const { gl, lens, stadium, camera, clock } = this;
    const clear = this.effects.s.rehearse();
    // An unseen Pokémon, kept so their shaders stay ready too
    this.understudy = new Actor(this, { x: 0, z: 0 });
    this.understudy.stand();
    this.settle();
    this.aim(0.016);
    // All at once and in the background, where the browser can
    gl.setRenderTarget(lens.main);
    await Promise.all([gl.compileAsync(stadium.scene, camera), ...lens.quads.map((q) => gl.compileAsync(q, lens.flat))]);
    if (this.gone) return;
    const draw = () => { lens.render(stadium.scene, camera, 0.016, 0); gl.getContext().readPixels(0, 0, 1, 1, 6408, 5121, new Uint8Array(4)); };
    draw();
    clear();
    this.understudy.show(false);
    clock.jobs = [];
    draw();
    const start = performance.now();
    for (let i = 0; i < 3; i++) draw();
    const ms = (performance.now() - start) / 3;
    const cost = [1, 0.55, 0.32, 0.2]; // roughly, compared with the best tier
    const best = ms / cost[this.tier];
    const fits = cost.findIndex((c) => best * c < 11.5);
    const tier = Math.max(this.tier, fits < 0 ? 3 : fits);
    if (tier !== this.tier) { this.tier = tier; this.resize(); }
  }

  /* ---------- Layout ---------- */

  resize() {
    const w = this.width = this.host.clientWidth || 2;
    const h = this.height = this.host.clientHeight || 2;
    const best = [1.75, 1.35, 1, 0.8][this.tier];
    const ratio = Math.min(devicePixelRatio, best, Math.sqrt([3.4e6, 2.2e6, 1.3e6, 0.8e6][this.tier] / (w * h)));
    this.lens.resize(w, h, ratio, { samples: this.tier < 2 ? 4 : 2, dof: this.tier < 2 });
    this.gl.shadowMap.enabled = true;
    this.camera.aspect = w / h;
    this.arrange();
  }

  get tall() { return this.camera.aspect < 0.95; }

  // 'title': the team posing. 'roster': choosing who to bring. 'battle'.
  scene(name) {
    this.name = name;
    this.arrange();
  }

  arrange() {
    const plan = this.tall ? TALL : WIDE;
    const squeeze = this.tall ? 1 : clamp(this.camera.aspect / 1.6, 0.72, 1.12);
    for (const [slot, a] of Object.entries(this.actors)) {
      const at = slot.startsWith('team') ? this.teamSpot(+slot.slice(4)) : plan.slots[slot];
      a.home.set(at[0] * (slot.startsWith('team') ? 1 : squeeze), 0, at[1]);
    }
    if (this.name === 'title') {
      this.base = this.tall ? { eye: v([0, 9.4, 21.5]), look: v([0, 0.9, 0]), fov: 37 } : { eye: v([0, 3.7, 17]), look: v([0, 1.75, 0]), fov: 33 };
    } else if (this.name === 'roster') {
      // The panels leave the middle free (wide) or the top (tall)
      this.base = this.tall ? { eye: v([0, 3.6, 17]), look: v([0, -1.9, 0]), fov: 38 } : { eye: v([0, 2.9, 15.5]), look: v([0, 1.55, 0]), fov: 32 };
    } else {
      this.base = { eye: v(plan.eye), look: v(plan.look), fov: plan.fov };
      // On a phone the action panel covers the lower half, so aim lower
      if (this.tall && this.crowded) { this.base.look.y -= 2.1; this.base.eye.z += 2.5; }
      // Keep both sides in frame on squarer screens
      if (!this.tall) this.base.eye.z *= clamp(1.65 / this.camera.aspect, 0.94, 1.3) ** 0.55;
    }
  }

  teamSpot(i) {
    if (this.name === 'roster') return i === this.featured ? FRONT : LINE[i] ?? [0, -9];
    return (this.tall ? TEAM_TALL : TEAM_WIDE)[i];
  }

  /* ---------- Who is here ---------- */

  async put(slot, species, urls) {
    const back = slot[1] === '1' && !slot.startsWith('team');
    const old = this.actors[slot];
    old?.dispose();
    const actor = new Actor(this, { x: 0, z: 0, back });
    this.actors[slot] = actor;
    actor.slot = slot;
    actor.species = species; // known at once; its sprite follows
    this.arrange();
    await actor.load(species, urls);
    return actor;
  }

  clear() {
    for (const a of Object.values(this.actors)) a.dispose();
    this.actors = {};
  }

  /* ---------- Camera ---------- */

  // Lean toward a point. amount 0..1: how far from the wide shot.
  shot(target, amount = 0.3, seconds = 0.6, { fov = -5, side = 0 } = {}) {
    if (this.calm) return;
    const { eye, look } = this.base;
    const at = target.clone();
    const goal = { eye: eye.clone().lerp(at.clone().add(new T.Vector3(side, 1.6, 7.5)), amount), look: look.clone().lerp(at, Math.min(1, amount * 1.7)), fov: this.base.fov + fov };
    this.move(goal, seconds);
  }

  wide(seconds = 0.9) { if (!this.calm) this.move(null, seconds); }

  move(goal, seconds) {
    const from = { eye: this.pose.eye.clone(), look: this.pose.look.clone(), fov: this.pose.fov };
    const id = this.shotId = (this.shotId ?? 0) + 1;
    this.goal = goal;
    this.clock.tween(seconds, (k) => {
      if (id !== this.shotId) return;
      const to = goal ?? this.base;
      this.pose.eye.lerpVectors(from.eye, to.eye, k);
      this.pose.look.lerpVectors(from.look, to.look, k);
      this.pose.fov = lerp(from.fov, to.fov, k);
    }, ease.inOut);
    this.moving = this.clock.time + seconds;
  }

  // Is the action panel open?
  crowd(on) { this.crowded = on; this.arrange(); this.wide(0.5); }

  // Cut straight to the scene's own framing, optionally sweeping in
  settle(sweep = 0) {
    this.shotId = (this.shotId ?? 0) + 1;
    this.goal = null;
    const copy = () => { this.pose.eye.copy(this.base.eye); this.pose.look.copy(this.base.look); this.pose.fov = this.base.fov; };
    if (!sweep || this.calm) { copy(); return; }
    this.pose.eye.copy(this.base.eye).add(new T.Vector3(-13, 7.5, 6));
    this.pose.look.copy(this.base.look).add(new T.Vector3(3, 3.5, -6));
    this.pose.fov = this.base.fov + 16;
    this.move(null, sweep);
  }

  shake(amount) { if (!this.calm) this.trauma = Math.min(1, this.trauma + amount); }

  aim(dt) {
    const { camera, pose, clock } = this;
    if (!this.goal && clock.time >= (this.moving ?? 0)) {
      pose.eye.copy(this.base.eye);
      pose.look.copy(this.base.look);
      pose.fov = this.base.fov;
    }
    this.drift.lerp(this.pointer, 1 - Math.exp(-2.4 * dt));
    const t = this.stadium.time.value;
    const k = this.calm ? 0 : 1;
    const parallax = this.name === 'title' ? 1.5 : 0.55;
    camera.position.copy(pose.eye);
    camera.position.x += (this.drift.x * parallax + Math.sin(t * 0.21) * 0.32) * k;
    camera.position.y += (-this.drift.y * parallax * 0.4 + Math.sin(t * 0.27) * 0.12) * k;
    camera.up.set(0, 1, 0);
    camera.lookAt(pose.look);
    const s = this.trauma ** 2;
    if (s > 0.0004) {
      const n = (f, p) => Math.sin(t * f + p) * 0.6 + Math.sin(t * f * 1.7 + p * 2) * 0.4;
      camera.position.x += n(47, 0) * s * 0.42;
      camera.position.y += n(53, 2) * s * 0.36;
      camera.rotateZ(n(41, 4) * s * 0.022);
    }
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const foes = camera.position.distanceTo(new T.Vector3(3, 1, -4.4));
    this.lens.focus.set(foes + 3.5, foes + 26);
  }

  // World -> pixels in the host element
  screen(point) {
    const p = point.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.width, y: (0.5 - p.y * 0.5) * this.height };
  }

  uv(point) {
    const p = point.clone().project(this.camera);
    return { x: p.x * 0.5 + 0.5, y: p.y * 0.5 + 0.5 };
  }

  // Middle and height of a Pokémon on screen, for labels and click targets
  where(slot) {
    const a = this.actors[slot];
    if (!a?.art) return { x: this.width / 2, y: this.height / 2, h: 100, w: 100 };
    const mid = this.screen(a.centre());
    const top = this.screen(a.centre().add(new T.Vector3(0, a.height / 2, 0)));
    const h = Math.abs(mid.y - top.y) * 2;
    return { ...mid, h, w: h * a.size.x / a.size.y };
  }

  /* ---------- Loop ---------- */

  frame = (now) => {
    if (this.gone) return;
    this.raf = requestAnimationFrame(this.frame);
    const raw = (now - this.last) / 1000;
    this.last = now;
    if (document.hidden || this.paused) return;
    const real = clamp(raw, 0, 0.12); // keep to time even when frames are slow
    const dt = this.clock.update(real);
    this.elapsed = (this.elapsed ?? rand(0, 40)) + dt;
    this.stadium.update(dt, this.calm ? 0 : this.elapsed);
    this.aim(dt);
    for (const a of Object.values(this.actors)) a.update(dt, this.camera);
    this.effects.update(dt);
    this.lens.render(this.stadium.scene, this.camera, dt, this.elapsed);
    this.onFrame?.();
    this.judge(raw);
  };

  // Too slow? Step down a tier: fewer pixels first, then no depth of field.
  // If the lightest tier still struggles, onSlow lets the game drop 3D altogether.
  judge(raw) {
    if (raw > 1.5) return; // came back from another tab
    this.slow.push(raw);
    const total = this.slow.reduce((t, x) => t + x, 0);
    if (this.slow.length < 50 && total < 2) return;
    const typical = [...this.slow].sort((x, y) => x - y)[this.slow.length >> 1];
    this.slow = [];
    if (this.settling-- > 0) return; // the first moments include loading
    if (typical > 0.0215 && this.tier < 3) {
      this.limit = this.tier + 1; // this tier is too much: don't try it again
      this.smooth = 0;
      this.tier = typical > 0.06 ? 3 : this.tier + 1;
      this.resize();
    } else if (typical > 0.075) this.onSlow?.();
    // Running well? Try the next tier up, but only while nothing is happening
    else if (typical < 0.0178 && this.tier > (this.limit ?? 0) && (this.name !== 'battle' || this.crowded)) {
      if (++this.smooth < 3) return;
      this.smooth = 0;
      this.settling = 1;
      this.tier--;
      this.resize();
    }
  }

  destroy() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.resizer.disconnect();
    this.clock.stop();
    this.effects.dispose();
    this.clear();
    this.understudy.dispose();
    this.lens.dispose();
    this.stadium.dispose();
    this.gl.dispose();
    this.gl.forceContextLoss();
    this.canvas.remove();
  }
}
