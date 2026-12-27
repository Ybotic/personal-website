// Renderer: owns the WebGL context, the meshes and the post-processing chain.
// expansion.js sets the uniforms in `look` each frame, then calls render().

import * as T from '../../vendor/three.min.js';
import * as glsl from './shaders.js';
import { HOLE } from './shards.js';

export const FOV = 50;
const DUST = 34000;
const STREAKS = 900;
const LEVELS = 6; // bloom blur sizes

const u = (value) => ({ value });

export class Engine {
  constructor(canvas) {
    const gl = this.gl = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl.extensions.has('EXT_color_buffer_float')) throw new Error('This GPU cannot render HDR');
    gl.outputColorSpace = T.LinearSRGBColorSpace; // the shaders do their own colour conversion
    gl.autoClear = false;
    gl.setPixelRatio(1);
    this.maxTexture = gl.capabilities.maxTextureSize;

    this.camera = new T.PerspectiveCamera(FOV, 1, 0.1, 1200);
    this.scene = new T.Scene();
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quality = 1;

    // Uniforms shared by several shaders
    const s = this.shared = {
      uTime: u(0), uAspect: u(1), uMass: u(0), uHoleView: u(new T.Vector3()), uHole: u(HOLE),
      uPrevViewProj: u(new T.Matrix4()), uPrevView: u(new T.Matrix4()), uPrevProj: u(new T.Matrix4()),
      uPrevHoleView: u(new T.Vector3()), uCameraRot: u(new T.Matrix3()), uTan: u(new T.Vector2()),
      uEpicentre: u(new T.Vector3()), uForcePos: u(new T.Vector3()), uNebula: u(null),
    };

    const mesh = (geometry, vertexShader, fragmentShader, uniforms, extra = {}) => {
      const m = new T.Mesh(geometry, new T.ShaderMaterial({ glslVersion: T.GLSL3, vertexShader, fragmentShader, uniforms, ...extra }));
      m.frustumCulled = false;
      return m;
    };
    const additive = {
      transparent: true, depthWrite: false, blending: T.CustomBlending, blendEquation: T.AddEquation,
      blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, // alpha 0 adds light, alpha 1 covers
    };
    const none = { depthTest: false, depthWrite: false, blending: T.NoBlending };

    const triangle = new T.BufferGeometry();
    triangle.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const pass = (fragment, uniforms, extra = none) => mesh(triangle, glsl.fullscreen, fragment, uniforms, extra);

    // Sky, traced at a lower resolution and used as the backdrop
    this.sky = pass(glsl.sky, {
      uTime: s.uTime, uMass: s.uMass, uNebula: s.uNebula, uCameraRot: s.uCameraRot, uTan: s.uTan,
      uCamera: u(new T.Vector3()), uDiskRot: u(new T.Matrix3()), uGlow: u(1), uLattice: u(0),
    });
    this.backdrop = pass(glsl.backdrop, {
      uSky: u(null), uCameraRot: s.uCameraRot, uTan: s.uTan, uPrevViewProj: s.uPrevViewProj, uCameraPos: u(this.camera.position),
    });
    this.backdrop.renderOrder = -10;
    this.scene.add(this.backdrop);

    // Hides whatever passes behind the black hole's shadow
    this.shadow = mesh(new T.SphereGeometry(1, 48, 32),
      'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      'layout(location = 0) out vec4 a; layout(location = 1) out vec4 b; void main() { a = b = vec4(0.); }',
      {}, { colorWrite: false });
    this.shadow.position.copy(HOLE);
    this.shadow.renderOrder = -5;
    this.scene.add(this.shadow);

    this.shards = mesh(new T.BufferGeometry(), glsl.shards.vertex, glsl.shards.fragment, {
      ...s, uState: u(null), uPage: u(null), uPaper: u(new T.Vector3()), uSolid: u(0), uLit: u(0), uDim: u(0),
      uDissolve: u(0), uCrack: u(-9), uCrackGlow: u(0), uOrbLight: u(0), uForceColor: u(new T.Vector3()),
    });
    this.scene.add(this.shards);

    const seeds = (n) => new Float32Array(n * 4).map(() => Math.random());
    const dustGeometry = new T.BufferGeometry();
    dustGeometry.setAttribute('position', new T.BufferAttribute(new Float32Array(DUST * 3), 3));
    dustGeometry.setAttribute('aSeed', new T.BufferAttribute(seeds(DUST), 4));
    this.dust = new T.Points(dustGeometry, new T.ShaderMaterial({
      glslVersion: T.GLSL3, vertexShader: glsl.dust.vertex, fragmentShader: glsl.dust.fragment,
      uniforms: { ...s, uForm: u(0), uBurst: u(0), uPixel: u(1), uForce: u(0) }, ...additive,
    }));
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);

    const ribbon = new T.InstancedBufferGeometry();
    ribbon.setAttribute('position', new T.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    ribbon.setAttribute('aSeed', new T.InstancedBufferAttribute(seeds(STREAKS), 4));
    ribbon.instanceCount = STREAKS;
    const streak = (mode, length) => {
      const m = mesh(ribbon, glsl.streaks.vertex, glsl.streaks.fragment, {
        ...s, uTime: u(0), uMode: u(mode), uAmount: u(0), uLength: u(length), uSpan: u(12),
      }, { ...additive, depthTest: false, side: T.DoubleSide });
      m.renderOrder = 5;
      this.scene.add(m);
      return m;
    };
    this.gather = streak(0, 0.07);
    this.warp = streak(1, 0.16);

    const square = new T.BufferGeometry();
    square.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    const ball = () => {
      const m = mesh(square, glsl.energy.vertex, glsl.energy.fragment, {
        uTime: s.uTime, uCentre: u(new T.Vector3()), uSize: u(1), uPower: u(0), uVoid: u(0),
        uInner: u(new T.Vector3(0.7, 0.9, 1)), uOuter: u(new T.Vector3(0.12, 0.3, 1)),
      }, { ...additive, depthTest: false });
      m.renderOrder = 8;
      this.scene.add(m);
      return m;
    };
    this.orb = ball();
    this.hand = ball();

    // Post-processing
    this.down = pass(glsl.down, { uMap: u(null), uTexel: u(new T.Vector2()), uThreshold: u(0) });
    this.up = pass(glsl.up, { uMap: u(null), uBase: u(null), uTexel: u(new T.Vector2()) });
    this.final = pass(glsl.composite, {
      uScene: u(null), uVelocity: u(null), uBloomMap: u(null), uAspect: s.uAspect, uTime: s.uTime,
      uTone: u(0), uBloom: u(0), uShutter: u(0), uFringe: u(0), uInk: u(0), uGrey: u(0), uVignette: u(0), uGrain: u(0),
      uPinch: u(new T.Vector4(0.5, 0.5, 0, 0.3)), uZoom: u(new T.Vector3(0.5, 0.5, 0)), uFlash: u(new T.Vector4()),
      uRings: u(Array.from({ length: 4 }, () => new T.Vector4())),
    });
    this.eyes = pass(glsl.eyes, { uAspect: s.uAspect, uTime: s.uTime, uOpen: u(0), uLid: u(0), uShow: u(0) },
      { transparent: true, depthTest: false, depthWrite: false });

    this.bakeNebula();
    this.viewProj = new T.Matrix4();
  }

  // Everything the timeline animates, by name
  get look() {
    return this.look_ ??= {
      shards: this.shards.material.uniforms, sky: this.sky.material.uniforms, dust: this.dust.material.uniforms,
      gather: this.gather.material.uniforms, warp: this.warp.material.uniforms,
      orb: this.orb.material.uniforms, hand: this.hand.material.uniforms,
      final: this.final.material.uniforms, eyes: this.eyes.material.uniforms, shared: this.shared,
    };
  }

  bakeNebula() {
    const target = new T.WebGLCubeRenderTarget(512, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
    const scene = new T.Scene();
    const globe = new T.Mesh(new T.SphereGeometry(10, 32, 24), new T.ShaderMaterial({
      glslVersion: T.GLSL3, side: T.BackSide, vertexShader: glsl.nebula.vertex, fragmentShader: glsl.nebula.fragment,
    }));
    scene.add(globe);
    new T.CubeCamera(1, 100, target).update(this.gl, scene);
    globe.geometry.dispose();
    globe.material.dispose();
    this.shared.uNebula.value = target.texture;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    // Sharp enough to match the page, but never more than about 4 megapixels
    const full = Math.min(devicePixelRatio, 2, Math.sqrt(4.2e6 / (width * height)));
    const ratio = Math.max(0.5, full * this.quality);
    const w = Math.max(2, Math.round(width * ratio));
    const h = Math.max(2, Math.round(height * ratio));
    this.gl.setSize(w, h, false);
    this.freeTargets();
    const hdr = { type: T.HalfFloatType, depthBuffer: false };
    this.main = new T.WebGLRenderTarget(w, h, { ...hdr, count: 2, depthBuffer: true, samples: this.quality > 0.7 ? 4 : 2 });
    const skyRatio = Math.min(0.75, 1100 / h) * (0.55 + 0.45 * this.quality);
    this.skyTarget = new T.WebGLRenderTarget(Math.ceil(w * skyRatio), Math.ceil(h * skyRatio), hdr);
    this.chain = Array.from({ length: LEVELS }, (_, i) => {
      const size = [Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))];
      return { down: new T.WebGLRenderTarget(...size, hdr), up: i < LEVELS - 1 ? new T.WebGLRenderTarget(...size, hdr) : null };
    });
    this.camera.aspect = this.shared.uAspect.value = width / height;
    this.backdrop.material.uniforms.uSky.value = this.skyTarget.texture;
  }

  freeTargets() {
    this.main?.dispose();
    this.skyTarget?.dispose();
    this.chain?.forEach((l) => { l.down.dispose(); l.up?.dispose(); });
    this.main = this.skyTarget = this.chain = null;
  }

  setPage(page, shards) {
    const uniforms = this.shards.material.uniforms;
    if (page) {
      uniforms.uPage.value?.dispose();
      const map = uniforms.uPage.value = new T.CanvasTexture(page.canvas);
      map.colorSpace = T.NoColorSpace;
      map.minFilter = T.LinearMipmapLinearFilter;
      map.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
      uniforms.uPaper.value.set(...page.paper);
    }
    uniforms.uState.value = shards.texture;
    this.shards.geometry = shards.geometry;
    this.shared.uEpicentre.value.copy(shards.epicentre);
  }

  // The page looks identical through this camera when it stands here
  get homeDistance() { return 5 / Math.tan((FOV / 2) * Math.PI / 180); }

  pass(quad, target) {
    this.gl.setRenderTarget(target);
    this.gl.render(quad, this.flat);
  }

  render({ sky, dissolve }) {
    const { gl, camera, shared, chain } = this;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    shared.uCameraRot.value.setFromMatrix4(camera.matrixWorld);
    const tan = Math.tan((camera.fov / 2) * Math.PI / 180);
    shared.uTan.value.set(tan * camera.aspect, tan);
    shared.uHoleView.value.copy(HOLE).applyMatrix4(camera.matrixWorldInverse);
    this.sky.material.uniforms.uCamera.value.copy(camera.position).sub(HOLE);
    this.dust.material.uniforms.uPixel.value = this.main.height / (2 * tan);
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (this.cut) { this.remember(); this.cut = false; }

    const page = this.shards.material.uniforms;
    page.uDissolve.value = dissolve ? 1 : 0;
    const paper = page.uPaper.value;
    const shade = 1 - page.uDim.value * 0.97;
    gl.setClearColor(new T.Color(paper.x ** 2.2 * shade, paper.y ** 2.2 * shade, paper.z ** 2.2 * shade), 1);

    const mass = shared.uMass.value;
    this.backdrop.visible = sky;
    this.shadow.visible = sky && mass > 0.05;
    this.shadow.scale.setScalar(Math.max(0.01, mass * 2.35));
    this.dust.visible = this.dust.material.uniforms.uForm.value > 0.001;
    for (const m of [this.gather, this.warp]) m.visible = m.material.uniforms.uAmount.value > 0.002;
    for (const m of [this.orb, this.hand]) m.visible = m.material.uniforms.uPower.value > 0.002;

    if (sky) this.pass(this.sky, this.skyTarget);
    gl.setRenderTarget(this.main);
    gl.clear(true, true, false);
    gl.render(this.scene, camera);
    this.remember();

    const f = this.final.material.uniforms;
    if (f.uBloom.value > 0) {
      const d = this.down.material.uniforms;
      let from = this.main.textures[0];
      let size = this.main;
      chain.forEach((level, i) => {
        d.uMap.value = from;
        d.uTexel.value.set(1 / size.width, 1 / size.height);
        d.uThreshold.value = i ? 0 : 1;
        this.pass(this.down, level.down);
        from = level.down.texture;
        size = level.down;
      });
      const up = this.up.material.uniforms;
      for (let i = LEVELS - 2; i >= 0; i--) {
        const small = i === LEVELS - 2 ? chain[i + 1].down : chain[i + 1].up;
        up.uMap.value = small.texture;
        up.uTexel.value.set(1 / small.width, 1 / small.height);
        up.uBase.value = chain[i].down.texture;
        this.pass(this.up, chain[i].up);
      }
    }
    f.uScene.value = this.main.textures[0];
    f.uVelocity.value = this.main.textures[1];
    f.uBloomMap.value = chain[0].up.texture;
    this.pass(this.final, null);
    if (this.eyes.material.uniforms.uShow.value > 0) this.pass(this.eyes, null);
  }

  // Last frame's camera, for motion blur
  remember() {
    const { shared, camera } = this;
    shared.uPrevViewProj.value.copy(this.viewProj);
    shared.uPrevView.value.copy(camera.matrixWorldInverse);
    shared.uPrevProj.value.copy(camera.projectionMatrix);
    shared.uPrevHoleView.value.copy(shared.uHoleView.value);
  }

  // Compile every shader up front, so nothing stutters mid-sequence
  async warmUp() {
    if (this.warm) return;
    this.resize(64, 64);
    const all = [this.sky, this.down, this.up, this.final, this.eyes];
    await Promise.all([this.gl.compileAsync(this.scene, this.camera), ...all.map((m) => this.gl.compileAsync(m, this.flat))]);
    // Drivers finish compiling at the first draw, so draw everything once, tiny
    const l = this.look;
    l.dust.uForm.value = l.gather.uAmount.value = l.warp.uAmount.value = 1;
    l.orb.uPower.value = l.hand.uPower.value = l.final.uBloom.value = l.eyes.uShow.value = 1;
    this.render({ sky: true });
    l.eyes.uShow.value = 0;
    this.warm = true;
  }

  // Free the big buffers between uses; the compiled shaders stay ready
  rest() {
    this.freeTargets();
    const uniforms = this.shards.material.uniforms;
    uniforms.uPage.value?.dispose();
    uniforms.uPage.value = null;
  }
}
