// A Pokémon in the arena: its animated sprite on an upright plane that faces
// the camera, lit by the stadium, casting its own silhouette as a shadow.

import * as T from '../../../vendor/three.min.js';
import { loadGif, enlarge } from './gif.js';
import { clamp, ease, rand, pick } from './clock.js';

const PX = 0.0268;     // metres per sprite pixel
const TALLEST = 3.5;
const SHORTEST = 1.25;

// Pokémon that don't stand on the ground
const HOVER = new Set(`vivillonfancy vivillon pelipper volcarona sinistcha froslassmega froslass glimmora glimmoramega latias latiasmega latios latiosmega
  chandelure chandeluremega runerigus whimsicott corviknight hydreigon dragapult talonflame aerodactylmega aerodactyl rotomwash rotomheat charizardmegay charizardmegax charizard
  salamencemega salamence regieleki metagrossmega aegislash gengar gengarmega skarmorymega skarmory gardevoirmega floettemega floetteeternal alakazammega staraptor staraptormega raichumegax raichumegay
  basculegion basculegionf gholdengo polteageist`.split(/\s+/));

const vertexShader = /* glsl */`
  uniform float uTime, uPhase, uBreath, uSway, uPixel;
  uniform vec2 uSize;
  varying vec2 vUv;
  varying float vD, vH;
  varying vec3 vW;
  void main() {
    vUv = uv;
    vec3 p = position;                          // x: -.5..5, y: 0..1, feet at 0
    float breath = sin(uTime * 2.1 + uPhase) * uBreath;
    p.y *= 1. + breath * .016;
    p.x *= 1. - breath * .011 * (1. - abs(p.y - .5));
    p.x += (sin(uTime * 1.05 + uPhase) * .013 + sin(uTime * .43 + uPhase * 2.) * .009) * p.y * p.y * uBreath + uSway * p.y * p.y;
    vH = p.y;
    vec4 w = modelMatrix * vec4(p.x * uSize.x, p.y * uSize.y, 0., 1.);
    vW = w.xyz;
    vec4 v = viewMatrix * w;
    vD = -v.z;
    gl_Position = projectionMatrix * v;
  }
`;

const fragmentShader = /* glsl */`
  uniform sampler2D uMap;
  uniform vec2 uTexel;
  uniform vec3 uSky, uGround, uKey, uKeyDir, uRimA, uRimB, uFog, uGlow, uBlast, uBlastPos, uAura;
  uniform float uFogDepth, uGlowing, uGrey, uFade, uTime, uShadeSide, uMirror;
  varying vec2 vUv;
  varying float vD, vH;
  varying vec3 vW;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  vec3 linear(vec3 c) { return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
  float a(vec2 o) { return textureLod(uMap, vUv + o * uTexel, 3.6).a; }
  void main() {
    // A small blur, then a firm edge: rounds off the pixel staircase
    vec2 e = uTexel * .95;
    vec4 t = textureLod(uMap, vUv, 0.) * .28
      + (textureLod(uMap, vUv + vec2(e.x, 0.), 0.) + textureLod(uMap, vUv - vec2(e.x, 0.), 0.) + textureLod(uMap, vUv + vec2(0., e.y), 0.) + textureLod(uMap, vUv - vec2(0., e.y), 0.)) * .12
      + (textureLod(uMap, vUv + e, 0.) + textureLod(uMap, vUv - e, 0.) + textureLod(uMap, vUv + vec2(e.x, -e.y), 0.) + textureLod(uMap, vUv + vec2(-e.x, e.y), 0.)) * .06;
    float edge = max(fwidth(t.a) * .75, .08);
    float alpha = smoothstep(.5 - edge, .5 + edge, t.a);
    if (alpha < .02) discard;
    vec3 c = linear(clamp(t.rgb / max(t.a, .02), 0., 1.));

    // Rounded normals, guessed from how close the outline is
    vec2 n = vec2(a(vec2(-9., 0.)) - a(vec2(9., 0.)), a(vec2(0., -9.)) - a(vec2(0., 9.)));
    vec3 N = normalize(vec3(n, .8));
    float key = clamp(dot(N, uKeyDir) * .62 + .5, 0., 1.35);
    vec3 light = mix(uGround, uSky, N.y * .5 + .5) + uKey * key;
    light *= mix(.72, 1.06, smoothstep(0., .42, vH));           // darker near the floor
    vec3 lit = c * light;

    // Coloured light from the spots behind
    float rim = smoothstep(.25, .95, length(n));
    lit += (uRimA * smoothstep(.0, .8, N.x) + uRimB * smoothstep(.0, .8, -N.x)) * rim * (.1 + c * .8);

    // Attacks light up whoever is near them
    vec3 d = uBlastPos - vW;
    lit += c * uBlast / (1. + dot(d, d) * .16);
    lit += uAura * (rim * 1.6 + .12);

    lit = mix(lit, vec3(dot(lit, vec3(.3, .55, .15))) * .7, uGrey);
    lit = mix(lit, uGlow, uGlowing);
    lit = mix(uFog, lit, exp(-uFogDepth * uFogDepth * vD * vD));

    if (uFade > 0.) {
      float edgeAt = vH * .75 + hash(floor(vUv / uTexel / 5.)) * .3 - uFade * 1.15;
      if (edgeAt < 0.) discard;
      lit += uGlow * smoothstep(.09, 0., edgeAt) * 2.5;
    }
    if (uMirror > .5) {
      float m = .2 * pow(1. - vH, 2.2) * alpha;
      gl_FragColor = vec4(lit * m, m);
    } else gl_FragColor = vec4(lit, alpha);
  }
`;

let plane = null;

export class Actor {
  constructor(stage, { x, z, back = false, face = 1 }) {
    this.stage = stage;
    this.home = new T.Vector3(x, 0, z);
    this.back = back;
    this.offset = new T.Vector3();
    this.squash = 1;
    this.tilt = 0;
    this.lift = 0;
    this.size = new T.Vector2(1, 1);
    this.phase = rand(0, 6);
    this.next = rand(3, 7);
    this.shown = false;
    this.restless = 1;
    this.scale = 1;

    plane ??= new T.PlaneGeometry(1, 1, 6, 10).translate(0, 0.5, 0);
    const mood = stage.stadium.mood;
    const c = (hex, k = 1) => new T.Color(hex).multiplyScalar(k);
    const u = this.u = {
      uMap: { value: null }, uTexel: { value: new T.Vector2() }, uSize: { value: this.size },
      uTime: stage.stadium.time, uPhase: { value: this.phase }, uBreath: { value: 1 }, uSway: { value: 0 }, uPixel: { value: 1 },
      uSky: { value: c(mood.sky, 0.32).lerp(c('#FFFFFF', 0.52), 0.55) }, uGround: { value: c(mood.ground, 0.62) }, uKey: { value: c(mood.key, 0.82) }, uKeyDir: { value: new T.Vector3(-0.52, 0.6, 0.61) },
      uRimA: { value: c('#FF8F86', 0.55) }, uRimB: { value: c('#86A4FF', 0.8) },
      uFog: { value: c(mood.fog) }, uFogDepth: { value: mood.fogDepth },
      uGlow: { value: new T.Color(3, 3, 3.4) }, uGlowing: { value: 0 }, uGrey: { value: 0 }, uFade: { value: 0 },
      uBlast: { value: new T.Color(0, 0, 0) }, uBlastPos: { value: stage.stadium.blast.position }, uAura: { value: new T.Color(0, 0, 0) },
      uShadeSide: { value: face }, uMirror: { value: 0 },
    };
    this.keyBase = u.uKey.value.clone();
    this.mesh = new T.Mesh(plane, new T.ShaderMaterial({ vertexShader, fragmentShader, uniforms: u, alphaToCoverage: true, side: T.DoubleSide }));
    this.mesh.renderOrder = 2;

    // Faint reflection in the court: drawn over the floor, under everyone
    this.mirror = new T.Mesh(plane, new T.ShaderMaterial({
      vertexShader, fragmentShader, uniforms: { ...u, uMirror: { value: 1 } }, side: T.DoubleSide, depthTest: false, depthWrite: false,
      blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
    }));
    this.mirror.renderOrder = 1;

    // Soft darkness where it touches the ground
    this.contact = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({
      depthWrite: false, depthTest: false, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      uniforms: { uDark: { value: 0.75 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 vUv; uniform float uDark; void main() { float d = length(vUv - .5) * 2.; float a = (pow(max(0., 1. - d), 1.7) * .75 + smoothstep(.55, .0, d) * .45) * uDark; gl_FragColor = vec4(vec3(.006, .008, .03) * a, a); }',
    }));
    this.contact.rotation.x = -Math.PI / 2;
    this.contact.renderOrder = 1;

    // Unseen, but casts the sprite's shape in the key light
    this.caster = new T.Mesh(plane, new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: T.DoubleSide }));
    this.caster.customDepthMaterial = new T.MeshDepthMaterial({ alphaTest: 0.5, side: T.DoubleSide });
    this.caster.castShadow = true;

    this.parts = [this.mesh, this.mirror, this.contact, this.caster];
    this.parts.forEach((m) => { m.visible = false; m.frustumCulled = false; stage.stadium.scene.add(m); });
  }

  /* ---------- Sprite ---------- */

  async load(species, urls) {
    const art = await loadGif(urls);
    if (this.gone) return;
    this.species = species;
    this.art = art;
    const w = art.width * 2 + 4;
    const h = art.height * 2 + 4;
    this.pixels = new Uint8Array(w * h * 4);
    this.texture?.dispose();
    const t = this.texture = new T.DataTexture(this.pixels, w, h, T.RGBAFormat);
    t.magFilter = T.LinearFilter;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    this.u.uMap.value = t;
    this.u.uTexel.value.set(1 / w, 1 / h);
    const depth = this.caster.customDepthMaterial;
    depth.map = t;
    depth.needsUpdate = true;
    this.frame = -1;
    this.due = 0;
    const tall = art.height * PX;
    const k = clamp(tall, SHORTEST, TALLEST) / tall;
    this.size.set(w / 2 * PX * k, h / 2 * PX * k);
    this.hover = HOVER.has(species.id) ? 0.34 : 0;
    this.advance(0);
  }

  // A blank sprite, far below the court
  stand() {
    const t = this.texture = new T.DataTexture(new Uint8Array(4), 1, 1, T.RGBAFormat);
    t.needsUpdate = true;
    this.u.uMap.value = t;
    this.caster.customDepthMaterial.map = t;
    this.parts.forEach((m) => { m.position.y = -40; });
    this.show(true);
  }

  advance(dt) {
    if (!this.art) return;
    const { frames, width, height } = this.art;
    this.due -= dt * 1000;
    if (this.due > 0) return;
    this.frame = (this.frame + 1) % frames.length;
    this.due = Math.max(this.due + frames[this.frame].delay, 12);
    enlarge(frames[this.frame].data, width, height, this.pixels);
    this.texture.needsUpdate = true;
  }

  show(on) {
    this.shown = on;
    this.parts.forEach((m) => { m.visible = on; });
  }

  reset() {
    this.offset.set(0, 0, 0);
    this.squash = 1;
    this.tilt = 0;
    Object.assign(this.u.uGlowing, { value: 0 });
    this.u.uGrey.value = this.u.uFade.value = this.u.uSway.value = 0;
    this.u.uBreath.value = 1;
    this.fallen = false;
  }

  /* ---------- Where it is ---------- */

  get height() { return this.size.y * this.scale; }
  // Middle of the body
  centre(out = new T.Vector3()) { return out.copy(this.home).add(this.offset).setY(this.lift + this.offset.y + this.height * 0.5); }
  feet(out = new T.Vector3()) { return out.copy(this.home).add(this.offset).setY(0.02); }
  // Where its attacks come from: a little in front of the body
  muzzle(toward, out = new T.Vector3()) {
    this.centre(out);
    return out.add(new T.Vector3().copy(toward).sub(out).setY(0).normalize().multiplyScalar(this.size.x * 0.32)).add(new T.Vector3(0, this.height * 0.06, 0));
  }

  /* ---------- Every frame ---------- */

  update(dt, camera) {
    if (!this.shown || !this.art) return;
    const { stage } = this;
    const time = stage.stadium.time.value;
    this.advance(stage.calm ? 0 : dt);
    this.lift = this.hover ? this.hover + Math.sin(time * 1.5 + this.phase) * 0.085 : 0;
    if (!stage.calm && !this.busy && !this.fallen) this.fidget(dt);

    const at = this.mesh.position.copy(this.home).add(this.offset);
    at.y += this.lift;
    const s = this.scale;
    this.mesh.scale.set(s * (2 - this.squash), s * this.squash, 1);
    this.mesh.quaternion.copy(camera.quaternion);
    if (this.tilt) this.mesh.rotateZ(this.tilt);

    this.mirror.position.set(at.x, -at.y - 0.02, at.z);
    this.mirror.scale.set(this.mesh.scale.x, -this.mesh.scale.y, 1);
    this.mirror.quaternion.setFromAxisAngle(UP, Math.atan2(camera.position.x - at.x, camera.position.z - at.z));

    const air = clamp(at.y / 2.6);
    this.contact.position.set(at.x, 0.012, at.z + 0.05);
    this.contact.scale.set(this.size.x * s * (0.92 + air * 0.5), this.size.x * s * (0.42 + air * 0.25), 1);
    this.contact.material.uniforms.uDark.value = (0.8 - air * 0.62) * (1 - this.u.uFade.value) * (1 - this.u.uGlowing.value * 0.7);

    this.caster.position.copy(at);
    this.caster.scale.set(this.size.x * this.mesh.scale.x, this.size.y * this.mesh.scale.y, 1);
    this.caster.quaternion.copy(this.mirror.quaternion);
    this.caster.visible = this.u.uFade.value < 0.6;

    const { blast } = stage.stadium;
    this.u.uBlast.value.copy(blast.color).multiplyScalar(blast.intensity * 0.034);
    this.u.uKey.value.copy(this.keyBase).multiplyScalar(0.35 + 0.65 * stage.stadium.key.intensity / stage.stadium.mood.keyPower);
  }

  // Now and then: a hop, a lean, a shuffle
  fidget(dt) {
    this.next -= dt * this.restless;
    if (this.next > 0) return;
    this.next = rand(4.5, 10);
    const { clock } = this.stage;
    const act = pick(this.hover ? ['rise', 'lean', 'drift'] : ['hop', 'lean', 'stretch', 'shuffle']);
    this.idle = act;
    const still = () => this.busy || this.fallen;
    if (act === 'hop') clock.tween(0.5, (_, x) => { if (still()) return; this.offset.y = Math.sin(x * Math.PI) * 0.24; this.squash = 1 + Math.sin(x * Math.PI * 2) * 0.05; }, ease.linear);
    if (act === 'rise') clock.tween(1.5, (_, x) => { if (!still()) this.offset.y = Math.sin(x * Math.PI) * 0.3; }, ease.linear);
    if (act === 'lean') { const d = pick([-1, 1]) * 0.06; clock.tween(1.5, (_, x) => { if (!still()) this.u.uSway.value = Math.sin(x * Math.PI) * d; }, ease.linear); }
    if (act === 'stretch') clock.tween(1.1, (_, x) => { if (!still()) this.squash = 1 + Math.sin(x * Math.PI) * 0.045 - Math.sin(x * Math.PI * 2) * 0.03; }, ease.linear);
    if (act === 'shuffle' || act === 'drift') { const d = pick([-1, 1]) * 0.17; clock.tween(act === 'drift' ? 2.4 : 1.3, (_, x) => { if (!still()) this.offset.x = Math.sin(x * Math.PI) * d; }, ease.linear); }
  }

  /* ---------- Acting ---------- */

  // Take over from the idle movements while doing something
  async act(run) {
    this.busy = (this.busy ?? 0) + 1;
    try { await run(); } finally {
      this.busy--;
      if (!this.busy && !this.fallen) { this.offset.set(0, 0, 0); this.squash = 1; this.tilt = 0; this.u.uSway.value = 0; }
    }
  }

  dispose() {
    this.gone = true;
    this.texture?.dispose();
    this.parts.forEach((m) => { m.removeFromParent(); m.material.dispose(); });
    this.caster.customDepthMaterial.dispose();
  }
}

const UP = new T.Vector3(0, 1, 0);
