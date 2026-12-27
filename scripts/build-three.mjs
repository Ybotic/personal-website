// Rebuilds site/vendor/three.min.js with only the parts the site uses
// (js/domain/ and js/battle/).
//   npm i --no-save three@0.188.0
//   bun scripts/build-three.mjs
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const parts = `
  WebGLRenderer WebGLRenderTarget WebGLCubeRenderTarget CubeCamera PMREMGenerator Scene Group Object3D
  PerspectiveCamera OrthographicCamera Mesh Points InstancedMesh BufferGeometry InstancedBufferGeometry
  BufferAttribute InstancedBufferAttribute SphereGeometry PlaneGeometry CircleGeometry RingGeometry
  CylinderGeometry ConeGeometry BoxGeometry TorusGeometry LatheGeometry IcosahedronGeometry
  ShaderMaterial MeshBasicMaterial MeshStandardMaterial MeshDepthMaterial
  HemisphereLight DirectionalLight SpotLight PointLight FogExp2 Raycaster
  Texture DataTexture CanvasTexture DepthTexture Vector2 Vector3 Vector4 Matrix3 Matrix4 Quaternion Euler Color
  GLSL3 HalfFloatType FloatType UnsignedByteType UnsignedIntType RGBAFormat DepthFormat
  NearestFilter LinearFilter LinearMipmapLinearFilter RepeatWrapping
  NoColorSpace SRGBColorSpace LinearSRGBColorSpace PCFShadowMap NoToneMapping
  NoBlending NormalBlending AdditiveBlending CustomBlending OneFactor OneMinusSrcAlphaFactor AddEquation
  FrontSide BackSide DoubleSide DynamicDrawUsage
`.trim().split(/\s+/);

const result = await Bun.build({
  entrypoints: ['entry'],
  minify: true,
  target: 'browser',
  format: 'esm',
  plugins: [{
    name: 'entry',
    setup(build) {
      build.onResolve({ filter: /^entry$/ }, () => ({ path: 'entry', namespace: 'virtual' }));
      build.onLoad({ filter: /.*/, namespace: 'virtual' }, () => ({ contents: `export { ${parts.join(', ')} } from 'three';`, loader: 'js', resolveDir: resolve('.') }));
    },
  }],
});
if (!result.success) throw new AggregateError(result.logs);
const code = await result.outputs[0].text();
writeFileSync(new URL('../site/vendor/three.min.js', import.meta.url).pathname, `/*! three.js r188 | MIT License | Copyright 2010-2026 three.js authors | https://threejs.org
   Trimmed to the classes this site uses, by scripts/build-three.mjs */
${code}`);
console.log(`${(code.length / 1e3).toFixed(0)} kB, ${(Bun.gzipSync(Buffer.from(code)).length / 1e3).toFixed(0)} kB gzipped`);
