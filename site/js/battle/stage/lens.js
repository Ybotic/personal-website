// Renders the scene and finishes the picture: bloom, depth of field, warped
// space, flashes, vignette and colour.

import * as T from '../../../vendor/three.min.js';

const VERTEX = 'out vec2 vUv; void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';

const DOWN = /* glsl */`
  in vec2 vUv; out vec4 o;
  uniform sampler2D uMap; uniform vec2 uTexel; uniform float uThreshold;
  vec3 tap(vec2 d) {
    vec3 c = min(textureLod(uMap, vUv + d * uTexel, 0.).rgb, 24.);
    float l = max(c.r, max(c.g, c.b));
    return uThreshold > 0. ? c * max(0., l - uThreshold) / max(l, 1e-4) : c;
  }
  void main() {
    o = vec4(tap(vec2(0.)) * .25 + (tap(vec2(-1.)) + tap(vec2(1., -1.)) + tap(vec2(-1., 1.)) + tap(vec2(1.))) * .125
      + (tap(vec2(-2., 0.)) + tap(vec2(2., 0.)) + tap(vec2(0., -2.)) + tap(vec2(0., 2.))) * .0625, 1.);
  }`;
const UP = /* glsl */`
  in vec2 vUv; out vec4 o;
  uniform sampler2D uMap, uBase; uniform vec2 uTexel;
  void main() {
    vec2 t = uTexel;
    vec3 c = textureLod(uMap, vUv, 0.).rgb * 4.;
    c += (textureLod(uMap, vUv + vec2(t.x, 0.), 0.).rgb + textureLod(uMap, vUv - vec2(t.x, 0.), 0.).rgb + textureLod(uMap, vUv + vec2(0., t.y), 0.).rgb + textureLod(uMap, vUv - vec2(0., t.y), 0.).rgb) * 2.;
    c += textureLod(uMap, vUv + t, 0.).rgb + textureLod(uMap, vUv - t, 0.).rgb + textureLod(uMap, vUv + vec2(t.x, -t.y), 0.).rgb + textureLod(uMap, vUv + vec2(-t.x, t.y), 0.).rgb;
    o = vec4(textureLod(uBase, vUv, 0.).rgb + c / 16. * .9, 1.);
  }`;
// The background alone, blurred: anything in focus is left out so it can't smear
const FAR = /* glsl */`
  in vec2 vUv; out vec4 o;
  uniform sampler2D uMap, uDepth; uniform vec2 uTexel, uPlanes, uFocus; uniform float uFirst;
  float away(vec2 p) { float z = textureLod(uDepth, p, 0.).r; return uPlanes.x * uPlanes.y / (uPlanes.y - z * (uPlanes.y - uPlanes.x)); }
  void main() {
    vec4 sum = vec4(0.);
    for (int i = 0; i < 13; i++) {
      float a = float(i) * 2.4, r = sqrt(float(i) / 13.) * (uFirst > .5 ? 2.6 : 1.7);
      vec2 p = vUv + vec2(cos(a), sin(a)) * r * uTexel;
      vec4 c = min(textureLod(uMap, p, 0.), 9.);
      if (uFirst > .5) c = vec4(c.rgb, 1.) * (.002 + smoothstep(uFocus.x, uFocus.y, away(p)));
      sum += c;
    }
    o = uFirst > .5 ? vec4(sum.rgb / 13., sum.a / 13.) : sum / 13.;
  }`;
const FINAL = /* glsl */`
  in vec2 vUv; out vec4 o;
  uniform sampler2D uScene, uDepth, uBloom, uFar;
  uniform vec2 uPlanes, uFocus;
  uniform float uAspect, uTime, uZoom, uVignette, uGrey, uDof, uShade, uFringe, uGrain;
  uniform vec2 uZoomAt;
  uniform vec4 uFlash, uWarps[5];    // warp: x, y, radius, strength
  uniform vec4 uKinds;               // (unused by most) heat shimmer amount in x
  uniform vec3 uTint;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
  vec3 screen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
  void main() {
    vec2 sq = vec2(uAspect, 1.), at = vUv;
    for (int i = 0; i < 5; i++) {
      vec4 w = uWarps[i];
      if (w.w == 0.) continue;
      vec2 d = (vUv - w.xy) * sq;
      float r = length(d) + 1e-5;
      // A travelling ripple with a pinch at its heart
      float ring = exp(-pow(abs(r - w.z) / (.03 + w.z * .22), 2.));
      at -= d / r / sq * ring * w.w * .017 * smoothstep(0., .05, r);
      at -= d / sq * exp(-r * r / (w.z * w.z * .5 + .004)) * w.w * .05;
    }
    if (uKinds.x > 0.) {
      float heat = uKinds.x * smoothstep(uKinds.w, 0., length((vUv - uKinds.yz) * sq));
      at += vec2(noise(vUv * vec2(40., 22.) - vec2(0., uTime * 5.)) - .5, noise(vUv * vec2(34., 26.) - vec2(9., uTime * 6.)) - .5) * heat * .016;
    }

    vec3 c = vec3(0.);
    vec2 pull = (at - uZoomAt) * uZoom, split = (vUv - .5) * dot(vUv - .5, vUv - .5) * uFringe;
    float n = 0.;
    int taps = uZoom > .001 ? 8 : 1;
    for (int i = 0; i < 8; i++) {
      if (i >= taps) break;
      vec2 p = at - pull * (float(i) + hash(gl_FragCoord.xy + uTime)) / 8. * step(1.5, float(taps));
      c += vec3(textureLod(uScene, p + split, 0.).r, textureLod(uScene, p, 0.).g, textureLod(uScene, p - split, 0.).b);
      n += 1.;
    }
    c /= n;

    if (uDof > 0.) {
      float z = textureLod(uDepth, at, 0.).r;
      float d = uPlanes.x * uPlanes.y / (uPlanes.y - z * (uPlanes.y - uPlanes.x));
      vec4 far = textureLod(uFar, at, 0.);
      c = mix(c, far.rgb / max(far.a, .001), smoothstep(uFocus.x, uFocus.y, d) * uDof);
    }
    c += textureLod(uBloom, at, 0.).rgb * .115;
    c = mix(c, vec3(dot(c, vec3(.25, .6, .15))) * vec3(.72, .78, 1.05), uGrey);
    c *= uTint * (1. - uShade);
    vec2 v = (vUv - .5) * vec2(1.05, 1.18);
    c *= 1. - uVignette * smoothstep(.18, .82, dot(v, v) * 1.9);
    // Colours stay true until they get very bright, then roll off softly
    vec3 over = max(c - .72, 0.);
    c = min(c, .72) + .28 * (1. - exp(-over / .42));
    c = screen(c);
    c = mix(c, uFlash.rgb, uFlash.a);
    c += (hash(gl_FragCoord.xy + fract(uTime) * 91.) - .5) * uGrain;
    o = vec4(c, 1.);
  }`;

const LEVELS = 5;

export class Lens {
  constructor(renderer) {
    this.gl = renderer;
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const triangle = new T.BufferGeometry();
    triangle.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const v2 = (x = 0, y = 0) => new T.Vector2(x, y);
    const pass = (fragmentShader, uniforms) => {
      const m = new T.Mesh(triangle, new T.ShaderMaterial({
        glslVersion: T.GLSL3, vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, blending: T.NoBlending,
        uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
      }));
      m.frustumCulled = false;
      return m;
    };
    this.planes = v2(0.3, 220);
    this.focus = v2(24, 44);
    this.down = pass(DOWN, { uMap: null, uTexel: v2(), uThreshold: 0 });
    this.up = pass(UP, { uMap: null, uBase: null, uTexel: v2() });
    this.far = pass(FAR, { uMap: null, uDepth: null, uTexel: v2(), uPlanes: this.planes, uFocus: this.focus, uFirst: 1 });
    this.final = pass(FINAL, {
      uScene: null, uDepth: null, uBloom: null, uFar: null, uPlanes: this.planes, uFocus: this.focus, uAspect: 1, uTime: 0,
      uZoom: 0, uZoomAt: v2(0.5, 0.5), uVignette: 0.42, uGrey: 0, uDof: 1, uShade: 0, uFringe: 0.004, uGrain: 0.018,
      uFlash: new T.Vector4(1, 1, 1, 0), uWarps: Array.from({ length: 5 }, () => new T.Vector4()), uKinds: new T.Vector4(), uTint: new T.Color(1, 1, 1),
    });
    this.quads = [this.down, this.up, this.far, this.final];
    this.look = this.final.material.uniforms;
    this.ripples = [];
  }

  resize(width, height, ratio, { samples, dof }) {
    this.free();
    const w = Math.max(2, Math.round(width * ratio));
    const h = Math.max(2, Math.round(height * ratio));
    this.gl.setSize(w, h, false);
    const hdr = { type: T.HalfFloatType, depthBuffer: false };
    this.main = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples });
    this.main.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType);
    this.chain = Array.from({ length: LEVELS }, (_, i) => {
      const size = [Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))];
      return { down: new T.WebGLRenderTarget(...size, hdr), up: i < LEVELS - 1 ? new T.WebGLRenderTarget(...size, hdr) : null };
    });
    this.dof = dof;
    this.blur = dof ? [0, 1].map(() => new T.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2), hdr)) : null;
    this.look.uAspect.value = width / height;
    this.look.uDof.value = dof ? 1 : 0;
  }

  free() {
    this.main?.depthTexture.dispose();
    this.main?.dispose();
    this.chain?.forEach((l) => { l.down.dispose(); l.up?.dispose(); });
    this.blur?.forEach((t) => t.dispose());
  }

  pass(quad, target) {
    this.gl.setRenderTarget(target);
    this.gl.render(quad, this.flat);
  }

  // A ripple through space, in screen coordinates 0..1
  ripple(at, strength, speed = 0.7) {
    this.ripples.push({ x: at.x, y: at.y, strength, speed, age: 0 });
    if (this.ripples.length > 5) this.ripples.shift();
  }

  render(scene, camera, dt, time) {
    const { gl, main, chain, look } = this;
    this.ripples = this.ripples.filter((r) => (r.age += dt) < 0.9);
    look.uWarps.value.forEach((v, i) => {
      const r = this.ripples[i];
      if (r) v.set(r.x, r.y, 0.02 + r.age * r.speed, r.strength * (1 - r.age / 0.9) ** 2); else v.set(0, 0, 0, 0);
    });
    look.uTime.value = time;
    this.planes.set(camera.near, camera.far);

    gl.setRenderTarget(main);
    gl.clear();
    gl.render(scene, camera);

    const d = this.down.material.uniforms;
    let from = main;
    chain.forEach((level, i) => {
      d.uMap.value = from.texture;
      d.uTexel.value.set(1 / from.width, 1 / from.height);
      d.uThreshold.value = i ? 0 : 1.05;
      this.pass(this.down, level.down);
      from = level.down;
    });
    const u = this.up.material.uniforms;
    for (let i = LEVELS - 2; i >= 0; i--) {
      const small = i === LEVELS - 2 ? chain[i + 1].down : chain[i + 1].up;
      u.uMap.value = small.texture;
      u.uTexel.value.set(1 / small.width, 1 / small.height);
      u.uBase.value = chain[i].down.texture;
      this.pass(this.up, chain[i].up);
    }
    if (this.dof) {
      const f = this.far.material.uniforms;
      f.uDepth.value = main.depthTexture;
      f.uMap.value = main.texture;
      f.uTexel.value.set(1 / this.blur[0].width, 1 / this.blur[0].height);
      f.uFirst.value = 1;
      this.pass(this.far, this.blur[0]);
      f.uMap.value = this.blur[0].texture;
      f.uFirst.value = 0;
      this.pass(this.far, this.blur[1]);
      look.uFar.value = this.blur[1].texture;
    }
    look.uScene.value = main.texture;
    look.uDepth.value = main.depthTexture;
    look.uBloom.value = chain[0].up.texture;
    this.pass(this.final, null);
  }

  dispose() {
    this.free();
    for (const m of this.quads) m.material.dispose();
  }
}
