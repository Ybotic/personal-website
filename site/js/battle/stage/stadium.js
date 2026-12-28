// The arena: a raised court in a dark indoor stadium. Everything is generated
// here (geometry, surface textures, crowd), so there is nothing to download.
// Units are roughly metres; the court is centred on the origin at y = 0.

import * as T from '../../../vendor/three.min.js';

const TAU = Math.PI * 2;
export const COURT = 11.5;

// Lighting moods. Light theme: bright evening; dark theme: late night.
export const MOODS = {
  evening: { key: '#FFE9CF', keyPower: 3.7, sky: '#8FA6F5', ground: '#5A4A78', fill: 0.95, fog: '#2A2F63', fogDepth: 0.0135, back: ['#8B7BE8', '#F2A68B'], haze: 0.75, tint: '#FFFFFF' },
  night: { key: '#DCE6FF', keyPower: 3.3, sky: '#5B70DA', ground: '#2C2450', fill: 0.72, fog: '#10123A', fogDepth: 0.0165, back: ['#2D2F88', '#0A0B26'], haze: 1, tint: '#E7ECFF' },
};

let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/* ---------- Surfaces ---------- */

function canvas(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d', { willReadFrequently: size < 2048 }), size);
  return c;
}

function texture(source, colour = false, repeat = 0) {
  const t = new T.CanvasTexture(source);
  t.colorSpace = colour ? T.SRGBColorSpace : T.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}

// Height field -> normal map
function normals(source, strength) {
  const n = source.width;
  const from = source.getContext('2d').getImageData(0, 0, n, n).data;
  return canvas(n, (c) => {
    const image = c.createImageData(n, n);
    const h = (x, y) => from[(((y + n) % n) * n + ((x + n) % n)) * 4] / 255;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = (h(x - 1, y) - h(x + 1, y)) * strength;
        const dy = (h(x, y - 1) - h(x, y + 1)) * strength;
        const l = Math.hypot(dx, dy, 1);
        const i = (y * n + x) * 4;
        image.data[i] = (dx / l * 0.5 + 0.5) * 255;
        image.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255;
        image.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
        image.data[i + 3] = 255;
      }
    }
    c.putImageData(image, 0, 0);
  });
}

function grain(c, n, count, alpha, size = 1.6) {
  for (let i = 0; i < count; i++) {
    const v = rnd() > 0.5 ? 255 : 0;
    c.fillStyle = `rgb(${v} ${v} ${v} / ${rnd() * alpha})`;
    c.fillRect(rnd() * n, rnd() * n, rnd() * size + 0.6, rnd() * size + 0.6);
  }
}

// The court's paint, seams and wear. mode: colour, height or roughness.
function court(mode) {
  seed = 23;
  return canvas(mode === 'colour' ? 2048 : 1024, (c, n) => {
    const unit = n / 2048; // sizes below are for the full-size sheet
    const m = n / 2;
    const flat = { height: '#A8A8A8', rough: '#7C7C7C' }[mode];
    if (mode === 'colour') {
      const g = c.createRadialGradient(m, m, 0, m, m, m);
      g.addColorStop(0, '#6A7186');
      g.addColorStop(0.62, '#535A72');
      g.addColorStop(1, '#363C55');
      c.fillStyle = g;
      c.fillRect(0, 0, n, n);
      // Each side's half carries a faint colour
      for (const [y, colour] of [[0, '226 104 104'], [m, '86 128 255']]) {
        const s = c.createLinearGradient(0, y ? n : 0, 0, m);
        s.addColorStop(0, `rgb(${colour} / .2)`);
        s.addColorStop(1, `rgb(${colour} / .03)`);
        c.fillStyle = s;
        c.fillRect(0, y, n, m);
      }
    } else {
      c.fillStyle = flat;
      c.fillRect(0, 0, n, n);
    }

    // Large plates, each a slightly different tone
    c.save();
    c.translate(m, m);
    const rings = [0, 0.2, 0.42, 0.64, 0.86, 1];
    rings.slice(1).forEach((outer, r) => {
      const inner = rings[r];
      const plates = [1, 8, 14, 20, 26][r];
      for (let i = 0; i < plates; i++) {
        const a = (i / plates) * TAU + r * 0.21;
        const b = ((i + 1) / plates) * TAU + r * 0.21;
        c.beginPath();
        c.arc(0, 0, outer * m, a, b);
        c.arc(0, 0, inner * m, b, a, true);
        c.closePath();
        const v = rnd();
        c.fillStyle = mode === 'colour' ? `rgb(${v > 0.5 ? '255 255 255' : '10 12 40'} / ${0.02 + rnd() * 0.055})` : `rgb(${v > 0.5 ? 255 : 0} ${v > 0.5 ? 255 : 0} ${v > 0.5 ? 255 : 0} / ${rnd() * (mode === 'rough' ? 0.24 : 0.05)})`;
        c.fill();
        c.strokeStyle = mode === 'colour' ? 'rgb(12 14 40 / .75)' : mode === 'height' ? '#202020' : '#D0D0D0';
        c.lineWidth = (mode === 'height' ? 7 : 5) * unit;
        c.stroke();
        if (mode === 'colour') { c.strokeStyle = 'rgb(190 205 255 / .10)'; c.lineWidth = 2; c.stroke(); }
      }
    });
    c.restore();

    grain(c, n, 26000, mode === 'colour' ? 0.09 : 0.2, mode === 'colour' ? 2.6 : 1.8);
    // Scuffs from past battles
    c.lineCap = 'round';
    for (let i = 0; i < 170; i++) {
      const a = rnd() * TAU;
      const r = Math.sqrt(rnd()) * m * 0.85;
      const x = m + Math.cos(a) * r;
      const y = m + Math.sin(a) * r;
      const d = rnd() * TAU;
      const l = (14 + rnd() * 90) * unit;
      c.strokeStyle = mode === 'colour' ? `rgb(${rnd() > 0.5 ? '255 255 255' : '8 8 26'} / ${0.03 + rnd() * 0.07})` : `rgb(255 255 255 / ${rnd() * 0.2})`;
      c.lineWidth = (1 + rnd() * 4) * unit;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(d) * l * 0.5 + rnd() * 20, y + Math.sin(d) * l * 0.5, x + Math.cos(d + 0.4) * l, y + Math.sin(d + 0.4) * l);
      c.stroke();
    }

    // Painted markings: a ring, a halfway line and an open centre
    c.save();
    c.translate(m, m);
    c.strokeStyle = mode === 'colour' ? '#E6ECFF' : mode === 'height' ? '#BEBEBE' : '#4A4A4A';
    c.globalAlpha = mode === 'colour' ? 0.86 : 1;
    c.lineWidth = 15 * unit;
    for (const r of [0.8, 0.175]) { c.beginPath(); c.arc(0, 0, m * r, 0, TAU); c.stroke(); }
    c.lineWidth = 11 * unit;
    for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * m * 0.175, 0); c.lineTo(s * m * 0.8, 0); c.stroke(); }
    c.lineWidth = 5 * unit;
    c.beginPath(); c.arc(0, 0, m * 0.765, 0, TAU); c.stroke();
    c.restore();

    // Baked shade where the court meets its rim
    if (mode === 'colour') {
      const shade = c.createRadialGradient(m, m, m * 0.8, m, m, m);
      shade.addColorStop(0, 'rgb(6 8 28 / 0)');
      shade.addColorStop(1, 'rgb(6 8 28 / .7)');
      c.fillStyle = shade;
      c.fillRect(0, 0, n, n);
    }
  });
}

/* ---------- Shaders ---------- */

const NOISE = /* glsl */`
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
  }
`;
const FOG = /* glsl */`
  uniform vec3 uFog; uniform float uFogDepth;
  vec3 haze(vec3 c, float d) { return mix(uFog, c, exp(-uFogDepth * uFogDepth * d * d)); }
`;

/* ---------- Build ---------- */

export class Stadium {
  constructor(renderer, moodName, detail) {
    const mood = this.mood = MOODS[moodName];
    const scene = this.scene = new T.Scene();
    const c = (hex) => new T.Color(hex);
    this.time = { value: 0 };
    this.cheer = { value: 0.25 };             // how excited the crowd is
    this.accent = { value: c('#6D7CFF') };    // colour of the LED strips
    this.pulse = { value: 0 };                // flash travelling round the arena
    const fog = { uFog: { value: c(mood.fog) }, uFogDepth: { value: mood.fogDepth } };
    this.fogUniforms = fog;
    scene.fog = new T.FogExp2(mood.fog, mood.fogDepth);
    scene.background = c(mood.fog);

    this.lights(mood, detail);
    this.floor();
    this.surround();
    this.stands(mood, fog, detail);
    this.roof(mood, fog);
    this.screens(fog);
    this.motes(detail);

    // Soft reflections of the arena itself, for the polished surfaces
    const pmrem = new T.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(this.reflectionRoom(mood), 0.035).texture;
    scene.environmentIntensity = 0.42;
    pmrem.dispose();
  }

  lights(mood, detail) {
    const { scene } = this;
    this.hemi = new T.HemisphereLight(mood.sky, mood.ground, mood.fill);
    scene.add(this.hemi);
    const key = this.key = new T.DirectionalLight(mood.key, mood.keyPower);
    key.position.set(-8, 15, 9);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(detail.shadow);
    Object.assign(key.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 2, far: 42 });
    key.shadow.bias = -0.0006;
    key.shadow.radius = 5;
    scene.add(key);

    // Coloured spots from behind each side
    const spot = (colour, x, z, power) => {
      const s = new T.SpotLight(colour, power, 60, 0.5, 0.8, 1.2);
      s.position.set(x, 14, z);
      s.target.position.set(x * 0.2, 0, z * 0.12);
      scene.add(s, s.target);
      return s;
    };
    this.spots = [spot('#7C97FF', -9, 15, 62), spot('#FF8A80', 10, -14, 74), spot('#FFFFFF', 0, -4, 95)];
    this.spotPower = this.spots.map((s) => s.intensity);

    // Lit by attacks
    this.blast = new T.PointLight('#FFFFFF', 0, 26, 1.6);
    this.blast.position.set(0, 3, 0);
    scene.add(this.blast);
  }

  floor() {
    const { scene } = this;
    const height = court('height');
    const top = new T.Mesh(new T.CircleGeometry(COURT, 96), new T.MeshStandardMaterial({
      map: texture(court('colour'), true), normalMap: texture(normals(height, 2.2)), roughnessMap: texture(court('rough')),
      roughness: 0.8, metalness: 0.38, normalScale: new T.Vector2(0.6, 0.6),
    }));
    top.rotation.x = -Math.PI / 2;
    top.receiveShadow = true;
    scene.add(top);
    this.top = top;

    // Bevelled rim with an inset light
    const profile = [[COURT, 0], [COURT + 0.28, 0.02], [COURT + 0.4, -0.1], [COURT + 0.4, -0.26], [COURT + 0.34, -0.3], [COURT + 0.34, -0.42], [COURT + 0.4, -0.46], [COURT + 0.62, -1.2]];
    const rim = new T.Mesh(new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 128), new T.MeshStandardMaterial({ color: '#8E9AC4', roughness: 0.32, metalness: 0.85, side: T.DoubleSide }));
    rim.receiveShadow = true;
    scene.add(rim);
    this.strip(COURT + 0.37, -0.36, 0.11, 1.5);
  }

  // A thin glowing band, running round the arena
  strip(radius, y, height, power, chase = 0) {
    const m = new T.Mesh(new T.CylinderGeometry(radius, radius, height, 128, 1, true), new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { uTime: this.time, uAccent: this.accent, uPulse: this.pulse, uPower: { value: power }, uChase: { value: chase }, ...this.fogUniforms },
      vertexShader: 'varying vec2 vUv; varying float vD; void main() { vUv = uv; vec4 v = modelViewMatrix * vec4(position, 1.); vD = -v.z; gl_Position = projectionMatrix * v; }',
      fragmentShader: `varying vec2 vUv; varying float vD; uniform float uTime, uPulse, uPower, uChase; uniform vec3 uAccent; ${FOG} ${NOISE}
        void main() {
          float a = vUv.x * 60.;
          float arrows = smoothstep(.35, .5, fract(a - abs(vUv.y - .5) * 1.6 - uTime * .7)) * smoothstep(1., .9, fract(a - abs(vUv.y - .5) * 1.6 - uTime * .7));
          float shape = mix(1., .16 + arrows * .9, uChase);
          float wave = .8 + .2 * sin(vUv.x * 18.85 - uTime * 1.2);
          vec3 c = mix(uAccent, vec3(1.), uPulse * .6) * shape * wave * uPower * (1. + uPulse * 3.);
          gl_FragColor = vec4(haze(c, vD), 1.);
        }`,
    }));
    m.position.y = y;
    this.scene.add(m);
    return m;
  }

  surround() {
    const { scene } = this;
    seed = 5;
    const surface = canvas(256, (c, n) => { c.fillStyle = '#808080'; c.fillRect(0, 0, n, n); grain(c, n, 6500, 0.3, 2); });
    const floor = new T.Mesh(new T.RingGeometry(COURT, 23, 96, 1), new T.MeshStandardMaterial({ color: '#252A4C', roughness: 0.42, metalness: 0.35, normalMap: texture(normals(surface, 1.2), false, 9), roughnessMap: texture(surface, false, 9) }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.2;
    floor.receiveShadow = true;
    scene.add(floor);
    // Shade at the foot of the court
    const shade = new T.Mesh(new T.RingGeometry(COURT + 0.4, COURT + 3, 96, 1), new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying float vR; void main() { vR = length(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying float vR; void main() { gl_FragColor = vec4(.01, .012, .04, .85 * pow(1. - clamp((vR - ${(COURT + 0.4).toFixed(2)}) / 2.6, 0., 1.), 2.)); }`,
    }));
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = -1.19;
    scene.add(shade);

    // Barrier with an LED band: moving arrows, no lettering
    const wall = new T.Mesh(new T.LatheGeometry([[21.4, -1.2], [21.4, 0.25], [21.65, 0.38], [22.3, 0.38], [22.3, -1.2]].map(([x, y]) => new T.Vector2(x, y)), 128), new T.MeshStandardMaterial({ color: '#1C2142', roughness: 0.5, metalness: 0.5, side: T.DoubleSide }));
    scene.add(wall);
    this.strip(21.37, -0.42, 0.7, 0.62, 1);
  }

  stands(mood, fog, detail) {
    const { scene } = this;
    // Three tiers of steps, each behind and above the last
    const tiers = [{ r: 22.6, y: 0.4, rows: 9 }, { r: 33.2, y: 7.2, rows: 9 }, { r: 43.6, y: 14.2, rows: 8 }];
    const seats = [];
    for (const [k, tier] of tiers.entries()) {
      const profile = [[tier.r, tier.y - 5]];
      for (let i = 0; i < tier.rows; i++) {
        const r = tier.r + i * 1.02;
        const y = tier.y + i * 0.6;
        profile.push([r, y], [r + 1.02, y]);
        const n = Math.floor((TAU * r) / 0.62 * detail.crowd);
        for (let s = 0; s < n; s++) {
          const a = (s + rnd() * 0.3) / n * TAU;
          if (Math.abs(((a / TAU) * 18) % 1 - 0.5) > 0.46) continue; // aisles
          if (rnd() < 0.07) continue;
          seats.push([Math.sin(a) * (r + 0.55), y, Math.cos(a) * (r + 0.55), a]);
        }
      }
      const end = profile.at(-1);
      profile.push([end[0], end[1] + 1.3]);
      const steps = new T.Mesh(new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 72), new T.MeshStandardMaterial({ color: ['#2B3164', '#262B59', '#20244C'][k], roughness: 0.85, metalness: 0.1, side: T.DoubleSide }));
      scene.add(steps);
      if (k) this.strip(tier.r - 0.04, tier.y - 1.0, 0.34, 0.9);
    }

    // The crowd: one small figure per seat, drawn and animated on the GPU
    const g = new T.InstancedBufferGeometry();
    const quad = new T.PlaneGeometry(0.74, 1.08);
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    g.setAttribute('uv', quad.attributes.uv);
    const place = new Float32Array(seats.length * 4);
    const look = new Float32Array(seats.length * 3);
    seats.forEach((s, i) => { place.set(s, i * 4); look.set([rnd(), rnd(), rnd()], i * 3); });
    g.setAttribute('aPlace', new T.InstancedBufferAttribute(place, 4));
    g.setAttribute('aLook', new T.InstancedBufferAttribute(look, 3));
    g.instanceCount = seats.length;
    const crowd = new T.Mesh(g, new T.ShaderMaterial({
      side: T.DoubleSide,
      uniforms: { uTime: this.time, uCheer: this.cheer, uAccent: this.accent, uPulse: this.pulse, uLight: { value: new T.Color(mood.sky).multiplyScalar(0.42).add(new T.Color(mood.key).multiplyScalar(0.2)) }, ...fog },
      vertexShader: /* glsl */`
        attribute vec4 aPlace; attribute vec3 aLook;
        uniform float uTime, uCheer;
        varying vec2 vUv; varying vec3 vLook; varying float vD, vUp;
        void main() {
          vUv = uv; vLook = aLook;
          float phase = aLook.x * 6.283;
          // Bobbing, and a wave that runs round when they get excited
          float wave = pow(max(0., sin(aPlace.w * 2. - uTime * 2.4)), 8.) * uCheer;
          float jump = abs(sin(uTime * (3. + aLook.y * 3.) + phase)) * uCheer * step(.35, aLook.z) * .34 + wave * .5;
          vUp = clamp(jump * 3., 0., 1.);
          vec3 p = position;
          p.x += sin(uTime * (.8 + aLook.y) + phase) * .04 * (p.y + .6);
          float s = sin(aPlace.w), k = cos(aPlace.w);
          vec3 w = vec3(p.x * k, p.y + .5 + jump, -p.x * s) + aPlace.xyz;
          vec4 v = viewMatrix * vec4(w, 1.);
          vD = -v.z;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec3 vLook; varying float vD, vUp;
        uniform vec3 uLight, uAccent; uniform float uTime, uPulse, uCheer;
        ${FOG} ${NOISE}
        void main() {
          vec2 p = (vUv - .5) * vec2(.86, 1.25);
          float head = length((p - vec2(sin(uTime * .6 + vLook.x * 40.) * .012, .1)) * vec2(1., .88)) - .098;
          vec2 q = abs(p - vec2(0., -.22)) - vec2(.1, .16);
          float body = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .085;
          vec2 a = vec2(abs(p.x) - .2, p.y - mix(-.2, .17, vUp));           // arms go up when they cheer
          float arm = length(max(abs(a) - vec2(.008, .13), 0.)) - .035;
          // One in nine waves a light stick
          float holds = step(.89, vLook.x);
          float swing = sin(uTime * (1.6 + vLook.y) + vLook.z * 20.) * .5;
          vec2 s = p - vec2(.2, .16);
          s = mat2(cos(swing), -sin(swing), sin(swing), cos(swing)) * s;
          float stick = mix(1., length(max(abs(s - vec2(0., .13)) - vec2(.0, .11), 0.)) - .02, holds);
          float d = min(min(head, body), min(arm, stick));
          if (d > .01) discard;
          vec3 shirt = .5 + .5 * cos(6.283 * (vLook.y + vec3(.0, .33, .62)));
          shirt = mix(vec3(dot(shirt, vec3(.33))), shirt, .5) * mix(.1, .62, vLook.z * vLook.z);
          vec3 skin = mix(vec3(.2, .11, .07), vec3(.72, .5, .38), fract(vLook.x * 7.));
          vec3 hair = mix(vec3(.03, .025, .03), vec3(.22, .13, .07), fract(vLook.y * 9.));
          vec3 c = head < .01 ? mix(skin, hair, step(.125 + .03 * sin(vLook.z * 30.), p.y)) : shirt;
          c *= .3 + .7 * smoothstep(-.42, .2, p.y);                          // shaded by the row in front
          c *= uLight * 3.6;
          // Light from the court catches their edges
          c += (uAccent * .3 + .1) * smoothstep(-.035, .0, d) * smoothstep(-.2, .25, p.y) * (.5 + uPulse * 2.);
          vec3 glow = mix(uAccent, .5 + .5 * cos(6.283 * (vLook.z + vec3(0., .33, .66))), .45);
          if (stick < .01) c = mix(glow, vec3(1.), .25) * (1.7 + uCheer * 1.6);
          gl_FragColor = vec4(haze(c, vD), 1.);
        }`,
    }));
    crowd.frustumCulled = false;
    scene.add(crowd);
  }

  roof(mood, fog) {
    const { scene } = this;
    // Behind everything: a dark vault with glowing ribs
    const vault = new T.Mesh(new T.SphereGeometry(96, 48, 24), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false,
      uniforms: { uLow: { value: new T.Color(mood.back[0]) }, uHigh: { value: new T.Color(mood.back[1]) }, uAccent: this.accent, ...fog },
      vertexShader: 'varying vec3 vP; void main() { vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 vP; uniform vec3 uLow, uHigh, uAccent, uFog;
        void main() {
          float h = clamp(vP.y * 1.5, 0., 1.);
          vec3 c = mix(mix(uFog, uLow, smoothstep(.0, .28, h) * .8), uHigh, smoothstep(.3, .75, h) * .55);
          float a = atan(vP.z, vP.x) * 5.7296;
          float rib = smoothstep(.06, .0, abs(fract(a) - .5) * (.4 + h)) * smoothstep(.12, .4, h);
          c = mix(c, uFog * .55, smoothstep(.2, .16, abs(fract(a) - .5)) * smoothstep(.1, .3, h) * .5);
          c += (uAccent * .25 + .06) * rib;
          gl_FragColor = vec4(c, 1.);
        }`,
    }));
    vault.renderOrder = -10;
    scene.add(vault);

    // Lighting ring above the court
    const metal = new T.MeshStandardMaterial({ color: '#3A4170', roughness: 0.45, metalness: 0.8 });
    for (const [r, y] of [[17, 17.5], [18.4, 18.4]]) {
      const ring = new T.Mesh(new T.TorusGeometry(r, 0.16, 8, 96), metal);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      scene.add(ring);
    }
    const lamps = 20;
    const lamp = new T.InstancedMesh(new T.CylinderGeometry(0.34, 0.5, 0.75, 12), metal, lamps);
    const face = new T.InstancedMesh(new T.CircleGeometry(0.42, 16), new T.MeshBasicMaterial({ color: new T.Color(mood.key).multiplyScalar(7), fog: false }), lamps);
    const helper = new T.Object3D();
    const cone = new T.ConeGeometry(1, 1, 24, 1, true);
    cone.translate(0, -0.5, 0);
    this.beams = [];
    for (let i = 0; i < lamps; i++) {
      const a = (i / lamps) * TAU;
      const from = new T.Vector3(Math.sin(a) * 17.6, 17.4, Math.cos(a) * 17.6);
      const to = new T.Vector3(Math.sin(a) * 3, 0, Math.cos(a) * 3);
      helper.position.copy(from);
      helper.lookAt(to);
      helper.updateMatrix();
      const m = helper.matrix.clone();
      lamp.setMatrixAt(i, m.clone().multiply(new T.Matrix4().makeRotationX(-Math.PI / 2)));
      face.setMatrixAt(i, m.multiply(new T.Matrix4().makeTranslation(0, 0, 0.42)));
      if (i % 2) continue;
      // Light you can see in the haze
      const beam = new T.Mesh(cone, new T.ShaderMaterial({
        transparent: true, depthWrite: false, side: T.BackSide, blending: T.AdditiveBlending,
        uniforms: { uColor: { value: new T.Color(i % 4 ? mood.key : '#8FA3FF') }, uPower: { value: 0.32 * mood.haze }, uTime: this.time },
        vertexShader: 'varying float vH; varying vec3 vN, vV; varying vec3 vW; void main() { vH = -position.y; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 v = viewMatrix * w; vN = normalize(normalMatrix * normal); vV = normalize(-v.xyz); gl_Position = projectionMatrix * v; }',
        fragmentShader: `varying float vH; varying vec3 vN, vV, vW; uniform vec3 uColor; uniform float uPower, uTime; ${NOISE}
          void main() {
            // At the cone's rim vH can land just past 1, and the power of a negative
            // number is undefined: some graphics cards draw it as a blazing white line
            float edge = pow(abs(dot(vN, vV)), 1.6);
            float dust = .65 + .7 * noise(vW.xy * .5 + vec2(uTime * .12, vW.z * .4));
            gl_FragColor = vec4(uColor * uPower * edge * dust * pow(max(0., 1. - vH), 1.4) * smoothstep(0., .04, vH), 1.);
          }`,
      }));
      beam.position.copy(from);
      beam.scale.set(3.4, 23, 3.4);
      beam.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), to.clone().sub(from).normalize());
      beam.userData = { base: beam.quaternion.clone(), phase: i };
      beam.renderOrder = 4;
      scene.add(beam);
      this.beams.push(beam);
    }
    scene.add(lamp, face);
  }

  // Curved displays between the upper tiers, showing moving light, not text
  screens(fog) {
    for (const a of [Math.PI, Math.PI * 0.62, Math.PI * 1.38, 0]) {
      const m = new T.Mesh(new T.CylinderGeometry(41, 41, 5.4, 40, 1, true, a - 0.26, 0.52), new T.ShaderMaterial({
        side: T.BackSide,
        uniforms: { uTime: this.time, uAccent: this.accent, uPulse: this.pulse, ...fog },
        vertexShader: 'varying vec2 vUv; varying float vD; void main() { vUv = uv; vec4 v = modelViewMatrix * vec4(position, 1.); vD = -v.z; gl_Position = projectionMatrix * v; }',
        fragmentShader: `varying vec2 vUv; varying float vD; uniform float uTime, uPulse; uniform vec3 uAccent; ${FOG} ${NOISE}
          void main() {
            vec2 p = (vUv - .5) * vec2(4., 1.);
            float r = length(p);
            float rings = smoothstep(.08, .0, abs(fract(r * 2.2 - uTime * .22) - .5)) * smoothstep(2.1, .2, r);
            float bars = step(.12, fract(vUv.x * 46.)) * step(vUv.y, .16 + .5 * noise(vec2(floor(vUv.x * 46.), uTime * 1.7)) * (1. + uPulse));
            vec3 c = uAccent * (.1 + rings * .9 + bars * .28) + vec3(1.) * uPulse * .5;
            c *= .82 + .18 * step(.25, fract(gl_FragCoord.y * .5));
            float edge = smoothstep(0., .012, vUv.x) * smoothstep(1., .988, vUv.x) * smoothstep(0., .05, vUv.y) * smoothstep(1., .95, vUv.y);
            gl_FragColor = vec4(haze(c * edge * 1.25, vD * .7), 1.);
          }`,
      }));
      m.position.y = 10.6;
      this.scene.add(m);
    }
  }

  // Dust drifting through the light
  motes(detail) {
    const n = Math.round(420 * detail.crowd);
    const at = new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? rnd() * 11 : (rnd() - 0.5) * 34));
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(at, 3));
    const dust = new T.Points(g, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { uTime: this.time, uColor: { value: new T.Color(this.mood.key) } },
      vertexShader: `uniform float uTime; varying float vA; void main() { vec3 p = position; float t = uTime * .16 + p.x * 3.;
        p += vec3(sin(t), sin(t * .7 + p.z) * .7, cos(t * .8)) * .9; p.y = mod(p.y + uTime * .07, 11.);
        vec4 v = viewMatrix * vec4(p, 1.); vA = smoothstep(.5, 4., -v.z) * (.35 + .65 * sin(t * 5.) * sin(t * 5.)); gl_PointSize = clamp(34. / -v.z, 1., 6.); gl_Position = projectionMatrix * v; }`,
      fragmentShader: 'uniform vec3 uColor; varying float vA; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(uColor * vA * .22 * smoothstep(1., 0., d), 1.); }',
    }));
    dust.frustumCulled = false;
    dust.renderOrder = 5;
    this.scene.add(dust);
  }

  // A rough model of the arena's lights, for reflections only
  reflectionRoom(mood) {
    const room = new T.Scene();
    room.background = new T.Color(mood.fog).multiplyScalar(0.8);
    const box = (colour, power, x, y, z, w, h, d) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(colour).multiplyScalar(power) }));
      m.position.set(x, y, z);
      room.add(m);
    };
    for (let i = 0; i < 14; i++) box(mood.key, 9, Math.sin(i / 14 * TAU) * 14, 14, Math.cos(i / 14 * TAU) * 14, 1.5, 0.3, 1.5);
    box('#6D7CFF', 2.2, 0, 5, -28, 30, 1.6, 0.5);
    box('#FF7A7A', 1.6, 24, 7, -12, 0.5, 2, 18);
    box('#6D9CFF', 1.6, -24, 7, 8, 0.5, 2, 18);
    return room;
  }

  /* ---------- Every frame ---------- */

  update(dt, time) {
    this.time.value = time;
    this.pulse.value *= Math.exp(-3.2 * dt);
    this.cheer.value += (0.22 - this.cheer.value) * (1 - Math.exp(-0.7 * dt));
    this.blast.intensity *= Math.exp(-6 * dt);
    this.spots.forEach((s, i) => { s.intensity += (this.spotPower[i] * this.dim - s.intensity) * (1 - Math.exp(-5 * dt)); });
    this.key.intensity += (this.mood.keyPower * this.dim - this.key.intensity) * (1 - Math.exp(-5 * dt));
    this.hemi.intensity += (this.mood.fill * (0.35 + 0.65 * this.dim) - this.hemi.intensity) * (1 - Math.exp(-5 * dt));
    const sway = new T.Quaternion();
    for (const b of this.beams) {
      sway.setFromEuler(new T.Euler(Math.sin(time * 0.23 + b.userData.phase) * 0.09, 0, Math.cos(time * 0.19 + b.userData.phase * 1.7) * 0.09));
      b.quaternion.copy(b.userData.base).premultiply(sway);
    }
  }

  dim = 1;

  // Light thrown by an attack; the crowd and LEDs react too
  react(colour, position, power, excitement = 0.3) {
    this.blast.color.set(colour);
    this.blast.position.copy(position).y += 1.2;
    this.blast.intensity = Math.max(this.blast.intensity, power);
    this.pulse.value = Math.min(1, this.pulse.value + power / 220);
    this.cheer.value = Math.min(1, this.cheer.value + excitement);
  }

  setAccent(colour) { this.accentGoal = colour; this.accent.value.set(colour); }

  dispose() {
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat().filter(Boolean)) {
        for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
        m.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.key.shadow.dispose?.();
  }
}
