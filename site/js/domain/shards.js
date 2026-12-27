// Breaks the captured page into 3D shards and moves them.
// Every shard keeps its exact home position, so the page can be rebuilt.
//
// World units: the viewport is always 10 units tall and the page lies on z = 0.

import {
  BufferGeometry, BufferAttribute, DataTexture, FloatType, NearestFilter, Quaternion, RGBAFormat, Vector3, Euler,
} from '../../vendor/three.min.js';

export const WORLD_H = 10;
export const HOLE = new Vector3(0, 0, -14); // centre of the domain, where the black hole sits

const TAU = Math.PI * 2;
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

const tmp = new Vector3();
const tmp2 = new Vector3();
const goal = new Vector3();
const spin = new Quaternion();
const goalQ = new Quaternion();
const euler = new Euler();
const IDENTITY = new Quaternion();

/* ---------- Fracture ---------- */

// Outline of a rounded rectangle. `crack` marks edges made by a break,
// as opposed to the element's own outline.
function outline({ x, y, w, h }, radius) {
  if (radius < 1) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => ({ x: px, y: py, crack: false }));
  const steps = 9;
  const corners = [
    [x + w - radius, y + radius, -Math.PI / 2], [x + w - radius, y + h - radius, 0],
    [x + radius, y + h - radius, Math.PI / 2], [x + radius, y + radius, Math.PI],
  ];
  return corners.flatMap(([cx, cy, start]) => Array.from({ length: steps + 1 }, (_, i) => {
    const a = start + (i / steps) * (Math.PI / 2);
    return { x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius, crack: false };
  }));
}

// Keep the part of a convex polygon that is closer to `s` than to `o`
function clip(poly, s, o) {
  const nx = o.x - s.x;
  const ny = o.y - s.y;
  const d = nx * (s.x + o.x) / 2 + ny * (s.y + o.y) / 2;
  const side = (p) => nx * p.x + ny * p.y - d;
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = side(a);
    const db = side(b);
    const cut = () => ({ x: a.x + (b.x - a.x) * (da / (da - db)), y: a.y + (b.y - a.y) * (da / (da - db)) });
    if (da <= 0) {
      out.push(a);
      if (db > 0) out.push({ ...cut(), crack: true });
    } else if (db <= 0) {
      out.push({ ...cut(), crack: a.crack });
    }
  }
  return out;
}

// Scattered points, spread out but irregular; kept in 0..1 so the same break
// pattern can be applied again after the page changes size
function scatter(count, aspect) {
  const sites = [];
  while (sites.length < count) {
    let best = null;
    let bestD = -1;
    for (let k = 0; k < 4; k++) {
      const c = { u: rand(0.05, 0.95), v: rand(0.05, 0.95) };
      const d = Math.min(9, ...sites.map((s) => Math.hypot((s.u - c.u) * aspect, s.v - c.v)));
      if (d > bestD) { best = c; bestD = d; }
    }
    sites.push(best);
  }
  return sites;
}

/* ---------- Shards ---------- */

export class Shards {
  constructor() {
    this.list = [];
    this.groups = new Map(); // element (or 'glass') -> { sites, shards, ... }
    this.texture = null;
    this.geometry = null;
  }

  // Build the geometry for the current page. Calling it again keeps every
  // shard's motion but gives it an up-to-date shape, texture and home.
  build(page, width, height, epicentre) {
    const unit = height / WORLD_H;
    const toWorld = (px, py) => [(px - width / 2) / unit, (height / 2 - py) / unit];
    const [ex, ey] = toWorld(epicentre.x, epicentre.y);
    this.epicentre = new Vector3(ex, ey, 0);

    const margin = Math.max(width, height) * 0.14;
    const glass = { el: 'glass', kind: 'glass', rect: { x: -margin, y: -margin, w: width + margin * 2, h: height + margin * 2 }, radius: 0, dx: 0, dy: 0 };
    const elements = [glass, ...page.elements];
    const out = { position: [], normal: [], uv: [], info: [], home: [] };

    for (const e of elements) {
      const group = this.groups.get(e.el) ?? this.addGroup(e, unit);
      const { x, y, w, h } = e.rect;
      group.centre.set(...toWorld(x + w / 2, y + h / 2), 0);
      const sites = group.sites.map((s) => ({ x: x + s.u * w, y: y + s.v * h }));
      const edge = outline(e.rect, e.radius);

      sites.forEach((s, i) => {
        const shard = group.shards[i];
        let poly = edge;
        for (const o of sites) if (o !== s && poly.length) poly = clip(poly, s, o);
        if (poly.length < 3) return;
        const cx = poly.reduce((t, p) => t + p.x, 0) / poly.length;
        const cy = poly.reduce((t, p) => t + p.y, 0) / poly.length;
        const z = e.kind === 'glass' ? -0.12 : e.kind === 'widget' ? 0.02 : 0;
        shard.home.set(...toWorld(cx, cy), z);
        shard.local.copy(shard.home).sub(group.centre);
        shard.far = Math.hypot(shard.home.x - ex, shard.home.y - ey);
        this.extrude(out, shard, poly, cx, cy, unit, e, page);
      });
    }

    this.geometry?.dispose();
    const g = this.geometry = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(out.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(out.normal), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(out.uv), 2));
    g.setAttribute('aInfo', new BufferAttribute(new Float32Array(out.info), 3)); // shard id, px to nearest crack, kind
    g.setAttribute('aHome', new BufferAttribute(new Float32Array(out.home), 2));

    if (!this.data || this.data.length !== this.list.length * 16) {
      this.texture?.dispose();
      this.data = new Float32Array(this.list.length * 16);
      this.texture = new DataTexture(this.data, 4, this.list.length, RGBAFormat, FloatType);
      this.texture.minFilter = this.texture.magFilter = NearestFilter;
    }
    this.reach = Math.max(...this.list.map((s) => s.far));
  }

  addGroup(e, unit) {
    const i = this.groups.size;
    const area = e.rect.w * e.rect.h;
    const count = e.kind === 'glass' ? 64 : e.kind === 'widget' ? (e.rect.h > 80 ? 12 : 5) : Math.round(Math.min(46, Math.max(14, area / 7500)));
    const late = this.released; // appeared while the domain was open
    const group = {
      kind: e.kind,
      sites: scatter(count, e.rect.w / e.rect.h),
      centre: new Vector3(),
      // Its orbit around the black hole
      radius: e.kind === 'widget' ? rand(5.5, 8) : 7.6 + ((i * 0.618) % 1) * 7.5,
      angle: i * 2.39996 + 0.6,
      speed: rand(0.05, 0.1),
      lift: [-3.9, 3.7, -2.7, 5][i % 4] + rand(-0.5, 0.5),
      phase: rand(TAU),
      size: e.kind === 'widget' ? 1.7 : Math.min(1.45, 5.6 / Math.max(1, Math.max(e.rect.w, e.rect.h) / unit) + 0.3),
      pos: new Vector3(),
      quat: new Quaternion(),
      shards: [],
    };
    for (let k = 0; k < count; k++) {
      const shard = {
        id: this.list.length, group, kind: e.kind,
        home: new Vector3(), local: new Vector3(), far: 0,
        p: new Vector3().copy(HOLE), v: new Vector3(), q: new Quaternion(), w: new Vector3(),
        size: late ? 0 : 1, loose: false,
        rogue: e.kind === 'glass' || Math.random() < 0.24,
        // Its own orbit, for shards that drift away from their tile
        radius: e.kind === 'glass' ? rand(13, 30) : rand(4.6, 17), angle: rand(TAU), speed: rand(0.1, 0.22),
        lift: (Math.random() + Math.random() - 1) * (e.kind === 'glass' ? 9 : 3.4),
        phase: rand(TAU), wobble: rand(0.2, 0.7),
        p0: new Vector3(), q0: new Quaternion(), size0: 1, axis: new Vector3(), landed: false,
      };
      group.shards.push(shard);
      this.list.push(shard);
    }
    this.groups.set(e.el, group);
    return group;
  }

  // Front face, back face and side walls of one shard
  extrude(out, shard, poly, cx, cy, unit, e, page) {
    const depth = e.kind === 'widget' ? 0.1 : e.kind === 'glass' ? 0.07 : 0.17;
    const kind = e.kind === 'glass' ? 1 : 0;
    const vertex = (p, z, nx, ny, nz, edge) => {
      out.position.push((p.x - cx) / unit, (cy - p.y) / unit, z);
      out.normal.push(nx, ny, nz);
      out.uv.push((p.x + e.dx) / page.width, 1 - (p.y + e.dy) / page.height);
      out.info.push(shard.id, edge, kind);
      out.home.push(shard.home.x + (p.x - cx) / unit, shard.home.y + (cy - p.y) / unit);
    };
    const c = { x: cx, y: cy };
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-3) continue;
      const nx = (b.y - a.y) / len;
      const ny = -(b.x - a.x) / len;
      const reach = Math.abs((cx - a.x) * nx + (cy - a.y) * ny); // centre to this edge
      const rim = a.crack ? 0 : 1e4;
      const mid = a.crack ? reach : 1e4;
      vertex(c, 0, 0, 0, 1, mid); vertex(b, 0, 0, 0, 1, rim); vertex(a, 0, 0, 0, 1, rim);
      vertex(c, -depth, 0, 0, -1, -2); vertex(a, -depth, 0, 0, -1, -2); vertex(b, -depth, 0, 0, -1, -2);
      // -ny: page y points down, world y points up
      const wall = (p, z) => vertex(p, z, nx, -ny, 0, -1);
      wall(a, 0); wall(b, 0); wall(a, -depth);
      wall(b, 0); wall(b, -depth); wall(a, -depth);
    }
  }

  /* ---------- Motion ---------- */

  reset() {
    this.released = false;
    for (const s of this.list) {
      s.p.copy(s.home);
      s.q.identity();
      s.v.set(0, 0, 0);
      s.w.set(0, 0, 0);
      s.size = 1;
      s.loose = false;
      s.landed = false;
    }
    this.save();
    this.save();
  }

  // The blast: thrown outward from the epicentre, and at the viewer
  detonate() {
    this.released = true;
    for (const s of this.list) {
      const glass = s.kind === 'glass';
      tmp.copy(s.home).sub(this.epicentre);
      const d = tmp.length() || 1;
      tmp.divideScalar(d);
      const power = (glass ? 5 : 7) + 16 / (1 + d * 0.35);
      s.v.copy(tmp).multiplyScalar(power * rand(0.35, 1));
      s.v.x += rand(-1.5, 1.5);
      s.v.y += rand(-1.5, 1.5);
      s.v.z = glass ? rand(-3, 15) : rand(-2, 11) * (Math.random() < 0.7 ? 1 : 1.5);
      s.w.set(rand(-1, 1), rand(-1, 1), rand(-0.6, 0.6)).multiplyScalar(glass ? 3.4 : 4.6);
      s.delay = d * 0.018;
    }
  }

  // t: seconds inside the domain. pull: 0 = free flight, 1 = held in orbit.
  // force: { pos, amount } where amount > 0 pulls in and < 0 pushes away.
  step(dt, t, pull, force) {
    for (const g of this.groups.values()) {
      const a = g.angle + t * g.speed;
      g.pos.set(Math.cos(a) * g.radius, g.lift + Math.sin(t * 0.37 + g.phase) * 0.5, Math.sin(a) * g.radius * 0.86).add(HOLE);
      euler.set(Math.sin(t * 0.21 + g.phase) * 0.45, Math.sin(t * 0.17 + g.phase * 2) * 0.75, Math.sin(t * 0.13 + g.phase * 3) * 0.3);
      g.quat.setFromEuler(euler);
      g.spread = g.size * (1.2 + 0.16 * Math.sin(t * 0.45 + g.phase));
    }

    for (const s of this.list) {
      if (!s.loose) {
        s.delay -= dt;
        if (s.delay > 0) continue;
        s.loose = true;
      }
      const g = s.group;
      let targetSize = g.size;

      if (s.rogue) {
        const a = s.angle + t * s.speed * (12 / (s.radius + 4));
        goal.set(Math.cos(a) * s.radius, s.lift + Math.sin(a * 2 + s.phase) * 0.6, Math.sin(a) * s.radius).add(HOLE);
        targetSize = s.kind === 'glass' ? 0.42 : g.size * 0.7;
      } else {
        goal.copy(s.local).multiplyScalar(g.spread);
        goal.z += Math.sin(t * 0.6 + s.phase) * 0.35;
        goal.applyQuaternion(g.quat).add(g.pos);
      }

      if (pull > 0) {
        tmp.copy(goal).sub(s.p);
        s.v.addScaledVector(tmp, 2.6 * pull * dt);
        s.v.multiplyScalar(Math.exp(-2.1 * pull * dt));
        s.size += (targetSize - s.size) * (1 - Math.exp(-1.6 * pull * dt));
      }

      if (force.amount) {
        tmp.copy(force.pos).sub(s.p);
        const d = tmp.length() + 0.4;
        tmp.divideScalar(d);
        s.v.addScaledVector(tmp, (force.amount / (1 + d * d * 0.05)) * dt);
        // Swirl as they fall in
        tmp2.set(-tmp.y, tmp.x, 0);
        s.v.addScaledVector(tmp2, (Math.abs(force.amount) * 0.45 / (1 + d * d * 0.08)) * dt);
        s.w.addScaledVector(tmp2, dt * 2);
      }

      s.p.addScaledVector(s.v, dt);

      // Tumble freely, then settle toward the tile's own orientation
      const speed = s.w.length();
      if (speed > 1e-4) {
        spin.setFromAxisAngle(tmp.copy(s.w).divideScalar(speed), speed * dt);
        s.q.premultiply(spin);
      }
      if (pull > 0) {
        if (s.rogue) {
          const keep = 0.35 + s.wobble * 0.5;
          if (speed > keep) s.w.multiplyScalar(Math.exp(-1.2 * pull * dt));
        } else {
          s.w.multiplyScalar(Math.exp(-1.8 * pull * dt));
          euler.set(Math.sin(t * s.wobble + s.phase) * 0.26, Math.cos(t * s.wobble * 0.8 + s.phase) * 0.26, Math.sin(t * 0.3 + s.phase) * 0.1);
          goalQ.setFromEuler(euler).premultiply(g.quat);
          s.q.slerp(goalQ, 1 - Math.exp(-1.5 * pull * dt));
        }
      }
    }
  }

  // A single shove away from a point
  blast(pos, power, falloff) {
    for (const s of this.list) {
      tmp.copy(s.p).sub(pos);
      const d = tmp.length() + 0.3;
      const kick = power / (1 + d * d * falloff);
      s.v.addScaledVector(tmp.divideScalar(d), kick);
      s.w.x += rand(-1, 1) * kick * 0.28;
      s.w.y += rand(-1, 1) * kick * 0.28;
    }
  }

  // Remember where everything is, ready to fly home
  recall() {
    for (const s of this.list) {
      s.p0.copy(s.p);
      s.q0.copy(s.q);
      s.size0 = s.size;
      s.axis.set(rand(-1, 1), rand(-1, 1), rand(-0.2, 1)).normalize();
      s.landed = false;
      // The farthest pieces land first; the last ones close over the button
      s.start = (1 - s.far / this.reach) * 1.05 + rand(0.18) + (s.kind === 'glass' ? 0.1 : 0.3);
      s.length = rand(1.05, 1.3);
    }
  }

  // t: seconds since recall. Returns how many shards clicked into place.
  assemble(t) {
    let landed = 0;
    for (const s of this.list) {
      const x = clamp01((t - s.start) / s.length);
      const e = easeInOut(x);
      s.p.lerpVectors(s.p0, s.home, e);
      s.p.addScaledVector(s.axis, Math.sin(Math.PI * e) * (1 - x) * 4.5);
      s.q.slerpQuaternions(s.q0, IDENTITY, easeInOut(clamp01(x * 1.12)));
      s.size = s.size0 + (1 - s.size0) * e;
      if (x === 1) {
        s.p.copy(s.home);
        s.q.identity();
        if (!s.landed) { s.landed = true; landed++; }
      }
    }
    return landed;
  }

  get assembleTime() { return 2.85; }

  // Hand positions to the GPU; last frame's are kept for motion blur
  save() {
    const d = this.data;
    for (const s of this.list) {
      const o = s.id * 16;
      d.copyWithin(o + 8, o, o + 8);
      d[o] = s.p.x; d[o + 1] = s.p.y; d[o + 2] = s.p.z; d[o + 3] = s.size;
      d[o + 4] = s.q.x; d[o + 5] = s.q.y; d[o + 6] = s.q.z; d[o + 7] = s.q.w;
    }
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.geometry?.dispose();
    this.texture?.dispose();
  }
}
