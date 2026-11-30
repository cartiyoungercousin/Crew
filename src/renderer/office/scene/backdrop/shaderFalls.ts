// The islet's water: one fragment shader over the islet's whole rectangle (islet.ts,
// IsletLayer.ts).

export const FALLS_FRAG = /* glsl */ `
  uniform float uTime; uniform float uAlpha; uniform float uFlip; uniform float uRain; uniform float uNight;
  uniform float uFrozen; uniform float uCompensate;
  uniform vec3 uTint;
  uniform vec2 uStream[4];
  varying vec2 vUv;
  const vec2 SZ = vec2(280.0, 220.0);
  const vec2 POND = vec2(98.0, 82.0);
  const vec2 POND_R = vec2(50.0, 15.0);
  const vec2 LIP = vec2(230.0, 95.0);
  const float BOTTOM = 204.0;
  const vec2 POOL = vec2(232.0, 206.0);
  const vec2 POOL_R = vec2(30.0, 7.0);
  float h1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
  float segDist(vec2 p, vec2 a, vec2 b, out float along) {
    vec2 pa = p - a; vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    along = h;
    return length(pa - ba * h);
  }
  void main() {
    vec2 p = vec2(vUv.x, 1.0 - vUv.y) * SZ;
    if (uFlip > 0.5) p.x = SZ.x - p.x;
    float t = uTime;
    vec3 water = lin(vec3(0.55, 0.82, 0.93));
    vec3 deep = lin(vec3(0.42, 0.72, 0.88));
    vec3 foam = lin(vec3(0.97, 0.99, 1.0));
    vec3 ice = lin(vec3(0.86, 0.93, 0.97));
    vec3 col = vec3(0.0);
    float a = 0.0;

    // ---- the pond: shimmer lines and rings on the water that is already painted ----
    vec2 q = (p - POND) / POND_R;
    float inPond = 1.0 - smoothstep(0.82, 1.0, length(q));
    if (inPond > 0.0) {
      float s = sin(p.x * 0.42 + sin(p.y * 0.9 + t * 0.5) * 1.6 + t * 0.8);
      float shimmer = smoothstep(0.86, 1.0, s) * 0.45;
      float rings = 0.0;
      for (int i = 0; i < 4; i++) {
        float fi = float(i);
        float cyc = t * (0.16 + 0.05 * uRain) + fi * 0.27;
        float k = floor(cyc);
        float r = fract(cyc);
        vec2 c = vec2(h1(fi * 7.0 + k) - 0.5, h1(fi * 3.0 + k * 1.7) - 0.5) * 1.1;
        float d = length(q - c);
        float ring = smoothstep(0.05, 0.0, abs(d - r * 0.55)) * (1.0 - r);
        rings += ring * (i < 2 ? 1.0 : uRain);
      }
      float v = clamp(shimmer + rings * 0.7, 0.0, 0.85) * inPond * (1.0 - uFrozen * 0.7);
      col = mix(col, foam, v); a = max(a, v);
      // the ice of a frozen pond: a pale sheet
      float sheet = uFrozen * inPond * 0.78;
      col = mix(col, ice, sheet); a = max(a, sheet);
    }

    // ---- the stream: from the pond's edge to the lip, flowing ----
    float bestD = 99.0; float bestAlong = 0.0;
    for (int i = 0; i < 3; i++) {
      float al;
      float d = segDist(p, uStream[i], uStream[i + 1], al);
      if (d < bestD) { bestD = d; bestAlong = (float(i) + al) / 3.0; }
    }
    float halfW = 4.6 + 1.2 * bestAlong;
    float band = 1.0 - smoothstep(halfW - 1.2, halfW + 0.4, bestD);
    if (band > 0.0) {
      float f = fract(bestAlong * 6.0 - t * 0.55 + h1(floor(p.y * 0.45)) * 0.35);
      float streak = smoothstep(0.0, 0.12, f) * smoothstep(0.34, 0.14, f);
      vec3 sc = mix(water, foam, streak * 0.75);
      sc = mix(sc, foam, smoothstep(halfW - 2.0, halfW, bestD) * 0.5);
      float sa = band * (1.0 - uFrozen * 0.65);
      col = mix(col, sc, sa); a = max(a, sa);
    }

    // ---- the waterfall: columns of falling streaks under the lip ----
    float dy = p.y - LIP.y;
    if (dy > -2.0 && p.y < BOTTOM + 6.0) {
      float cw = 17.0 + max(dy, 0.0) * 0.045;
      float edge = (sin(p.y * 0.13 + t * 1.3) + sin(p.y * 0.29 - t * 0.9)) * 0.9;
      float u = (p.x - LIP.x + edge) / cw + 0.5;
      float inside = smoothstep(0.0, 0.1, u) * smoothstep(1.0, 0.9, u);
      if (inside > 0.0) {
        float id = floor(u * 8.0);
        float sp = 1.1 + h1(id) * 1.0;
        float f = fract(p.y * 0.013 - t * sp + h1(id + 3.0));
        float streak = smoothstep(0.0, 0.1, f) * smoothstep(0.46, 0.18, f);
        vec3 fc = mix(deep, water, 0.5 + 0.5 * h1(id + 7.0));
        fc = mix(fc, foam, streak * 0.8);
        // brighter where it leaves the lip, thinner and paler towards the foot
        fc = mix(fc, foam, smoothstep(14.0, 0.0, dy) * 0.7);
        float fade = 1.0 - smoothstep(BOTTOM - 26.0, BOTTOM + 2.0, p.y);
        float fa = inside * smoothstep(-2.0, 3.0, dy) * fade * (1.0 - uFrozen * 0.55);
        col = mix(col, fc, fa); a = max(a, fa);
      }
    }

    // ---- the pool where it lands: foam rings pulsing outwards ----
    vec2 pq = (p - POOL) / POOL_R;
    float pd = length(pq);
    if (pd < 1.15) {
      float cyc = t * 0.42;
      float ringA = 0.0;
      for (int i = 0; i < 3; i++) {
        float r = fract(cyc + float(i) / 3.0);
        ringA += smoothstep(0.1, 0.0, abs(pd - r)) * (1.0 - r) * smoothstep(0.0, 0.2, r);
      }
      float base = (1.0 - smoothstep(0.55, 1.0, pd)) * 0.5;
      float v = clamp(base + ringA * 0.7, 0.0, 0.9) * (1.0 - smoothstep(1.0, 1.15, pd));
      col = mix(col, mix(water, foam, 0.55), v); a = max(a, v);
    }

    if (a < 0.004) discard;
    // the time of day's light, and a little moonlight on the water at night
    vec3 rgb = col * uTint + vec3(0.05, 0.065, 0.11) * a * uNight;
    float m = min(min(rgb.r, rgb.g), rgb.b);
    rgb += (m < 0.04 ? sqrt(m) / 2.5 - m : 0.04) * uCompensate;
    gl_FragColor = vec4(min(rgb, vec3(0.98)), a * uAlpha);
    #include <colorspace_fragment>
  }
`;
