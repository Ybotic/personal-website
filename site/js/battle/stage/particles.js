// Particles for the arena: up to a few thousand, drawn in two calls (one for
// things that glow, one for things that don't). Positions are in the arena's
// own space, so they pass behind and in front of the Pokémon properly.

import * as T from '../../../vendor/three.min.js';
import { rand } from './clock.js';

const TAU = Math.PI * 2;
const MAX = 2600;
const CELL = 128;
const SHAPES = ['glow', 'smoke', 'flame', 'drop', 'leaf', 'shard', 'star', 'rock', 'spark', 'ring', 'bubble', 'wisp', 'petal', 'slash', 'snow', 'heart'];
const DENSITY = [1, 0.7, 0.45, 0.3]; // by quality tier

// Every particle picture, painted onto one 4 x 4 sheet
function sheet() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * 4;
  const c = canvas.getContext('2d');
  const radial = (stops, r = 60) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
    stops.forEach(([at, a]) => g.addColorStop(at, `rgb(255 255 255 / ${a})`));
    c.fillStyle = g;
    c.fillRect(-64, -64, 128, 128);
  };
  const solid = (draw, shade = 0.75) => {
    const g = c.createLinearGradient(-40, -50, 40, 50);
    g.addColorStop(0, '#fff');
    g.addColorStop(1, `rgb(${255 * shade} ${255 * shade} ${255 * shade})`);
    c.fillStyle = g;
    c.beginPath();
    draw();
    c.closePath();
    c.fill();
  };
  const lines = (points) => points.forEach(([x, y]) => c.lineTo(x, y));
  const art = {
    glow: () => radial([[0, 1], [0.18, 0.75], [0.45, 0.2], [1, 0]]),
    smoke() {
      for (let i = 0; i < 16; i++) {
        c.save();
        c.translate(Math.cos(i * 2.4) * (8 + i * 1.3), Math.sin(i * 2.4) * (8 + i * 1.3));
        radial([[0, 0.2], [0.6, 0.1], [1, 0]], 32);
        c.restore();
      }
    },
    flame() { c.scale(0.8, 1); radial([[0, 1], [0.3, 0.8], [0.62, 0.25], [1, 0]], 56); },
    drop() {
      solid(() => { c.moveTo(0, -46); c.bezierCurveTo(10, -14, 28, 2, 28, 20); c.arc(0, 20, 28, 0, Math.PI); c.bezierCurveTo(-28, 2, -10, -14, 0, -46); }, 0.6);
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(-9, 16, 7, 0, 7);
      c.fill();
    },
    leaf() {
      solid(() => { c.moveTo(0, -52); c.quadraticCurveTo(38, -8, 0, 52); c.quadraticCurveTo(-38, -8, 0, -52); }, 0.55);
      c.strokeStyle = 'rgb(0 0 0 / .25)';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(0, -46);
      c.lineTo(0, 48);
      c.stroke();
    },
    shard: () => solid(() => lines([[0, -56], [15, -6], [5, 54], [-13, 4]]), 0.6),
    star() {
      radial([[0, 0.7], [0.3, 0.16], [1, 0]]);
      solid(() => { for (let i = 0; i < 8; i++) c.lineTo(Math.cos(i * TAU / 8) * (i % 2 ? 9 : 56), Math.sin(i * TAU / 8) * (i % 2 ? 9 : 56)); }, 1);
    },
    rock() {
      solid(() => lines([[-34, -20], [-6, -42], [32, -28], [44, 6], [20, 40], [-24, 36], [-44, 8]]), 0.35);
      c.fillStyle = 'rgb(255 255 255 / .35)';
      c.beginPath();
      lines([[-34, -20], [-6, -42], [32, -28], [4, -10]]);
      c.fill();
    },
    spark() { c.scale(0.16, 1); radial([[0, 1], [0.4, 0.9], [1, 0]], 60); },
    ring() {
      c.strokeStyle = c.shadowColor = '#fff';
      c.lineWidth = 7;
      c.shadowBlur = 12;
      c.beginPath();
      c.arc(0, 0, 44, 0, 7);
      c.stroke();
    },
    bubble() {
      radial([[0, 0.12], [0.6, 0.2], [0.74, 0.85], [0.82, 0.3], [0.86, 0]]);
      c.fillStyle = '#fff';
      c.beginPath();
      c.ellipse(-16, -18, 11, 7, -0.7, 0, 7);
      c.fill();
    },
    wisp() {
      for (let i = 0; i < 12; i++) {
        c.save();
        c.translate(Math.sin(i * 0.55) * 14, 40 - i * 8);
        radial([[0, 0.6], [1, 0]], 24 - i * 1.5);
        c.restore();
      }
    },
    petal: () => solid(() => { c.moveTo(0, 46); c.bezierCurveTo(-50, 4, -26, -52, 0, -28); c.bezierCurveTo(26, -52, 50, 4, 0, 46); }),
    slash: () => solid(() => { c.moveTo(-58, 20); c.quadraticCurveTo(0, -44, 58, 20); c.quadraticCurveTo(0, -18, -58, 20); }, 1),
    snow() {
      c.strokeStyle = '#fff';
      c.lineWidth = 7;
      c.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        c.save();
        c.rotate(i * TAU / 6);
        c.beginPath();
        c.moveTo(0, 0); c.lineTo(0, -48);
        c.moveTo(-13, -40); c.lineTo(0, -26); c.lineTo(13, -40);
        c.stroke();
        c.restore();
      }
    },
    heart: () => solid(() => { c.moveTo(0, 42); c.bezierCurveTo(-70, -8, -34, -54, 0, -20); c.bezierCurveTo(34, -54, 70, -8, 0, 42); }, 0.8),
  };
  SHAPES.forEach((name, i) => {
    c.save();
    c.beginPath();
    c.rect((i % 4) * CELL, (i >> 2) * CELL, CELL, CELL);
    c.clip();
    c.translate((i % 4 + 0.5) * CELL, ((i >> 2) + 0.5) * CELL);
    art[name]();
    c.restore();
  });
  const t = new T.CanvasTexture(canvas);
  t.flipY = false;
  return t;
}

const vertexShader = /* glsl */`
  attribute vec4 aAt, aTint;
  attribute vec3 aInfo;             // picture, turn, stretch
  varying vec2 vUv;
  varying vec4 vTint;
  void main() {
    vTint = aTint;
    vec2 cell = vec2(mod(aInfo.x, 4.), floor(aInfo.x / 4.));
    vUv = (cell + vec2(uv.x, 1. - uv.y) * .97 + .015) / 4.;
    float s = sin(aInfo.y), c = cos(aInfo.y);
    vec2 p = position.xy * vec2(1., aInfo.z) * aAt.w;
    vec4 v = viewMatrix * vec4(aAt.xyz, 1.);
    v.xy += mat2(c, s, -s, c) * p;
    gl_Position = projectionMatrix * v;
  }
`;
const fragmentShader = (glow) => /* glsl */`
  uniform sampler2D uMap;
  varying vec2 vUv;
  varying vec4 vTint;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    float a = t.a * vTint.a;
    if (a < .004) discard;
    gl_FragColor = ${glow ? 'vec4(vTint.rgb * t.rgb * a, 1.)' : 'vec4(vTint.rgb * t.rgb, a)'};
  }
`;

export class Particles {
  constructor(stage) {
    this.stage = stage;
    this.bits = [];
    this.map = sheet();
    this.colour = new T.Color();
    this.right = new T.Vector3();
    this.above = new T.Vector3();
    this.batches = [this.batch(true), this.batch(false)];
  }

  batch(glow) {
    const g = new T.InstancedBufferGeometry();
    const quad = new T.PlaneGeometry(1, 1);
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    g.setAttribute('uv', quad.attributes.uv);
    const attribute = (name, n) => {
      const a = new T.InstancedBufferAttribute(new Float32Array(MAX * n), n);
      a.setUsage(T.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    const lists = [attribute('aAt', 4), attribute('aTint', 4), attribute('aInfo', 3)];
    g.instanceCount = 0;
    const mesh = new T.Mesh(g, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: glow ? T.AdditiveBlending : T.NormalBlending,
      uniforms: { uMap: { value: this.map } }, vertexShader, fragmentShader: fragmentShader(glow),
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = glow ? 7 : 6;
    this.stage.stadium.scene.add(mesh);
    return { glow, g, mesh, lists };
  }

  count(n) { return Math.ceil(n * DENSITY[this.stage.tier] * (this.stage.calm ? 0.25 : 1)); }

  add(at, options = {}) {
    if (this.bits.length >= MAX) return;
    this.bits.push({
      x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, age: 0, life: 0.6, size: 0.3, grow: 0, colour: '#FFFFFF', power: 1, alpha: 1, shape: 'glow',
      turn: rand(0, TAU), spin: 0, gravity: 0, drag: 0, glow: true, long: 1,
      floor: false,   // bounces on the court
      follow: false,  // points the way it is moving
      ...options,
    });
  }

  // Thrown outward in every direction. `options` may be a function, for variety.
  burst(at, n, options, speed = 4, up = 0.4) {
    for (let i = 0; i < this.count(n); i++) {
      const a = rand(0, TAU);
      const b = Math.acos(rand(-1, 1));
      const s = speed * rand(0.3, 1);
      const more = typeof options === 'function' ? options(i) : options;
      this.add(at, { vx: Math.sin(b) * Math.cos(a) * s, vy: (Math.cos(b) + up) * s, vz: Math.sin(b) * Math.sin(a) * s, ...more });
    }
  }

  // Steady streams (weather, terrain): make() about `rate` times a second
  stream(rate, dt, make) {
    for (let k = rate * dt * DENSITY[this.stage.tier]; k > 0; k--) if (Math.random() < k) make();
  }

  update(dt) {
    const { right, above, colour } = this;
    const { matrixWorld } = this.stage.camera;
    right.setFromMatrixColumn(matrixWorld, 0);
    above.setFromMatrixColumn(matrixWorld, 1);
    this.bits = this.bits.filter((b) => (b.age += dt) < b.life);
    const used = [0, 0];
    for (const b of this.bits) {
      const slow = b.drag ? Math.exp(-b.drag * dt) : 1;
      b.vx *= slow;
      b.vz *= slow;
      b.vy = b.vy * slow - b.gravity * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      if (b.floor && b.y < 0.05 && b.vy < 0) { b.y = 0.05; b.vy *= -0.32; b.vx *= 0.6; b.vz *= 0.6; }
      b.turn += b.spin * dt;
      b.size = Math.max(0.01, b.size + b.grow * dt);
      const t = b.age / b.life;
      const which = b.glow ? 0 : 1;
      const [at, tint, info] = this.batches[which].lists;
      const i = used[which]++;
      const turn = b.follow
        ? Math.atan2(b.vx * above.x + b.vy * above.y + b.vz * above.z, b.vx * right.x + b.vy * right.y + b.vz * right.z) - Math.PI / 2
        : b.turn;
      colour.set(b.colour);
      at.setXYZW(i, b.x, b.y, b.z, b.size);
      tint.setXYZW(i, colour.r * b.power, colour.g * b.power, colour.b * b.power, b.alpha * Math.min(1, t * 12) * (1 - t) ** 0.7);
      info.setXYZ(i, SHAPES.indexOf(b.shape), turn, b.long);
    }
    this.batches.forEach((b, k) => {
      b.g.instanceCount = used[k];
      b.mesh.visible = used[k] > 0;
      for (const a of b.lists) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, used[k] * a.itemSize);
        a.needsUpdate = true;
      }
    });
  }

  dispose() {
    this.batches.forEach((b) => { b.mesh.removeFromParent(); b.g.dispose(); b.mesh.material.dispose(); });
    this.map.dispose();
  }
}
