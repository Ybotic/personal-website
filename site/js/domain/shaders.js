// All GLSL for the domain. Scene shaders write two targets:
//   0: light (linear, HDR)   1: screen-space velocity, for motion blur

const noise = /* glsl */`
  float hash(vec3 p) {
    p = fract(p * vec3(.1031, .1030, .0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  vec3 hash3(vec3 p) {
    p = fract(p * vec3(.1031, .1030, .0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
  float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float s = 0., a = .5;
    for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; }
    return s;
  }
`;

const colour = /* glsl */`
  vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
  vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
`;

// Light from things behind the black hole bends around it
const lens = /* glsl */`
  uniform vec3 uHoleView, uPrevHoleView;
  uniform float uMass;
  vec3 bend(vec3 v, vec3 hole) {
    float behind = max(0., hole.z - v.z);
    if (uMass < .01 || behind <= 0.) return v;
    vec2 centre = hole.xy * (v.z / hole.z);
    vec2 off = v.xy - centre;
    float b = length(off) + 1e-4;
    float e2 = uMass * behind * 1.6;
    return vec3(centre + off / b * (b + sqrt(b * b + 4. * e2)) * .5, v.z);
  }
`;

const outputs = /* glsl */`
  layout(location = 0) out vec4 oColor;
  layout(location = 1) out vec4 oVelocity;
`;

export const fullscreen = /* glsl */`
  out vec2 vUv;
  void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }
`;

/* ---------- Nebula, baked once into a cube map ---------- */
export const nebula = {
  vertex: /* glsl */`
    out vec3 vDir;
    void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
  `,
  fragment: /* glsl */`
    in vec3 vDir;
    out vec4 oColor;
    ${noise}
    void main() {
      vec3 d = normalize(vDir);
      vec3 q = vec3(fbm(d * 2.1 + 3.), fbm(d * 2.1 + 11.), fbm(d * 2.1 + 27.));
      float a = fbm(d * 2.6 + q * 2.4);
      float b = fbm(d * 4.2 - q * 1.9 + 40.);
      float dust = fbm(d * 7. + q * 3. + 80.);
      vec3 c = vec3(.004, .005, .016);
      c += vec3(.05, .12, .75) * pow(smoothstep(.38, .82, a), 1.8) * 1.1;
      c += vec3(.48, .07, .95) * pow(smoothstep(.42, .8, b), 2.) * .9;
      c += vec3(.95, .25, .75) * pow(smoothstep(.5, .85, a * b * 2.1), 3.) * .7;
      c += vec3(.25, .75, 1.) * pow(smoothstep(.52, .8, a), 4.) * .8;
      c *= mix(.25, 1.15, smoothstep(.62, .32, dust));
      oColor = vec4(c, 1.);
    }
  `,
};

/* ---------- Sky: light rays traced around a black hole ---------- */
export const sky = /* glsl */`
  in vec2 vUv;
  out vec4 oColor;
  uniform vec3 uCamera;   // relative to the hole
  uniform mat3 uCameraRot;
  uniform vec2 uTan;
  uniform mat3 uDiskRot;
  uniform float uMass, uTime, uGlow, uLattice;
  uniform samplerCube uNebula;
  ${noise}

  float swirl(float phi, float r) {
    vec3 q = vec3(cos(phi) * 2.1, sin(phi) * 2.1, r * 2.3);
    return vnoise(q) * .5 + vnoise(q * vec3(2.1, 2.1, 2.7) + 9.) * .3 + vnoise(q * vec3(4.3, 4.3, 6.1) + 31.) * .2;
  }

  const float INNER = 2.5, OUTER = 11.;

  vec4 disk(vec3 h, vec3 v) {
    float r = length(h.xz);
    if (r < INNER || r > OUTER) return vec4(0.);
    float x = (r - INNER) / (OUTER - INNER);
    float phi = atan(h.z, h.x);
    // Inner gas orbits faster. Two offset copies are blended so it never winds up.
    float speed = 9. * pow(r, -1.5);
    float a = fract(uTime / 9.), b = fract(uTime / 9. + .5);
    float n = mix(swirl(phi + speed * a * 9., r), swirl(phi + speed * b * 9. + 2., r), abs(2. * a - 1.));
    float body = smoothstep(0., .05, x) * pow(1. - x, 1.5);
    float gas = body * smoothstep(.3, .74, n + .1 * (1. - x));
    vec3 c = mix(vec3(.62, .86, 1.) * 7., vec3(.13, .3, 1.) * 3.6, smoothstep(0., .22, x));
    c = mix(c, vec3(.5, .1, 1.) * 2.2, smoothstep(.16, .55, x));
    c = mix(c, vec3(.85, .12, .6) * 1.1, smoothstep(.55, 1., x));
    // The side turning toward us is brighter
    vec3 flow = normalize(vec3(h.z, 0., -h.x));
    float beam = pow(1. / (1. + .42 * dot(flow, v)), 3.);
    return vec4(c * gas * beam * .42, clamp(gas * 1.15, 0., .9));
  }

  vec3 stars(vec3 d) {
    vec3 c = vec3(0.);
    for (int i = 0; i < 3; i++) {
      float scale = 26. + float(i) * 31.;
      vec3 p = d * scale, id = floor(p), rnd = hash3(id + float(i) * 57.);
      float dist = length(fract(p) - .5 - (rnd - .5) * .6);
      float on = step(.86, hash(id + 7.));
      float twinkle = .75 + .25 * sin(uTime * (1. + rnd.x * 3.) + rnd.y * 40.);
      c += on * mix(vec3(.55, .7, 1.), vec3(1., .85, 1.), rnd.z) * pow(smoothstep(.17, 0., dist), 3.) * (.5 + rnd.y * 4.) * twinkle;
    }
    return c;
  }

  // Rings within rings, falling inward forever
  vec3 lattice(vec3 d, vec3 toHole) {
    float angle = acos(clamp(dot(d, toHole), -1., 1.));
    vec3 side = normalize(cross(toHole, vec3(.02, 1., .01)));
    float phi = atan(dot(d, cross(side, toHole)), dot(d, side));
    float depth = log(max(angle, .01));
    float ring = abs(fract(depth * 2.6 + uTime * .16 + phi / 6.28318) - .5);
    float spoke = abs(fract(phi / 6.28318 * 24. + depth * 1.5) - .5);
    float line = smoothstep(.035, 0., ring) + smoothstep(.02, 0., spoke) * .3;
    float mask = smoothstep(.3, .6, angle) * smoothstep(1.7, .7, angle);
    return vec3(.25, .42, 1.) * line * mask * uLattice;
  }

  void main() {
    vec3 view = normalize(uCameraRot * vec3((vUv * 2. - 1.) * uTan, -1.));
    float rs = max(uMass, .001);
    vec3 ro = uDiskRot * uCamera / rs;
    vec3 v = uDiskRot * view;
    vec3 light = vec3(0.);
    float through = 1.;
    bool captured = false;

    const float R = 17.;
    float b = dot(ro, v), disc = b * b - dot(ro, ro) + R * R;
    if (disc > 0. && -b + sqrt(disc) > 0.) {
      vec3 p = ro + v * max(0., -b - sqrt(disc));
      vec3 h = cross(p, v);
      float h2 = dot(h, h);
      float halo = 1e3;
      for (int i = 0; i < 90; i++) {
        float r = length(p);
        halo = min(halo, r);
        if (r < 1.) { captured = true; break; }
        if (r > R + .01 && dot(p, v) > 0.) break;
        float dt = clamp(r * .13, .06, 1.6);
        v -= 1.5 * h2 * p / pow(r, 5.) * dt;
        vec3 next = p + v * dt;
        if (p.y * next.y < 0.) {
          vec4 d = disk(mix(p, next, p.y / (p.y - next.y)), normalize(v));
          light += through * d.rgb;
          through *= 1. - d.a;
          if (through < .02) break;
        }
        p = next;
      }
      // Light trapped just outside the horizon
      light += through * vec3(.5, .7, 1.) * exp(-abs(halo - 1.5) * 9.) * .9;
    }
    if (!captured) {
      vec3 d = transpose(uDiskRot) * normalize(v);
      light += through * (textureLod(uNebula, d, 0.).rgb + stars(d) + lattice(view, normalize(-uCamera)));
    }
    oColor = vec4(min(light, 40.) * uGlow, 1.);
  }
`;

export const backdrop = /* glsl */`
  in vec2 vUv;
  uniform sampler2D uSky;
  uniform mat3 uCameraRot;
  uniform vec2 uTan;
  uniform mat4 uPrevViewProj;
  uniform vec3 uCameraPos;
  ${outputs}
  void main() {
    oColor = vec4(textureLod(uSky, vUv, 0.).rgb, 1.);
    vec3 d = uCameraRot * vec3((vUv * 2. - 1.) * uTan, -1.);
    vec4 was = uPrevViewProj * vec4(uCameraPos + d * 500., 1.);
    oVelocity = vec4(vUv - (was.xy / was.w * .5 + .5), 0., 1.);
  }
`;

/* ---------- Shards of the page ---------- */
export const shards = {
  vertex: /* glsl */`
    in vec3 aInfo;
    in vec2 aHome;
    uniform sampler2D uState;
    uniform float uSolid;
    uniform mat4 uPrevView, uPrevProj;
    out vec3 vNormal, vWorld;
    out vec2 vUv, vHome;
    out float vEdge;
    flat out float vKind, vSeed, vFace;
    out vec4 vNow, vWas;
    ${lens}
    vec3 turn(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
    void main() {
      int id = int(aInfo.x + .5);
      vec4 now = texelFetch(uState, ivec2(0, id), 0), nowQ = texelFetch(uState, ivec2(1, id), 0);
      vec4 was = texelFetch(uState, ivec2(2, id), 0), wasQ = texelFetch(uState, ivec2(3, id), 0);
      // Paper-thin while part of the page, solid once broken
      // (and a hair oversized, so no seams show between neighbours)
      vec3 local = vec3(position.xy * (1. + .004 * (1. - uSolid)), position.z * uSolid);
      vWorld = turn(nowQ, local * now.w) + now.xyz;
      vNormal = turn(nowQ, normal);
      vNow = projectionMatrix * vec4(bend((viewMatrix * vec4(vWorld, 1.)).xyz, uHoleView), 1.);
      vWas = uPrevProj * vec4(bend((uPrevView * vec4(turn(wasQ, local * was.w) + was.xyz, 1.)).xyz, uPrevHoleView), 1.);
      vUv = uv; vHome = aHome; vEdge = aInfo.y; vKind = aInfo.z;
      vFace = step(-.5, aInfo.y); // walls and backs are marked with a negative distance
      vSeed = fract(aInfo.x * .618);
      gl_Position = vNow;
    }
  `,
  fragment: /* glsl */`
    in vec3 vNormal, vWorld;
    in vec2 vUv, vHome;
    in float vEdge;
    flat in float vKind, vSeed, vFace;
    in vec4 vNow, vWas;
    uniform sampler2D uPage;
    uniform samplerCube uNebula;
    uniform vec3 uPaper, uHole, uEpicentre;
    uniform float uDissolve, uLit, uDim, uCrack, uCrackGlow, uTime, uOrbLight;
    uniform vec3 uForcePos, uForceColor;
    ${outputs}
    ${noise}
    ${colour}
    void main() {
      // Debris about to hit the lens dissolves instead of filling the screen
      if (uDissolve > .5 && hash(vec3(gl_FragCoord.xy, 1.)) > smoothstep(3., 7., vNow.w)) discard;
      vec3 n = normalize(vNormal);
      vec3 eye = normalize(cameraPosition - vWorld);
      bool face = vFace > .5;
      float edge = max(vEdge, 0.);
      vec3 paper = toLinear(vKind > .5 ? uPaper : texture(uPage, vUv).rgb);
      if (!face) paper = vec3(.03, .04, .12);
      float fromOrb = distance(vHome, uEpicentre.xy);

      // Before the break: the page exactly as it was, dimming to the orb's light
      vec3 orb = vec3(.35, .5, 1.) * uOrbLight / (1. + fromOrb * fromOrb * .16);
      vec3 page = paper * mix(vec3(1.), vec3(.028, .03, .07) + orb, uDim);

      // Inside the domain: lit by the disk, reflecting the nebula
      vec3 toHole = uHole - vWorld;
      float far = length(toHole);
      vec3 l = toHole / far;
      vec3 key = vec3(.42, .62, 1.) * (max(dot(n, l), 0.) * 1.5 + .28) * 11. / (4. + far);
      vec3 fill = vec3(.62, .3, 1.) * (.5 + .5 * dot(n, vec3(-.45, .75, .4))) * .5;
      float front = max(dot(n, vec3(0., 0., 1.)), 0.);
      vec3 mirror = textureLod(uNebula, reflect(-eye, n), 1.5).rgb;
      float rim = pow(1. - abs(dot(n, eye)), 3.);
      vec3 stuff = vKind > .5 ? vec3(.012, .016, .05) : paper;
      vec3 lit = stuff * (key + fill + front * .32) + mirror * (vKind > .5 ? 1.5 : .3 + rim);
      lit += mix(vec3(.12, .4, 1.), vec3(.6, .15, 1.), vSeed) * rim * .9;
      lit += vec3(.8, .9, 1.) * pow(max(dot(reflect(-l, n), eye), 0.), 40.) * 1.6;
      float hit = distance(vWorld, uForcePos);
      lit += uForceColor * (stuff + .06) / (.6 + hit * hit * .35);
      // Glowing fracture line around every shard
      vec3 energy = mix(vec3(.16, .5, 1.), vec3(.62, .2, 1.), .5 + .5 * sin(vSeed * 40. + uTime * 1.3));
      if (face) lit += energy * exp(-edge * .55) * (1.3 + .7 * sin(uTime * 2. + vSeed * 30.));
      else lit += energy * .16;

      vec3 c = mix(page, lit, uLit);

      // Cracks race outward from the epicentre
      if (face && uCrackGlow > 0.) {
        float reach = uCrack - fromOrb + (vnoise(vec3(vHome * 1.3, 2.)) - .5) * 3.;
        float open = smoothstep(0., 1.2, reach);
        float head = exp(-abs(reach - .5) * 1.6);
        float beat = .7 + .3 * vnoise(vec3(vHome * 2., uTime * 7.));
        c += vec3(.25, .55, 1.) * open * exp(-edge * mix(1.5, .5, head)) * (2.6 + head * 9.) * beat * uCrackGlow;
        c += vec3(.35, .2, 1.) * open * exp(-edge * .1) * .35 * beat * uCrackGlow;
        c = mix(c, vec3(2.4, 3., 4.2) * uCrackGlow, open * smoothstep(1.3, .2, edge) * min(1., uCrackGlow));
      }
      oColor = vec4(c, 1.);
      oVelocity = vec4((vNow.xy / vNow.w - vWas.xy / vWas.w) * .5, 0., 1.);
    }
  `,
};

/* ---------- Dust: a river of light shaped like an infinity sign, and an orbiting cloud ---------- */
export const dust = {
  vertex: /* glsl */`
    in vec4 aSeed;
    uniform float uTime, uForm, uPixel, uForce, uBurst;
    uniform vec3 uHole, uForcePos, uEpicentre;
    out vec3 vColor;
    ${lens}
    float bell(float x) { return (x - .5) * (1. + 5. * pow(abs(x - .5) * 2., 4.)) * .5; }
    void main() {
      vec3 p;
      float size, power;
      if (aSeed.w < .62) {
        float u = aSeed.x * 6.28318 + uTime * .2 * (.85 + .3 * aSeed.y);
        float k = 1. / (1. + sin(u) * sin(u));
        // The two strands pass in front of and behind the hole
        p = vec3(cos(u) * k, sin(u) * cos(u) * k * 1.05, 0.) * 17.;
        p.z = sin(u) * 6.5;
        float wide = .3 + 1.15 * pow(abs(cos(u)), 2.);
        p += vec3(bell(aSeed.y), bell(aSeed.z), bell(fract(aSeed.x * 971.))) * wide;
        p.y += sin(u * 3. + uTime * .8 + aSeed.y * 5.) * .22;
        float s = aSeed.w / .62;
        vColor = mix(vec3(.1, .45, 1.), vec3(.65, .16, 1.), .5 + .5 * sin(u + 1.));
        vColor = mix(vColor, vec3(.75, .9, 1.), step(.93, s));
        size = mix(.035, .1, pow(s, 6.));
        power = 1.7 + 3.4 * pow(.5 + .5 * sin(u * 2. - uTime * 1.7), 8.);
      } else {
        float r = mix(5., 30., pow(aSeed.x, .8));
        float a = aSeed.y * 6.28318 + uTime * 3.2 * pow(r, -1.3);
        p = vec3(cos(a) * r, bell(aSeed.z) * r * .8, sin(a) * r);
        vColor = mix(vec3(.3, .5, 1.), vec3(.75, .4, 1.), aSeed.z);
        size = mix(.03, .12, pow(fract(aSeed.w * 77.), 5.));
        power = .5 + .5 * sin(uTime * (1. + aSeed.z * 2.) + aSeed.x * 90.);
      }
      p += uHole;

      // Born from the hole (or from the button, on the first burst)
      float t = clamp(uForm * 1.6 - aSeed.y * .6, 0., 1.);
      t = 1. - pow(1. - t, 3.);
      vec3 from = mix(uHole, uEpicentre, uBurst) + (aSeed.xyz - .5) * .5;
      vec3 arc = cross(normalize(p - from + 1e-3), vec3(0., 0., 1.)) * sin(t * 3.14159) * 5.;
      p = mix(from, p, t) + arc;

      vec3 d = p - uForcePos;
      float near = length(d) + .2;
      p -= d / near * clamp(uForce, -9., near * .9) * exp(-near * near * .035);

      vec4 v = viewMatrix * vec4(p, 1.);
      gl_Position = projectionMatrix * vec4(bend(v.xyz, uHoleView), 1.);
      float px = size * uPixel / max(.5, -v.z);
      gl_PointSize = clamp(px, 1.5, 40.);
      vColor *= power * min(1., px * px / 2.25) * smoothstep(0., .08, uForm) * smoothstep(.6, 3., -v.z) * 1.5;
    }
  `,
  fragment: /* glsl */`
    in vec3 vColor;
    ${outputs}
    void main() {
      float r = length(gl_PointCoord - .5) * 2.;
      float a = exp(-r * r * 4.) * smoothstep(1., .7, r);
      oColor = vec4(vColor * a, 0.);
      oVelocity = vec4(0.);
    }
  `,
};

/* ---------- Streaks of light: pulled into the button, or rushing past ---------- */
export const streaks = {
  vertex: /* glsl */`
    in vec4 aSeed;
    uniform float uTime, uMode, uAmount, uAspect, uLength, uSpan;
    uniform vec3 uEpicentre;
    out vec3 vColor;
    out vec2 vAt;
    vec3 converge(float t) {
      float a = aSeed.x * 6.28318, r = mix(.12, uSpan * (.35 + .65 * aSeed.y), pow(1. - t, 1.7));
      a += (1. - r / uSpan) * 2.6 + t * 1.4;
      return uEpicentre + vec3(cos(a) * r, sin(a) * r, .15 + sin(t * 3.14159) * aSeed.w * 1.6);
    }
    vec3 rush(float t) {
      float a = aSeed.x * 6.28318, r = 2.2 + 13. * aSeed.y;
      return vec3(cos(a) * r, sin(a) * r, mix(-90., 13., t));
    }
    void main() {
      float speed = uMode < .5 ? .55 + .6 * aSeed.z : 1.;
      float t = uMode < .5 ? fract(uTime * speed + aSeed.w) : fract(uTime * (.8 + aSeed.z * .5) + aSeed.w);
      float back = max(0., t - uLength * (.5 + aSeed.z));
      vec3 head = uMode < .5 ? converge(t) : rush(t);
      vec3 tail = uMode < .5 ? converge(back) : rush(back);
      vec4 A = projectionMatrix * viewMatrix * vec4(head, 1.);
      vec4 B = projectionMatrix * viewMatrix * vec4(tail, 1.);
      if (A.w < .1) A = mix(B, A, (B.w - .1) / (B.w - A.w)); // stop at the lens
      vec2 dir = (A.xy / A.w - B.xy / B.w) * vec2(uAspect, 1.);
      dir = length(dir) > 1e-5 ? normalize(dir) : vec2(1., 0.);
      vec4 at = mix(B, A, position.x);
      float width = (uMode < .5 ? .018 : .03) * (.4 + aSeed.z);
      vec2 across = vec2(-dir.y, dir.x) / vec2(uAspect, 1.) * position.y * width;
      at.xy += across * max(1.2, at.w * .12 + 1.);
      gl_Position = at;
      vAt = position.xy;
      vColor = mix(vec3(.2, .5, 1.), vec3(.65, .25, 1.), aSeed.y);
      vColor = mix(vColor, vec3(.85, .95, 1.), step(.8, aSeed.z));
      vColor *= uAmount * smoothstep(0., .15, t) * step(aSeed.w * .999, uAmount * 1.5) * (uMode < .5 ? 2.2 : 3.2);
    }
  `,
  fragment: /* glsl */`
    in vec3 vColor;
    in vec2 vAt;
    ${outputs}
    void main() {
      oColor = vec4(vColor * vAt.x * vAt.x * exp(-vAt.y * vAt.y * 4.), 0.);
      oVelocity = vec4(0.);
    }
  `,
};

/* ---------- Balls of cursed energy: the button, and Blue / Red / Purple ---------- */
export const energy = {
  vertex: /* glsl */`
    uniform vec3 uCentre;
    uniform float uSize;
    out vec2 vAt;
    void main() {
      vec4 v = viewMatrix * vec4(uCentre, 1.);
      v.xy += position.xy * uSize;
      vAt = position.xy;
      gl_Position = projectionMatrix * v;
    }
  `,
  fragment: /* glsl */`
    in vec2 vAt;
    uniform vec3 uInner, uOuter;
    uniform float uPower, uVoid, uTime;
    ${outputs}
    ${noise}
    void main() {
      float r = length(vAt);
      if (r > 1. || uPower <= 0.) discard;
      vec2 d = vAt / max(r, 1e-4);
      float fade = smoothstep(1., .25, r);
      float churn = vnoise(vec3(d * 2.4, r * 5. - uTime * 3.)) * .6 + vnoise(vec3(d * 6., r * 9. - uTime * 5.)) * .4;
      vec3 c = uOuter * (.028 / (r * r + .028)) * (.5 + churn);
      c += uInner * exp(-r * r * 160.) * 5.;
      float ring = .15 + .02 * sin(uTime * 9.);
      c += uInner * exp(-abs(r - ring) * 60.) * (.6 + churn) * 1.6;
      // Lightning
      for (int i = 0; i < 3; i++) {
        float f = float(i), beat = floor(uTime * 13. + f * 3.7);
        float bolt = abs(vnoise(vec3(d * (2.2 + f), beat * 7.3 + r * 3.4)) - .5);
        c += mix(uOuter, uInner, .5) * smoothstep(.022, 0., bolt) * step(.35, hash(vec3(beat, f, 2.))) * exp(-r * 3.) * 3.2;
      }
      // A growing point of nothing at the centre
      float hole = smoothstep(.13, .1, r) * uVoid;
      c = mix(c, vec3(0.), hole);
      oColor = vec4(c * fade * uPower, hole);
      oVelocity = vec4(0.);
    }
  `,
};

/* ---------- Bloom ---------- */
export const down = /* glsl */`
  in vec2 vUv;
  out vec4 oColor;
  uniform sampler2D uMap;
  uniform vec2 uTexel;
  uniform float uThreshold;
  vec3 tap(vec2 o) {
    vec3 c = min(textureLod(uMap, vUv + o * uTexel, 0.).rgb, 30.);
    float l = max(c.r, max(c.g, c.b));
    return uThreshold > 0. ? c * max(0., l - uThreshold) / max(l, 1e-4) : c;
  }
  void main() {
    vec3 c = tap(vec2(0.)) * .25;
    c += (tap(vec2(-1., -1.)) + tap(vec2(1., -1.)) + tap(vec2(-1., 1.)) + tap(vec2(1., 1.))) * .125;
    c += (tap(vec2(-2., 0.)) + tap(vec2(2., 0.)) + tap(vec2(0., -2.)) + tap(vec2(0., 2.))) * .0625;
    oColor = vec4(c, 1.);
  }
`;
export const up = /* glsl */`
  in vec2 vUv;
  out vec4 oColor;
  uniform sampler2D uMap, uBase;
  uniform vec2 uTexel;
  void main() {
    vec2 t = uTexel;
    vec3 c = textureLod(uMap, vUv, 0.).rgb * 4.;
    c += (textureLod(uMap, vUv + vec2(t.x, 0.), 0.).rgb + textureLod(uMap, vUv - vec2(t.x, 0.), 0.).rgb
        + textureLod(uMap, vUv + vec2(0., t.y), 0.).rgb + textureLod(uMap, vUv - vec2(0., t.y), 0.).rgb) * 2.;
    c += textureLod(uMap, vUv + t, 0.).rgb + textureLod(uMap, vUv - t, 0.).rgb
       + textureLod(uMap, vUv + vec2(t.x, -t.y), 0.).rgb + textureLod(uMap, vUv + vec2(-t.x, t.y), 0.).rgb;
    oColor = vec4(textureLod(uBase, vUv, 0.).rgb + c / 16. * .92, 1.);
  }
`;

/* ---------- Final image ---------- */
export const composite = /* glsl */`
  in vec2 vUv;
  out vec4 oColor;
  uniform sampler2D uScene, uVelocity, uBloomMap;
  uniform float uAspect, uTime, uTone, uBloom, uShutter, uFringe, uInk, uGrey, uVignette, uGrain;
  uniform vec4 uPinch;     // centre, amount, radius
  uniform vec3 uZoom;      // centre, amount
  uniform vec4 uRings[4];  // centre, radius, strength
  uniform vec4 uFlash;     // colour, amount
  ${noise}
  ${colour}

  void main() {
    vec2 square = vec2(uAspect, 1.);
    vec2 at = vUv;
    vec3 ringLight = vec3(0.);

    // Space being pulled into a point
    vec2 d = (at - uPinch.xy) * square;
    float r = length(d) + 1e-5;
    float pull = uPinch.z * exp(-r * r / (uPinch.w * uPinch.w));
    float twist = pull * 1.4;
    d = mat2(cos(twist), -sin(twist), sin(twist), cos(twist)) * d * (1. + pull * 1.8);
    at = uPinch.xy + d / square;

    // Shockwaves
    for (int i = 0; i < 4; i++) {
      vec4 w = uRings[i];
      if (w.w == 0.) continue;
      vec2 o = (vUv - w.xy) * square;
      float l = length(o) + 1e-5;
      float x = (l - w.z) / (.035 + w.z * .11);
      float wave = exp(-x * x);
      at -= o / l / square * wave * x * w.w * .11;
      ringLight += mix(vec3(.3, .55, 1.), vec3(.7, .3, 1.), .5 + .5 * sin(l * 9.)) * exp(-x * x * 9.) * abs(w.w) * 1.1;
    }

    // Motion blur: borrow the fastest nearby velocity so edges smear too
    vec2 vel = textureLod(uVelocity, at, 0.).xy;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i == 0 ? 1. : i == 1 ? -1. : 0., i == 2 ? 1. : i == 3 ? -1. : 0.) * .009 / square;
      vec2 v = textureLod(uVelocity, at + o, 0.).xy;
      if (dot(v, v) > dot(vel, vel)) vel = v;
    }
    vel *= uShutter;
    vel *= min(1., .055 / max(length(vel), 1e-5));

    vec2 fromCentre = vUv - .5;
    vec2 smear = vel + (at - uZoom.xy) * uZoom.z;
    vec2 fringe = fromCentre * dot(fromCentre, fromCentre) * uFringe;
    float jitter = (hash(vec3(gl_FragCoord.xy, uTime * 60.)) - .5) / 12.;
    vec3 c = vec3(0.), total = vec3(0.);
    for (int i = 0; i < 12; i++) {
      float t = (float(i) + .5) / 12. - .5 + jitter * step(1e-7, dot(smear, smear) + dot(fringe, fringe));
      vec3 w = vec3(smoothstep(.25, -.5, t), 1. - abs(t) * 1.4, smoothstep(-.25, .5, t)); // red to blue
      w = mix(vec3(1.), w, step(1e-5, uFringe));
      c += min(textureLod(uScene, at + smear * t + fringe * t, 0.).rgb, 24.) * w;
      total += w;
    }
    c /= total;

    c += textureLod(uBloomMap, at, 0.).rgb * uBloom + ringLight;

    float grey = dot(c, vec3(.2126, .7152, .0722));
    c = mix(c, vec3(grey) * vec3(.75, .88, 1.2), uGrey);
    c *= 1. - uVignette * smoothstep(.25, 1.05, length(fromCentre * vec2(1.15, 1.25)) * 1.25);

    vec3 film = 1. - exp(-c * 1.25);
    c = toScreen(mix(clamp(c, 0., 1.), film, uTone));

    // Impact frame: ink on paper, with speed lines
    if (uInk > 0.) {
      vec2 o = (vUv - uZoom.xy) * square;
      float a = atan(o.y, o.x);
      float lines = vnoise(vec3(cos(a) * 26., sin(a) * 26., floor(uTime * 14.)));
      float ink = smoothstep(.36, .44, dot(c, vec3(.3, .5, .2)) + (lines - .5) * smoothstep(.1, .9, length(o)) * 1.1);
      c = mix(c, mix(vec3(.93, .96, 1.), vec3(.02, .01, .06), ink), uInk);
    }
    c = mix(c, uFlash.rgb, uFlash.a);
    c += (hash(vec3(gl_FragCoord.xy, fract(uTime) * 97.)) - .5) * uGrain;
    oColor = vec4(c, 1.);
  }
`;

/* ---------- The eyes ---------- */
export const eyes = /* glsl */`
  in vec2 vUv;
  out vec4 oColor;
  uniform float uAspect, uTime, uOpen, uLid, uShow;
  ${noise}

  float seg(vec2 p, vec2 a, vec2 b) {
    vec2 q = p - a, e = b - a;
    return length(q - e * clamp(dot(q, e) / dot(e, e), 0., 1.));
  }

  void main() {
    if (uShow <= 0.) discard;
    vec2 p = (vUv - .5) * vec2(uAspect, 1.);
    float fit = min(1., uAspect / 1.75);
    p /= fit;
    // A slash across the screen
    float tilt = p.y + p.x * .045;
    float band = uOpen * .235 / mix(1., fit, .6);
    float inside = smoothstep(band, band - .004, abs(tilt));
    float edge = exp(-abs(abs(tilt) - band) * 240.) * step(.001, uOpen);
    if (inside + edge < .002) discard;

    vec3 c = mix(vec3(.004, .006, .025), vec3(.012, .022, .085), smoothstep(.3, -.2, p.y));
    float rush = vnoise(vec3(p.y * 90., p.x * 1.6 - uTime * 7., 1.));
    c += vec3(.05, .13, .5) * pow(rush, 7.) * smoothstep(.25, .9, abs(p.x));

    float side = sign(p.x);
    vec2 q = vec2(abs(p.x) - .39, p.y + .012);
    q = mat2(.992, .122, -.122, .992) * q; // outer corners sit higher
    float w = .235;
    float x = q.x / w;
    float bow = max(0., 1. - x * x);
    float top = .098 * pow(bow, .62) * (1. - .22 * x) * uLid;
    float low = -.056 * pow(bow, .85) * (1. + .3 * x) * mix(.35, 1., uLid);
    float open = smoothstep(-.0015, .0015, top - q.y) * smoothstep(-.0015, .0015, q.y - low) * step(abs(x), 1.);

    // Eyeball
    vec2 e = q - vec2(-.012, .014);
    float r = length(e), a = atan(e.y, e.x);
    vec3 ball = vec3(.5, .62, .86) * mix(.32, 1., smoothstep(.095, -.02, q.y)) * (1. - .55 * abs(x));
    float R = .082;
    vec3 polar = vec3(cos(a), sin(a), 0.);
    float fibre = vnoise(polar * 21. + vec3(0., 0., r * 24.)) * .6 + vnoise(polar * 48. + vec3(0., 0., r * 60. + 4.)) * .4;
    float rr = r / R;
    vec3 iris = mix(vec3(.55, .97, 1.), vec3(.03, .3, 1.), smoothstep(.25, .95, rr));
    iris *= .55 + 1.25 * pow(fibre, 1.6);
    iris += vec3(.75, 1., 1.) * exp(-abs(rr - .47 - fibre * .14) * 13.) * .95;
    // A tiny sky, turning inside each iris
    float ga = a + log(rr + .04) * 2.4 + uTime * 1.4;
    iris += vec3(.5, .75, 1.) * pow(.5 + .5 * sin(ga * 3.), 7.) * smoothstep(.95, .5, rr) * .5;
    vec2 cell = e * 260.;
    iris += step(.955, hash(vec3(floor(cell), 3.))) * smoothstep(.45, .05, length(fract(cell) - .5)) * (.6 + .4 * sin(uTime * 9. + floor(cell.x)));
    iris *= mix(1., .12, smoothstep(.84, 1., rr));
    float pupil = smoothstep(.27, .22, rr);
    iris = mix(iris, vec3(.0, .012, .06), pupil);
    iris += vec3(.4, .85, 1.) * exp(-abs(rr - .26) * 34.) * .9;
    ball = mix(ball, iris * 1.2, smoothstep(1.02, .97, rr));
    ball *= mix(.28, 1., smoothstep(0., .034, top - q.y)); // shadow under the lid
    vec2 g = e - vec2(side * -.024 , .03);
    ball += vec3(1.) * smoothstep(.0145, .0115, length(g * vec2(1., .8)));
    ball += vec3(.8, .95, 1.) * smoothstep(.0068, .0048, length(e + vec2(side * -.029, .028)));
    c = mix(c, ball, open);

    // Lids and lashes: pale strokes over the dark
    float on = step(abs(x), 1.04);
    float thick = .0125 * (.35 + .65 * smoothstep(-1., .7, x));
    float lid = smoothstep(thick, thick - .003, abs(q.y - top - thick * .6)) * on;
    vec3 pale = vec3(.8, .91, 1.);
    c = mix(c, pale, lid);
    c = mix(c, pale * .55, smoothstep(.0028, .0008, abs(q.y - low)) * on * smoothstep(-.9, .3, x));
    for (int i = 0; i < 8; i++) {
      float f = float(i) / 7., lx = mix(-.35, 1., f);
      float ly = .098 * pow(max(0., 1. - lx * lx), .62) * (1. - .22 * lx) * uLid + .006;
      vec2 root = vec2(lx * w, ly);
      vec2 tip = root + vec2(.012 + .05 * f * f, (.03 + .012 * sin(f * 9.)) * mix(.45, 1., uLid) * (1. - .35 * f));
      float along = clamp(dot(q - root, tip - root) / dot(tip - root, tip - root), 0., 1.);
      c = mix(c, pale, smoothstep(.0015, 0., seg(q, root, tip) - .0052 * (1. - along)));
    }
    // Crease and brow
    float crease = .034 + .112 * pow(max(0., 1. - x * x * .8), .7) * mix(.8, 1., uLid);
    c += pale * .22 * smoothstep(.0022, .0004, abs(q.y - crease)) * smoothstep(-.8, -.1, x) * smoothstep(1.05, .7, x);
    float bx = (q.x + .02) / .27;
    float browY = .168 + .03 * bx - .042 * bx * bx;
    float browW = .0165 * smoothstep(-1.02, -.75, bx) * smoothstep(1.05, -.1, bx);
    float hair = (vnoise(vec3(q.x * 150. - q.y * 190., q.y * 40., 5.)) - .5) * .008;
    c = mix(c, pale * .92, smoothstep(.002, -.002, abs(q.y - browY) - browW + hair) * step(.0005, browW));

    // Light spilling out of the irises
    c += vec3(.07, .32, 1.) * (.0042 / (r * r + .0085)) * uLid * (1. - open * .72);
    c += vec3(.25, .65, 1.) * exp(-abs(e.y) * 210.) * exp(-abs(e.x) * 5.) * uLid * .6;

    c = 1. - exp(-c * 1.5);
    c = mix(c, vec3(.75, .9, 1.), edge);
    oColor = vec4(c, max(inside, min(1., edge)) * uShow);
  }
`;
