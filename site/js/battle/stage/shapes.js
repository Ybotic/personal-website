// The larger pieces attacks are made from: rings, bolts, beams, energy balls,
// falling rock, ice, water, wind and shields. Each adds itself to the arena,
// plays out, and cleans up after itself.

import * as T from '../../../vendor/three.min.js';
import { ease, rand, pick, lerp } from './clock.js';
import { lookOf, earthy } from './looks.js';

const TAU = Math.PI * 2;
export const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);

const PLAIN = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';
const SHELL = 'varying vec3 vN, vE, vP; void main() { vP = position; vec4 v = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vE = normalize(-v.xyz); gl_Position = projectionMatrix * v; }';
const NOISE = /* glsl */`
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
  }
`;
const colour = (hex, power = 1) => ({ value: new T.Color(hex).multiplyScalar(power) });

export class Shapes {
  constructor(stage, particles) {
    this.stage = stage;
    this.p = particles;
    this.scene = stage.stadium.scene;
    this.clock = stage.clock;
    this.live = new Set();
    this.held = new Map();
    this.geo = {
      plane: new T.PlaneGeometry(1, 1),
      ring: new T.RingGeometry(0.93, 1, 96),
      disc: new T.CircleGeometry(1, 48),
      ball: new T.SphereGeometry(1, 32, 24),
      spike: new T.ConeGeometry(0.5, 1, 6, 1).translate(0, 0.5, 0),
      stone: new T.IcosahedronGeometry(1, 0),
      funnel: new T.CylinderGeometry(1, 0.32, 1, 32, 12, true).translate(0, 0.5, 0),
    };
  }

  // Keep an object in the arena for a while, updating it with draw(progress, seconds)
  show(object, seconds, draw, curve = ease.linear) {
    this.scene.add(object);
    this.live.add(object);
    draw?.(0, 0);
    return this.clock.tween(seconds, (k, x) => draw?.(k, x * seconds), curve).then(() => this.drop(object));
  }

  drop(object) {
    this.live.delete(object);
    object.removeFromParent();
    object.traverse((o) => {
      if (o.userData.own) o.geometry.dispose();
      o.material?.dispose();
    });
  }

  // three.js forgets a shader once nothing uses it. Keeping one drawn copy of
  // each kind means an attack never waits for its shader to be compiled again.
  hold(material) {
    material.forceSinglePass = true; // draw see-through shapes once, not back then front
    const key = `${material.fragmentShader ?? material.type}${material.transparent}${material.flatShading}${material.side}${material.blending}`;
    if (!this.held.has(key)) this.held.set(key, material.clone());
    return material;
  }

  solid(options) { return this.hold(new T.MeshStandardMaterial(options)); }

  light(hex, power = 1.6, more = {}) {
    return this.hold(new T.MeshBasicMaterial({ color: new T.Color(hex).multiplyScalar(power), transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false, ...more }));
  }

  shader(vertexShader, fragmentShader, uniforms, more = {}) {
    return this.hold(new T.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader, fragmentShader, uniforms, ...more }));
  }

  /* ---------- Rings and marks ---------- */

  // Spreading over the floor
  ground(at, hex, radius, seconds = 0.6, power = 1.5) {
    const m = new T.Mesh(this.geo.ring, this.light(hex, power));
    m.rotation.x = -Math.PI / 2;
    m.position.set(at.x, 0.03, at.z);
    m.renderOrder = 4;
    return this.show(m, seconds, (k) => {
      const r = radius * ease.out(k) + 0.05;
      m.scale.set(r, r, 1);
      m.material.opacity = (1 - k) ** 1.5;
    });
  }

  // Facing the camera
  halo(at, hex, radius, seconds = 0.45, power = 1.8) {
    const m = new T.Mesh(this.geo.ring, this.light(hex, power));
    m.position.copy(at);
    m.renderOrder = 8;
    return this.show(m, seconds, (k) => {
      const r = radius * ease.out(k) + 0.05;
      m.scale.set(r, r, 1);
      m.quaternion.copy(this.stage.camera.quaternion);
      m.material.opacity = 0.8 * (1 - k) ** 2;
    });
  }

  // Scorch, frost or puddle left on the court for a few seconds
  stain(at, hex, radius, seconds = 3, bright = false) {
    const m = new T.Mesh(this.geo.plane, this.shader(PLAIN, `varying vec2 vUv; uniform vec3 c; uniform float a, s; ${NOISE}
      void main() { vec2 p = vUv - .5; float r = length(p) * 2. + (noise(p * 9. + s) - .5) * .5; gl_FragColor = vec4(c, a * smoothstep(1., .35, r)); }`,
    { c: colour(hex), a: { value: 0 }, s: { value: rand(0, 50) } }, { blending: bright ? T.AdditiveBlending : T.NormalBlending }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(at.x, 0.022, at.z);
    m.scale.set(radius * 2, radius * 2, 1);
    m.renderOrder = 3;
    return this.show(m, seconds, (k) => { m.material.uniforms.a.value = Math.min(1, k * 14) * (1 - k) * 0.85; });
  }

  /* ---------- Lightning ---------- */

  // A strip through a list of points that always faces the camera
  ribbon(points, width, hex, power, opacity = 1) {
    const n = points.length;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 6), 3));
    const index = [];
    for (let i = 0; i < n - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(index);
    const m = new T.Mesh(g, this.light(hex, power, { opacity }));
    m.userData.own = true;
    m.frustumCulled = false;
    m.renderOrder = 7;
    const side = V();
    const along = V();
    const eye = V();
    m.trace = (list, w) => {
      const a = g.attributes.position;
      list.forEach((p, i) => {
        along.copy(list[Math.min(i + 1, n - 1)]).sub(list[Math.max(i - 1, 0)]);
        side.crossVectors(along, eye.copy(this.stage.camera.position).sub(p)).normalize().multiplyScalar(typeof w === 'function' ? w(i / (n - 1)) : w);
        a.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z);
        a.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z);
      });
      a.needsUpdate = true;
    };
    m.trace(points, width);
    return m;
  }

  bolt(from, to, hex, { width = 0.07, seconds = 0.26, jag = 0.12, forks = 2 } = {}) {
    const n = 14;
    const length = from.distanceTo(to);
    const path = (a, b, amount) => Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1);
      const k = Math.sin(t * Math.PI) * amount;
      return V(lerp(a.x, b.x, t) + rand(-k, k), lerp(a.y, b.y, t) + rand(-k, k), lerp(a.z, b.z, t) + rand(-k, k));
    });
    const group = new T.Group();
    let points = path(from, to, length * jag);
    const layers = [[3.6, hex, 0.8, 0.28], [1.5, hex, 2.4, 0.9], [0.6, '#FFFFFF', 4.5, 1]].map(([w, c, power, opacity]) => {
      const r = this.ribbon(points, width * w, c, power, opacity);
      r.wide = w;
      group.add(r);
      return r;
    });
    const twigs = Array.from({ length: forks }, () => {
      const r = this.ribbon(points, width * 0.5, hex, 2, 0.8);
      group.add(r);
      return r;
    });
    let next = 0;
    return this.show(group, seconds, (k, t) => {
      if (t >= next) { // a new path several times a second: that is what makes it crackle
        next += 0.045;
        points = path(from, to, length * jag);
        layers.forEach((l) => l.trace(points, width * l.wide));
        twigs.forEach((r) => {
          const i = Math.floor(rand(2, n - 3));
          const end = points[i].clone().add(V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(length * 0.2));
          r.trace(path(points[i], end, length * 0.06), (x) => width * 0.5 * (1 - x));
        });
      }
      const flicker = 0.65 + 0.35 * Math.random();
      group.children.forEach((l) => { l.material.opacity = (1 - k ** 3) * flicker; });
    });
  }

  /* ---------- Beams and balls ---------- */

  beam(from, to, type, scale = 1) {
    const L = lookOf(type);
    const length = from.distanceTo(to) + 0.4;
    const body = /* glsl */`varying vec2 vUv; uniform vec3 c; uniform float t, reach, a, s, v, l; ${NOISE}
      void main() {
        if (vUv.x > reach) discard;
        float y = (vUv.y - .5) * 2.;
        float flow = noise(vec2(vUv.x * l * 1.6 - t * v, y * 1.7)) * .6 + noise(vec2(vUv.x * l * 4. - t * v * 1.6, y * 4.)) * .4;
        float edge = pow(max(0., 1. - abs(y) * (1. + (1. - flow) * .7)), s);
        float ends = smoothstep(0., .04, vUv.x) * smoothstep(reach, reach - .05, vUv.x);
        gl_FragColor = vec4(c * edge * (.55 + flow * .9) * ends * a, 1.);
      }`;
    const group = new T.Group();
    const layers = [[1.25, L.deep, 1.1, 1.7, 9], [0.72, L.main, 2.4, 1.3, 14], [0.3, L.hot, 3.4, 0.9, 18]].map(([wide, hex, power, soft, speed]) => {
      const m = new T.Mesh(this.geo.plane, this.shader(PLAIN, body, {
        c: colour(hex, power), t: { value: 0 }, reach: { value: 0 }, a: { value: 1 }, s: { value: soft }, v: { value: speed }, l: { value: length },
      }, { blending: T.AdditiveBlending, side: T.DoubleSide }));
      m.wide = wide * scale;
      m.renderOrder = 7;
      group.add(m);
      return m;
    });
    const mid = from.clone().add(to).multiplyScalar(0.5);
    const dir = to.clone().sub(from).normalize();
    const up = V();
    const normal = V();
    const basis = new T.Matrix4();
    const coils = type === 'Dragon' || type === 'Water';
    group.position.copy(mid);
    let n = 0;
    return this.show(group, 0.62, (k, t) => {
      normal.copy(this.stage.camera.position).sub(mid);
      up.crossVectors(normal, dir).normalize();
      normal.crossVectors(dir, up);
      group.quaternion.setFromRotationMatrix(basis.makeBasis(dir, up, normal));
      const reach = Math.min(1.02, k * 4.4);
      const width = k < 0.75 ? 1 : (1 - k) / 0.25;
      for (const m of layers) {
        m.scale.set(length, m.wide * width * (1 + 0.1 * Math.sin(t * 70)), 1);
        m.material.uniforms.t.value = t;
        m.material.uniforms.reach.value = reach;
      }
      if (n++ % 2 || k > 0.8) return;
      const s = Math.random() * Math.min(1, reach);
      const at = from.clone().lerp(to, s);
      const a = t * 22 + s * 16;
      if (coils) at.addScaledVector(up, Math.sin(a) * 0.55 * scale).addScaledVector(normal, Math.cos(a) * 0.55 * scale);
      else at.add(V(rand(-0.3, 0.3), rand(-0.3, 0.3), rand(-0.3, 0.3)));
      for (let i = 0; i < 3; i++) this.p.add(at, { vx: rand(-1.4, 1.4), vy: rand(-1.4, 1.4), life: rand(0.25, 0.6), size: rand(0.14, 0.42), colour: pick([L.main, L.hot]), power: 2, shape: L.shape, spin: rand(-6, 6), gravity: type === 'Water' ? 6 : 0 });
      if (type === 'Electric') this.bolt(at, at.clone().add(V(rand(-1.2, 1.2), rand(-1, 1), rand(-0.6, 0.6))), L.main, { width: 0.035, seconds: 0.14, forks: 1 });
    });
  }

  // Something thrown: living energy, or stone for the earthy types
  ball(from, to, type, { time, arc, side, size, shed }) {
    const L = lookOf(type);
    const dark = type === 'Ghost' || type === 'Dark';
    const stone = earthy(type);
    const m = stone
      ? new T.Mesh(this.geo.stone, this.solid({ color: L.main, roughness: 0.95, flatShading: true }))
      : new T.Mesh(this.geo.ball, this.shader(SHELL, /* glsl */`varying vec3 vN, vE, vP; uniform float t; uniform vec3 a, b;
          void main() {
            float f = max(0., 1. - abs(dot(vN, vE)));
            float s = .5 + .5 * sin(vP.y * 7. + vP.x * 5. + t * 16. + sin(vP.z * 6. - t * 9.) * 2.);
            gl_FragColor = vec4(mix(a, b, clamp(pow(f, 1.4) + s * .35, 0., 1.)), 1. - pow(f, 6.));
          }`, { t: { value: 0 }, a: colour(dark ? '#07030F' : L.hot, dark ? 1 : 2.6), b: colour(L.main, 2.2) }));
    m.castShadow = stone;
    m.renderOrder = 6;
    m.scale.setScalar(size);
    const p = V();
    return this.show(m, time, (k, t) => {
      p.lerpVectors(from, to, k);
      p.y += Math.sin(k * Math.PI) * arc;
      p.x += Math.sin(k * Math.PI) * side;
      if (type === 'Bug') { p.x += Math.sin(k * 24) * 0.24; p.y += Math.cos(k * 19) * 0.24; }
      m.position.copy(p);
      m.rotation.set(t * 7, t * 9, 0);
      if (!stone) {
        m.material.uniforms.t.value = t;
        this.p.add(p, { life: 0.12, size: size * 4, colour: L.main, power: dark ? 0.7 : 1.1 });
      }
      shed(p, 3, size * 0.6);
      if (type === 'Electric' && Math.random() < 0.5) this.bolt(p, p.clone().add(V(rand(-0.9, 0.9), rand(-0.9, 0.9), 0)), L.main, { width: 0.025, seconds: 0.1, forks: 0 });
      this.stage.stadium.react(L.main, p, 34, 0);
    });
  }

  // A shell of light racing outward
  nova(at, hex, radius, seconds) {
    const m = new T.Mesh(this.geo.ball, this.shader(SHELL, 'varying vec3 vN, vE; uniform vec3 c; uniform float a; void main() { gl_FragColor = vec4(c * pow(max(0., 1. - abs(dot(vN, vE))), 3.) * a, 1.); }',
      { c: colour(hex, 1.6), a: { value: 1 } }, { blending: T.AdditiveBlending, side: T.DoubleSide }));
    m.position.copy(at);
    m.renderOrder = 7;
    return this.show(m, seconds, (k) => { m.scale.setScalar(radius * ease.out(k) + 0.1); m.material.uniforms.a.value = (1 - k) ** 1.5; });
  }

  // A sphere of darkness with a burning edge
  void(at, radius, deep, rim, seconds) {
    const m = new T.Mesh(this.geo.ball, this.shader(SHELL, 'varying vec3 vN, vE; uniform vec3 d, r; uniform float a; void main() { float f = max(0., 1. - abs(dot(vN, vE))); gl_FragColor = vec4(mix(d, r, pow(f, 3.)), a * (.82 + .18 * f)); }',
      { a: { value: 1 }, d: colour(deep), r: colour(rim, 2.4) }));
    m.position.copy(at);
    m.renderOrder = 6;
    return this.show(m, seconds, (k) => {
      m.scale.setScalar(Math.max(0.01, radius * (k < 0.3 ? ease.back(k / 0.3) : 1 - ease.in((k - 0.3) / 0.7) * 0.95)));
      m.material.uniforms.a.value = k > 0.7 ? (1 - k) / 0.3 : 1;
    });
  }

  /* ---------- Ice, stone, water, wind ---------- */

  crystal(floor, i, L, big) {
    const m = new T.Mesh(this.geo.spike, this.solid({ color: L.main, emissive: L.deep, emissiveIntensity: 0.5, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.86, flatShading: true }));
    const a = i / 9 * TAU + rand(-0.2, 0.2);
    const r = rand(0.35, 0.95);
    m.position.set(floor.x + Math.cos(a) * r, 0, floor.z + Math.sin(a) * r * 0.8);
    m.rotation.set(Math.sin(a) * 0.45, rand(0, 3), -Math.cos(a) * 0.45);
    const h = rand(0.8, 1.9) * big;
    return this.show(m, 1.3, (k) => {
      m.scale.set(0.42 * big, Math.max(0.01, h * (k < 0.12 ? ease.out(k / 0.12) : 1)), 0.42 * big);
      m.material.opacity = 0.86 * (k > 0.7 ? (1 - k) / 0.3 : 1);
    });
  }

  // Stone or earth thrust up out of the floor
  spire(at, i, type) {
    const L = lookOf(type);
    const hot = type === 'Ground';
    const m = new T.Mesh(this.geo.spike, this.solid({ color: i % 2 ? L.main : L.deep, roughness: 0.9, flatShading: true, emissive: hot ? '#FF7A20' : '#000000', emissiveIntensity: hot ? 0.25 : 0 }));
    const a = i / 8 * TAU;
    const r = i ? rand(0.4, 1.1) : 0;
    m.position.set(at.x + Math.cos(a) * r, -0.05, at.z + Math.sin(a) * r * 0.8);
    m.rotation.set(Math.sin(a) * 0.35, rand(0, 3), -Math.cos(a) * 0.35);
    m.castShadow = true;
    const h = rand(1.3, 2.7) * (i ? 1 : 1.25);
    const w = rand(0.6, 0.95);
    this.p.burst(m.position, 5, () => ({ life: rand(0.5, 0.9), size: rand(0.12, 0.32), colour: pick([L.main, L.deep]), shape: 'rock', glow: false, gravity: 13, spin: rand(-8, 8), floor: true }), 5, 1.2);
    return this.show(m, 0.95, (k) => {
      const g = k < 0.13 ? ease.back(k / 0.13) : k > 0.72 ? 1 - ease.in((k - 0.72) / 0.28) : 1;
      m.scale.set(w, Math.max(0.01, h * g), w);
    });
  }

  // A rock or burning meteor from above
  async fall(at, type, shed) {
    const L = lookOf(type);
    const rock = earthy(type);
    const m = new T.Mesh(this.geo.stone, rock
      ? this.solid({ color: pick([L.main, '#8E7A44', L.deep]), roughness: 0.95, flatShading: true })
      : this.solid({ color: L.deep, emissive: L.main, emissiveIntensity: 2.4, roughness: 0.5, flatShading: true }));
    m.castShadow = true;
    const size = rand(0.32, 0.66);
    m.scale.set(size * rand(0.8, 1.2), size, size * rand(0.8, 1.2));
    const from = V(at.x + rand(1.5, 4), 11, at.z - rand(1, 4));
    const to = V(at.x, size * 0.6, at.z);
    await this.show(m, 0.42, (k, t) => {
      m.position.lerpVectors(from, to, k);
      m.rotation.set(t * 9, t * 7, 0);
      if (rock) return;
      shed(m.position, 4, 0.3);
      this.p.add(m.position, { life: 0.14, size: 1.8, colour: L.main });
    }, ease.in);
    this.p.burst(at, 14, () => ({ life: rand(0.4, 0.9), size: rand(0.12, 0.35), colour: pick([L.main, L.hot, L.deep]), shape: rock ? 'rock' : 'glow', glow: !rock, power: 1.8, gravity: 12, spin: rand(-8, 8), floor: true }), 5, 1);
    this.p.add(V(at.x, 0.3, at.z), { life: 0.8, size: 1.2, grow: 1.8, colour: rock ? '#A08F62' : L.main, alpha: 0.35, shape: 'smoke', glow: !rock });
    this.ground(at, L.main, 1.3, 0.4);
    this.stage.shake(0.12);
  }

  // A wall of water rolling from one side to the other
  wave(z0, dir, type) {
    const L = lookOf(type);
    const g = new T.PlaneGeometry(19, 1, 90, 14).translate(0, 0.5, 0);
    const m = new T.Mesh(g, this.shader(/* glsl */`uniform float t, h, d; varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float r = sin(p.x * .9 + t * 5.) * .16 + sin(p.x * 2.3 - t * 7.) * .09;
        p.y *= h + r * h;
        p.z = d * pow(uv.y, 2.2) * .75 * h + sin(p.x * .5 + t * 2.) * .25;    // curling over
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`, /* glsl */`varying vec2 vUv; uniform vec3 c, k, w; uniform float t, h; ${NOISE}
      void main() {
        float s = noise(vec2(vUv.x * 46., vUv.y * 5. - t * 5.)) * .6 + noise(vec2(vUv.x * 110., vUv.y * 11. - t * 8.)) * .4;
        float foam = smoothstep(.62, 1., vUv.y + s * .38);
        vec3 col = mix(k * .7, c * 1.15, vUv.y * .8 + s * .3);
        col = mix(col, w * 1.3, clamp(foam + pow(s, 5.) * .7, 0., 1.));
        gl_FragColor = vec4(col, (.72 + foam * .28) * smoothstep(0., .07, vUv.x) * smoothstep(1., .93, vUv.x) * min(1., h));
      }`, { t: { value: 0 }, h: { value: 0 }, d: { value: dir }, c: colour(L.main), k: colour(L.deep), w: colour(L.hot) }, { side: T.DoubleSide }));
    m.userData.own = true;
    m.renderOrder = 6;
    return this.show(m, 1.05, (k, t) => {
      const h = Math.sin(Math.min(1, k * 1.15) * Math.PI) ** 0.7 * 3.1 || 0;
      m.position.set(0.6, 0, lerp(z0 + dir * 1.2, z0 + dir * 13, k));
      m.material.uniforms.t.value = t;
      m.material.uniforms.h.value = h;
      for (let i = 0; i < 4; i++) this.p.add(V(rand(-8, 9), h * rand(0.7, 1), m.position.z + dir * 0.6), { vx: rand(-1, 1), vy: rand(1, 4), vz: dir * rand(1, 4), life: rand(0.4, 0.8), size: rand(0.1, 0.32), colour: pick([L.hot, L.main]), power: 1.1, shape: 'drop', gravity: 11, follow: true });
    });
  }

  funnel(at, type) {
    const L = lookOf(type);
    const m = new T.Mesh(this.geo.funnel, this.shader(/* glsl */`uniform float t; varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.x += sin(t * 9. + p.y * 5.) * .16 * p.y;
        p.z += cos(t * 8. + p.y * 4.) * .16 * p.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`, /* glsl */`varying vec2 vUv; uniform float t, a; uniform vec3 c;
      void main() {
        float s = fract(vUv.x * 3. + vUv.y * 2.4 - t * 3.4);
        float band = smoothstep(.0, .3, s) * smoothstep(.75, .3, s);
        float thread = smoothstep(.12, 0., abs(fract(vUv.x * 7. + vUv.y * 5. - t * 5.) - .5));
        gl_FragColor = vec4(c * (band * .8 + thread * .7) * a * smoothstep(0., .1, vUv.y) * smoothstep(1., .75, vUv.y), 1.);
      }`, { t: { value: 0 }, a: { value: 0 }, c: colour(L.main, 1.3) }, { side: T.DoubleSide, blending: T.AdditiveBlending }));
    m.position.set(at.x, 0, at.z);
    m.renderOrder = 7;
    return this.show(m, 1.05, (k, t) => {
      const g = Math.max(0.01, Math.min(1, k * 4));
      m.scale.set(1.75 * g, 4.6 * g, 1.75 * g);
      m.material.uniforms.t.value = t;
      m.material.uniforms.a.value = Math.max(0, Math.sin(k * Math.PI)) ** 0.5;
      for (let i = 0; i < 3; i++) {
        const a = t * 13 + i * 2.1;
        const h = rand(0.1, 4);
        const r = 0.5 + h * 0.33;
        this.p.add(V(at.x + Math.cos(a) * r, h, at.z + Math.sin(a) * r), { vx: -Math.sin(a) * 6, vz: Math.cos(a) * 6, vy: 1.6, life: rand(0.25, 0.55), size: rand(0.16, 0.42), colour: pick([L.main, L.hot, L.deep]), power: 1.3, shape: L.shape, glow: type !== 'Grass', spin: rand(-8, 8) });
      }
    });
  }

  /* ---------- Shield and Poké Ball ---------- */

  shield(actor) {
    const m = new T.Mesh(this.geo.ball, this.shader(SHELL, /* glsl */`varying vec3 vN, vE, vP; uniform float t, a;
      float hexagon(vec2 q) { q = abs(q); return max(dot(q, vec2(.5, .8660254)), q.x); }
      void main() {
        float f = pow(max(0., 1. - abs(dot(vN, vE))), 2.2);
        vec2 uv = vec2(atan(vP.x, vP.z) * 3.2, vP.y * 4.2);
        vec2 r = vec2(1., 1.7320508), h = r * .5;
        vec2 g1 = mod(uv, r) - h, g2 = mod(uv - h, r) - h;
        float line = smoothstep(.4, .5, hexagon(dot(g1, g1) < dot(g2, g2) ? g1 : g2));
        float sweep = smoothstep(.22, 0., abs(vP.y - (1. - t * 2.6)));
        gl_FragColor = vec4(vec3(.3, 1., .72) * (f * 1.5 + line * (.35 + sweep * 2.) + sweep * .3) * a, 1.);
      }`, { t: { value: 0 }, a: { value: 0 } }, { side: T.DoubleSide, blending: T.AdditiveBlending }));
    const r = Math.max(actor.size.x, actor.size.y) * 0.62 + 0.25;
    m.renderOrder = 7;
    return this.show(m, 0.85, (k) => {
      m.position.copy(actor.centre());
      m.scale.setScalar(Math.max(0.01, r * (k < 0.16 ? ease.back(k / 0.16) : 1)));
      m.material.uniforms.t.value = k;
      m.material.uniforms.a.value = k > 0.7 ? (1 - k) / 0.3 : Math.min(1, k * 8);
    });
  }

  // Thrown in from `from`; resolves when it opens over `to`
  async pokeball(from, to) {
    const g = new T.Group();
    const part = (geometry, material) => {
      const m = new T.Mesh(geometry, this.solid(material));
      m.userData.own = m.castShadow = true;
      g.add(m);
      return m;
    };
    const half = () => new T.SphereGeometry(0.27, 24, 12, 0, TAU, 0, Math.PI / 2);
    part(half(), { color: '#E5383B', roughness: 0.22, metalness: 0.1 });
    part(half(), { color: '#F4F6FA', roughness: 0.22, metalness: 0.1 }).rotation.x = Math.PI;
    part(new T.CylinderGeometry(0.275, 0.275, 0.05, 32), { color: '#14161F', roughness: 0.5 });
    part(new T.SphereGeometry(0.075, 16, 12), { color: '#FFFFFF', emissive: '#BFD4FF', emissiveIntensity: 0.8 }).position.z = 0.265;
    await this.show(g, 0.6, (k, t) => {
      g.position.lerpVectors(from, to, k);
      g.position.y += Math.sin(k * Math.PI) * 1.9;
      g.rotation.set(-t * 17, t * 3, 0);
    });
  }

  // Ring on the floor under whoever is choosing, or could be chosen
  marker(hex) {
    return new T.Mesh(this.geo.plane, this.shader('varying vec2 p; void main() { p = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', /* glsl */`varying vec2 p; uniform float t; uniform vec3 c;
      void main() {
        float r = length(p), a = atan(p.y, p.x);
        float line = smoothstep(.035, .0, abs(r - .84));
        float dash = smoothstep(.03, .0, abs(r - .95)) * step(.4, fract(a * 2.546 + t * .5));
        float glow = pow(max(0., 1. - r), 1.2) * .22 * (.75 + .25 * sin(t * 4.));
        gl_FragColor = vec4(c * (line + dash + glow) * step(r, 1.), 1.);
      }`, { t: this.stage.stadium.time, c: colour(hex, 1.7) }, { blending: T.AdditiveBlending }));
  }

  terrain(hex) {
    const m = new T.Mesh(this.geo.disc, this.shader('varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', /* glsl */`varying vec2 p; uniform float t, a; uniform vec3 c; ${NOISE}
      void main() {
        float r = length(p);
        float w = noise(p * 6. + t * .3) * noise(p * 11. - t * .4);
        gl_FragColor = vec4(c * (.05 + w * .5 + smoothstep(.03, 0., abs(r - .93)) * .5) * smoothstep(1., .85, r) * a, 1.);
      }`, { t: this.stage.stadium.time, a: { value: 0 }, c: colour(hex) }, { blending: T.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.026;
    m.scale.setScalar(11);
    m.renderOrder = 3;
    this.scene.add(m);
    this.live.add(m);
    return m;
  }

  // One of everything, below the floor, so it can all be compiled at the start
  rehearse() {
    const at = V(0, -40, 0);
    const to = V(1, -40, -1);
    const shed = () => {};
    this.ground(at, '#FFFFFF', 1); this.stain(at, '#FFFFFF', 1); this.stain(at, '#FFFFFF', 1, 1, true);
    this.bolt(at, to, '#FFFFFF'); this.beam(at, to, 'Fire'); this.nova(at, '#FFFFFF', 1, 1); this.void(at, 1, '#000000', '#FFFFFF', 1);
    this.ball(at, to, 'Fire', { time: 1, arc: 0, side: 0, size: 1, shed }); this.ball(at, to, 'Rock', { time: 1, arc: 0, side: 0, size: 1, shed });
    this.crystal(at, 0, lookOf('Ice'), 1); this.spire(at, 0, 'Rock'); this.wave(0, -1, 'Water'); this.funnel(at, 'Flying'); this.pokeball(at, to);
    this.shield({ size: { x: 1, y: 1 }, centre: () => at });
    this.halo(at, '#FFFFFF', 1);
    const field = this.terrain('#FFFFFF');
    this.show(this.marker('#FFFFFF'), 1);
    const copies = new T.Group();
    this.held.forEach((material) => { const m = new T.Mesh(this.geo.plane, material); m.position.y = -40; m.frustumCulled = false; copies.add(m); });
    this.scene.add(copies);
    return () => { copies.removeFromParent(); this.drop(field); [...this.live].forEach((o) => this.drop(o)); };
  }

  dispose() {
    this.held.forEach((m) => m.dispose());
    [...this.live].forEach((o) => this.drop(o));
    Object.values(this.geo).forEach((g) => g.dispose());
  }
}
