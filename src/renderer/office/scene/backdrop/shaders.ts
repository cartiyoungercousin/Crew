// GLSL for the backdrop

export const FULLSCREEN_VERT = /* glsl */ `
  uniform vec2 uRes;
  varying vec2 vPx;
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
    vPx = vec2((position.x * 0.5 + 0.5) * uRes.x, (0.5 - position.y * 0.5) * uRes.y);
  }
`;

const HASH = /* glsl */ `
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
`;

/** Two octaves-worth of smooth value noise (the sky's brush mottling) */
const VNOISE = /* glsl */ `
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
`;

export const SKY_FRAG = /* glsl */ `
  uniform vec2 uRes;
  uniform vec3 uSky0; uniform vec3 uSky1; uniform vec3 uSky2;
  uniform vec3 uStops;
  uniform vec2 uMoonPos; uniform float uMoonR; uniform float uMoonAlpha;
  uniform vec3 uMoonCol; uniform vec3 uHaloCol; uniform float uHalo;
  uniform float uDither;
  uniform float uTime;
  uniform float uMottle;
  uniform vec3 uHaze; uniform float uHazeAlpha; uniform float uHazeY;
  uniform vec2 uSunPos; uniform float uSunR; uniform float uSunAlpha;
  uniform vec3 uSunCol; uniform vec3 uSunHaloCol; uniform float uRays;
  uniform vec4 uTrail; uniform vec2 uTrailLook;
  varying vec2 vPx;
  ${HASH}
  ${VNOISE}
  void main() {
    float y = vPx.y / uRes.y;
    vec3 c = mix(uSky0, uSky1, smoothstep(uStops.x, uStops.y, y));
    c = mix(c, uSky2, smoothstep(uStops.y, uStops.z, y));
    if (uMottle > 0.001) {
      vec2 q = vPx / uRes.y * vec2(1.6, 5.0) + vec2(uTime * 0.003, 0.0);
      float n = vnoise(q) * 0.65 + vnoise(q * 2.7 + 3.1) * 0.35;
      c *= 1.0 + (n - 0.5) * 0.07 * uMottle;
    }
    float hz = exp(-pow((y - uHazeY) / 0.1, 2.0));
    c = mix(c, uHaze, hz * uHazeAlpha);
    if (uSunAlpha > 0.001) {
      vec2 dv = vPx - uSunPos;
      float d = length(dv);
      float r = uSunR;
      float glow = exp(-d / (r * 6.5));
      float bloom = exp(-pow(d / (r * 2.3), 2.0));
      c = mix(c, uSunHaloCol, clamp(glow * 0.6 + bloom * 0.4, 0.0, 1.0) * uSunAlpha);
      if (uRays > 0.001) {
        float ang = atan(dv.y, dv.x);
        float w = sin(ang * 9.0 + sin(ang * 3.0 + uTime * 0.03) * 1.6 + uTime * 0.012) * 0.5 + 0.5;
        w *= sin(ang * 23.0 - uTime * 0.02 + 1.7) * 0.25 + 0.75;
        w = smoothstep(0.3, 1.0, w);
        float reach = exp(-d / (uRes.y * 0.6)) * smoothstep(r * 1.2, r * 5.0, d);
        c = mix(c, uSunHaloCol, w * reach * uRays * 0.45 * uSunAlpha);
      }
      float disc = 1.0 - smoothstep(r * 0.72, r * 1.15, d);
      c = mix(c, uSunCol, disc * uSunAlpha);
    }
    if (uTrailLook.x > 0.001) {
      vec2 a = uTrail.xy;
      vec2 ab = uTrail.zw - a;
      float len2 = max(dot(ab, ab), 1.0);
      float h = clamp(dot(vPx - a, ab) / len2, 0.0, 1.0);
      float dist = length(vPx - (a + ab * h));
      float wid = mix(uTrailLook.y * 2.8, uTrailLook.y, h);
      float line = exp(-pow(dist / wid, 2.0)) * mix(0.3, 1.0, h) * smoothstep(0.0, 0.12, h);
      c = mix(c, vec3(1.0), clamp(line, 0.0, 1.0) * uTrailLook.x);
    }
    float r = uMoonR;
    float d = distance(vPx, uMoonPos);
    float halo = exp(-pow(d / (r * uHalo), 2.0));
    c = mix(c, uHaloCol, halo * 0.42 * uMoonAlpha);
    float disc = (1.0 - smoothstep(r - 1.2, r + 1.2, d)) * uMoonAlpha;
    // two faint craters
    float crater = smoothstep(r * 0.2, r * 0.12, distance(vPx, uMoonPos + vec2(-r * 0.3, -r * 0.2)))
                 + smoothstep(r * 0.16, r * 0.08, distance(vPx, uMoonPos + vec2(r * 0.28, r * 0.25)));
    c = mix(c, uMoonCol - vec3(0.035) * crater, disc);
    c = min(c, vec3(1.0));
    c += (hash12(gl_FragCoord.xy) - 0.5) * uDither * 0.25;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`;

export const AURORA_FRAG = `
  uniform vec2 uRes; uniform vec2 uOff; uniform float uScale;
  uniform float uTime; uniform float uAlpha;
  uniform vec4 uBand[3];
  uniform vec4 uShape[3];
  uniform vec3 uLow[3];
  uniform vec3 uHigh[3];
  uniform float uCount;
  varying vec2 vPx;
  ${HASH}
  void main() {
    vec2 c = uRes * 0.5;
    vec2 p = (vPx - c) / uScale + c - uOff;
    vec2 uv = p / uRes;
    if (uv.y > 0.86 || uv.y < -0.1) discard;
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      if (float(i) >= uCount) break;
      vec4 b = uBand[i];
      vec4 s = uShape[i];
      float t = uTime * b.z;
      float x = uv.x * s.x * 2.0;
      // the foot of the curtain wanders: big slow swells, a smaller ripple, a little noise, all drifting sideways
      float foot = b.x
        + 0.078 * sin(x * 2.3 + t * 0.30 + s.y)
        + 0.040 * sin(x * 5.2 - t * 0.50 + s.y * 2.3)
        + 0.030 * (0.6 * sin(x * 3.1 + t * 0.21 + s.y * 1.7) + 0.4 * sin(x * 7.3 - t * 0.33 + s.y)) * 0.5;
      float h = foot - uv.y;
      float up = max(h, 0.0);
      // a bright foot with a fairly crisp lower edge, then a long soft fade up the sky
      // plus a thin hot rim along the very foot, which is what makes it read as a ribbon and not a haze
      float lip = smoothstep(-0.008, 0.006, h) * exp(-up / (b.y * 0.1));
      float body = smoothstep(-0.008, 0.010, h) * exp(-up / b.y) * 0.85 + lip * 0.5;
      // fine vertical rays, the folds of the curtain: they shift slowly and sharpen with height
      float rp = x * s.z + (0.5 + 0.5 * sin(x * 2.3 + t * 0.27 + s.y)) * 5.0 + t * 0.35 * s.w;
      float rays = 0.5 + 0.5 * sin(rp);
      rays = mix(0.7, rays * rays, smoothstep(0.0, b.y * 0.7, up));
      // slow patches: some stretches shine, others are nearly dark; the whole curtain breathes
      float shine = 0.26 + 0.74 * (0.5 + 0.32 * sin(x * 0.9 + t * 0.05 + s.y * 2.0) + 0.18 * sin(x * 2.1 - t * 0.04 + s.y));
      float breathe = 0.8 + 0.2 * sin(t * 0.55 + s.y * 3.0);
      float k = clamp(up / (b.y * 2.3), 0.0, 1.0);
      vec3 col = mix(uLow[i], uHigh[i], k * (1.9 - 0.9 * k));
      acc += col * body * rays * shine * breathe * b.w;
    }
    acc = min(acc * uAlpha, vec3(0.92));
    acc += (hash12(gl_FragCoord.xy) - 0.5) * 0.012 * step(0.004, max(acc.r, max(acc.g, acc.b)));
    gl_FragColor = vec4(acc, 1.0);
    #include <colorspace_fragment>
  }
`;

export const HILLS_VERT = /* glsl */ `
  uniform vec2 uRes; uniform float uTop;
  varying vec2 vPx;
  void main() {
    float top = 1.0 - 2.0 * clamp(uTop / uRes.y, 0.0, 1.0);
    float y = -1.0 + (position.y + 1.0) * 0.5 * (top + 1.0);
    gl_Position = vec4(position.x, y, 0.0, 1.0);
    vPx = vec2((position.x * 0.5 + 0.5) * uRes.x, (0.5 - y * 0.5) * uRes.y);
  }
`;

export const HILLS_FRAG = /* glsl */ `
  uniform vec2 uRes; uniform vec2 uOff; uniform float uScale;
  uniform vec3 uCol; uniform float uBase; uniform float uAmp; uniform float uAlpha;
  uniform vec3 uW0; uniform vec3 uW1; uniform vec3 uW2; uniform float uWsum;
  uniform vec3 uTrees;
  uniform vec3 uHaze; uniform float uAerial; uniform float uMist;
  uniform vec3 uRim; uniform float uRimAlpha;
  varying vec2 vPx;
  ${HASH}
  void main() {
    vec2 c = uRes * 0.5;
    vec2 p = (vPx - c) / uScale + c - uOff;
    float x = p.x / uRes.x;
    float s = uW0.z * sin(x * uW0.x * 6.2831853 + uW0.y)
            + uW1.z * sin(x * uW1.x * 6.2831853 + uW1.y)
            + uW2.z * sin(x * uW2.x * 6.2831853 + uW2.y);
    float crest = (uBase - uAmp * s / uWsum) * uRes.y;
    if (uTrees.y > 0.0) {
      float cell = p.x / uTrees.x;
      float id = floor(cell);
      float f = fract(cell) * 2.0 - 1.0;
      float rnd = hash12(vec2(id, uBase * 97.0));
      // woods in clumps: a slow wave along the ridge plus a little chance decides which cells hold a tree
      float clump = 0.5 + 0.5 * sin(id * 0.23 + uBase * 41.0) * cos(id * 0.071 + 0.6);
      float woods = step(1.0 - uTrees.z, clump * 0.75 + rnd * 0.25);
      crest -= sqrt(max(0.0, 1.0 - f * f)) * (0.55 + 0.45 * rnd) * uTrees.y * woods;
    }
    float below = p.y - crest;
    float a = smoothstep(-0.9, 0.9, below) * uAlpha;
    if (a <= 0.004) discard;
    float foot = clamp(below / (uRes.y * 0.24), 0.0, 1.0);
    vec3 col = mix(uCol, uHaze, clamp((uAerial + foot * foot * 0.6) * uMist, 0.0, 1.0));
    col = mix(col, uRim, exp(-max(below, 0.0) / (2.2 * uRes.y / 1000.0)) * uRimAlpha);
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;

export const SPRITE_VERT = `
  attribute vec4 aRect; attribute vec4 aMisc; attribute vec4 aUv; attribute vec4 aTint; attribute vec4 aAnim;
  uniform vec2 uRes; uniform vec2 uPan; uniform float uZoom; uniform float uTime;
  varying vec2 vUv; varying vec4 vTint; varying float vMode; varying float vHaze;
  void main() {
    float par = aMisc.y;
    vec2 c = uRes * 0.5;
    float sc = 1.0 + (uZoom - 1.0) * par;
    vec2 off = clamp(-uPan * par, vec2(-40.0), vec2(40.0));
    vec2 q = vec2(position.x, -position.y) * aRect.zw;
    float cs = cos(aMisc.x); float sn = sin(aMisc.x);
    q = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
    vec2 pos = c + (aRect.xy + q - c) * sc + off;
    gl_Position = vec4(pos.x / uRes.x * 2.0 - 1.0, 1.0 - pos.y / uRes.y * 2.0, 0.0, 1.0);
    vUv = vec2(mix(aUv.x, aUv.z, position.x + 0.5), mix(aUv.w, aUv.y, position.y + 0.5));
    float tw = 1.0 - aAnim.x + aAnim.x * (0.625 + 0.375 * sin(uTime / max(aAnim.y, 0.01) * 6.2831853 + aAnim.z));
    vTint = vec4(aTint.rgb, aTint.a * tw);
    vMode = aMisc.w;
    vHaze = aMisc.z;
  }
`;

export const SPRITE_FRAG = `
  uniform sampler2D uAtlas;
  uniform float uCompensate;
  varying vec2 vUv; varying vec4 vTint; varying float vMode; varying float vHaze;
  void main() {
    vec4 t = texture2D(uAtlas, vUv);
    float a = t.a * vTint.a;
    if (a < 0.004) discard;
    vec3 rgb;
    if (vMode > 1.5) {
      rgb = vTint.rgb;
    } else {
      // (the atlas texture is sRGB: three has already decoded it to linear)
      rgb = t.rgb;
      // mode 1: an illustration lit by the time of day: its own colours times the tint
      if (vMode > 0.5) rgb *= vTint.rgb;
      // the lift approximates the output pass's tone-mapping toe (neutralPrecompensate in lighting.ts)
      float m = min(min(rgb.r, rgb.g), rgb.b);
      rgb += (m < 0.04 ? sqrt(m) / 2.5 - m : 0.04) * uCompensate;
    }
    gl_FragColor = vec4(rgb, a);
    #include <colorspace_fragment>
  }
`;

export const PLINTH_VERT = `
  varying vec3 vN;
  void main() {
    vN = normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const PLINTH_FRAG = /* glsl */ `
  uniform vec3 uTop; uniform vec3 uSide;
  varying vec3 vN;
  void main() {
    vec3 n = normalize(vN);
    vec3 col = n.y > 0.5 ? uTop : uSide * (0.86 + 0.14 * clamp(abs(n.z), 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;
