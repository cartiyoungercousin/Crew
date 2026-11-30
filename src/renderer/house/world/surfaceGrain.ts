import {
  Color,
  DataTexture,
  LinearFilter,
  RedFormat,
  RepeatWrapping,
  UnsignedByteType,
  type Material,
} from 'three';

export const NOISE_SIZE = 64;

let noise: DataTexture | null = null;

export function grainNoise(): DataTexture {
  if (noise) return noise;
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE);
  let s = 0x2f6b1d;
  for (let i = 0; i < data.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    data[i] = (s >>> 16) & 0xff;
  }
  const t = new DataTexture(data, NOISE_SIZE, NOISE_SIZE, RedFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = t.minFilter = LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  noise = t;
  return t;
}

export const lawnFrost = { value: 0 };
export const FROST_COLOR = '#E9EFF3';
let frostColor: { value: Color } | null = null;
export function frostColorUniform(): { value: Color } {
  frostColor ??= { value: new Color(FROST_COLOR) };
  return frostColor;
}

export const GRAIN = {
  none: 0,
  lawn: 1,
  plank: 2,
  plaster: 3,
  shingle: 4,
  masonry: 5,
  paving: 6,
  asphalt: 7,
  timber: 8,
  foliage: 9,
  soil: 10,
  siding: 11,
  fabric: 12,
} as const;
export type GrainKind = keyof typeof GRAIN;

// The kit's material names by the grain they get (names not listed stay plain
const BY_NAME: Readonly<Record<string, GrainKind>> = (() => {
  const out: Record<string, GrainKind> = {};
  const add = (kind: GrainKind, names: string): void => {
    for (const n of names.split(/\s+/).filter(Boolean)) out[n] = kind;
  };
  add('lawn', 'lawn lawnDark lawnLight mown grass grassD grassL moss mossD');
  add('plank', 'floorA floorB floorBay deckA deckB tread');
  add('plaster', 'wallA wallB wainA wainB ceil soffit');
  add('shingle', 'roofA roofB roofC slate slateD roof');
  add(
    'masonry',
    'brick brickA brickB brickC brickCap stoneA stoneB stoneD stone stoneDark stoneCap baseStone baseStoneB stucco',
  );
  add('paving', 'paver paverB flagA flagB flagC curb curbDark edge coping');
  add('asphalt', 'asphalt asphaltB asphaltW');
  add(
    'timber',
    'timber timberB timberD timberDark oak oakD cedar cedarD walnut wood woodDark beam beamDark railWood capWood board slat slatB joist trunk wood_darkWood woodBark Bark_NormalTree',
  );
  add('foliage', 'leaf leafDark leafA leafB leafD leafGreen leafLight leafsGreen Leaves_NormalTree plant');
  add('soil', 'soil dirt gravelA gravelB gravelC coir coirDark');
  add('siding', 'siding sidingDark');
  add('fabric', 'curtain curtainFold cushion cloth');
  return out;
})();

export function grainForName(name: string): number {
  const kind = BY_NAME[name];
  if (kind) return GRAIN[kind];
  // the furniture models' upholstery: carpet, carpet_rose, carpetBlue_butter..
  if (name.startsWith('carpet')) return GRAIN.fabric;
  return 0;
}

// A material's grain: its own `userData.grain` (a kind name or number), else its name's.
export function grainOf(material: Material): number {
  const own = material.userData.grain as GrainKind | number | undefined;
  if (typeof own === 'number') return own;
  if (typeof own === 'string') return GRAIN[own] ?? 0;
  return grainForName(material.name);
}

/** Give a material a grain kind (the procedural kits, whose materials have no kit name) */
export function withGrain<T extends Material>(material: T, kind: GrainKind): T {
  material.userData.grain = kind;
  return material;
}

export const GRAIN_VERTEX_PARS = /* glsl */ `
varying vec3 vGrainPos;
varying vec3 vGrainN;
varying float vGrainDepth;`;

/** After `project_vertex`: the world position and normal (instanced or not) and the view depth */
export const GRAIN_VERTEX_MAIN = /* glsl */ `
{
  vec4 gP = vec4( transformed, 1.0 );
  vec3 gN = objectNormal;
  #ifdef USE_BATCHING
  gP = batchingMatrix * gP;
  gN = mat3( batchingMatrix ) * gN;
  #endif
  #ifdef USE_INSTANCING
  gP = instanceMatrix * gP;
  gN = mat3( instanceMatrix ) * gN;
  #endif
  vGrainPos = ( modelMatrix * gP ).xyz;
  vGrainN = mat3( modelMatrix ) * gN;
  vGrainDepth = - mvPosition.z;
}`;

export const GRAIN_FRAGMENT_PARS = (terrainY: number): string => /* glsl */ `
uniform float uGrain;
uniform float uLawnFrost;
uniform vec3 uFrostColor;
uniform sampler2D uGrainNoise;
varying vec3 vGrainPos;
varying vec3 vGrainN;
varying float vGrainDepth;
float gHash( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
// value noise: a random value per whole cell, smoothly blended; the hardware's bilinear blend of the noise tile does the four corners
// in one fetch, the weights bent to a smooth step first so no crease shows at the cell edges
float gNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  // (a touch of contrast: the tile's bytes spread a little narrower than the old hash did)
  return ( texture2D( uGrainNoise, ( i + f + 0.5 ) / ${NOISE_SIZE.toFixed(1)} ).r - 0.5 ) * 1.2 + 0.5;
}
// a soft darker line where a coordinate crosses a whole number of cells (a seam), antialiased, 0 away from it
float gSeam( float v, float cell, float width ) {
  float f = fract( v / cell );
  float d = min( f, 1.0 - f ) * cell;
  float fw = max( fwidth( v ) * 1.25, width );
  return 1.0 - smoothstep( 0.0, fw, d );
}
// a crack: the meandering line where a warped noise crosses one half (continuous and wandering, never a grid), only where a broad
// mask lets one run (sparse: the higher, the fewer); thinner than a pixel it fades instead of shimmering. 0 away from a crack.
float crewCrack( vec2 uv, float freq, float seed, float width, float sparse ) {
  // the mask first: most of a surface has no crack, and there the rest is never fetched
  float mask = smoothstep( sparse, sparse + 0.12, gNoise( uv * freq * 0.23 + seed * 1.7 ) );
  if ( mask <= 0.0 ) return 0.0;
  vec2 q = uv * freq + seed;
  // (warped twice, the second time finer: a crack zigzags, it does not curve like a hose)
  vec2 w = vec2( gNoise( q * 4.3 + 7.0 ), gNoise( q * 4.3 + 19.0 ) ) - 0.5;
  w += ( vec2( gNoise( q * 13.0 + 3.0 ), gNoise( q * 13.0 + 29.0 ) ) - 0.5 ) * 0.45;
  float n = gNoise( q + w * 0.5 );
  float fw = max( fwidth( n ), 1e-4 );
  float line = 1.0 - smoothstep( width, width + fw * 1.5, abs( n - 0.5 ) );
  line *= clamp( width * 3.0 / fw, 0.0, 1.0 );
  return line * mask;
}
vec3 crewGrain( vec3 base ) {
  int k = int( uGrain + 0.5 );
  if ( k == 0 ) return base;
  vec3 p = vGrainPos;
  vec3 n = normalize( vGrainN );
  vec3 an = abs( n );
  bool up = an.y > 0.6;
  vec2 uv = up ? p.xz : ( an.x > an.z ? vec2( p.z, p.y ) : vec2( p.x, p.y ) );
  // the fine detail fades out with distance (no shimmer); the broad variation stays
  float near = 1.0 - smoothstep( 7.0, 30.0, vGrainDepth );
  float g = 1.0;
  vec3 tint = vec3( 1.0 );
  float frost = 0.0;
  float lift = p.y - ${terrainY.toFixed(3)};
  if ( k == 1 ) {
    // lawn: broad sun-dried and lush patches, clover clumps, a fine blade speckle near
    float big = gNoise( uv * 0.09 + 11.0 );
    float mid = gNoise( uv * 0.55 + 7.1 );
    float fine = gNoise( uv * 6.0 );
    g = 1.0 + ( big - 0.5 ) * 0.2 + ( mid - 0.5 ) * 0.13 + ( fine - 0.5 ) * 0.11 * near;
    float dry = smoothstep( 0.58, 0.86, gNoise( uv * 0.06 + 3.3 ) );
    tint = mix( vec3( 0.96, 1.0, 1.03 ), vec3( 1.1, 1.05, 0.8 ), dry );
    // winter: the rime lies unevenly, thick in broad drifts and thin where the green shows through, a fine speckle near; only on
    // the flat (a grass blade or a bank stays green)
    if ( uLawnFrost > 0.0 && up ) {
      float drift = gNoise( uv * 0.13 + 21.0 );
      float speck = gNoise( uv * 3.1 + 5.0 );
      frost = uLawnFrost * clamp( 0.2 + drift * 0.8 + ( speck - 0.5 ) * 0.3 * near, 0.0, 0.88 );
    }
  } else if ( k == 2 ) {
    // wood floors and decks: the kit models the boards (two tones and the gaps, laid either way); each board gets a worn, uneven
    // patina and a fine fibre near, round so it never fights the boards' direction
    g = 1.0 + ( gNoise( uv * 1.1 ) - 0.5 ) * 0.09 + ( gNoise( uv * 7.0 ) - 0.5 ) * 0.06 * near;
    g *= 1.0 + ( gNoise( uv * 24.0 ) - 0.5 ) * 0.04 * ( 1.0 - smoothstep( 2.0, 6.0, vGrainDepth ) );
  } else if ( k == 3 ) {
    // plaster and paint: a barely-there mottle, a little dustier at the foot of an outside wall
    g = 1.0 + ( gNoise( uv * 0.7 ) - 0.5 ) * 0.035 + ( gNoise( uv * 4.0 ) - 0.5 ) * 0.02 * near;
    if ( !up && lift < 0.5 ) g *= mix( 0.93, 1.0, smoothstep( 0.0, 0.5, lift ) );
  } else if ( k == 4 ) {
    // shingles and slates: rows by height, staggered tiles each a little different, broad weathered streaks
    float hz = an.x > an.z ? p.z : p.x;
    float row = floor( p.y / 0.17 );
    float tw = 0.34;
    float col = floor( ( hz + mod( row, 2.0 ) * tw * 0.5 ) / tw );
    float h = gHash( vec2( row, col ) );
    g = 1.0 + ( h - 0.5 ) * 0.18 + ( gNoise( vec2( hz * 0.4, p.y * 0.15 ) ) - 0.5 ) * 0.14;
    g *= 1.0 - 0.06 * near * gSeam( p.y, 0.17, 0.006 );
  } else if ( k == 5 ) {
    // brick and stone: mottled by piece and by patch, a fine grit near, grime and a damp line at the foot of a wall
    float h = gNoise( uv * vec2( 2.2, 3.0 ) + 9.0 );
    g = 1.0 + ( h - 0.5 ) * 0.1 + ( gNoise( uv * 0.8 ) - 0.5 ) * 0.12 + ( gNoise( uv * 9.0 ) - 0.5 ) * 0.08 * near;
    if ( !up && lift < 0.7 ) {
      float edge = 0.32 + gNoise( vec2( uv.x * 1.7, 2.0 ) ) * 0.3;
      g *= mix( 0.82, 1.0, smoothstep( 0.0, edge, lift ) );
      tint = mix( vec3( 0.96, 1.0, 0.94 ), vec3( 1.0 ), smoothstep( 0.0, edge, lift ) );
    }
  } else if ( k == 6 ) {
    // paving: each flag its own shade, worn lighter patches, the odd stain, a grit near
    float h = gNoise( uv * 1.4 + 4.0 );
    g = 1.0 + ( h - 0.5 ) * 0.08 + ( gNoise( uv * 0.5 ) - 0.5 ) * 0.1 + ( gNoise( uv * 8.0 ) - 0.5 ) * 0.09 * near;
    float stain = smoothstep( 0.82, 0.95, gNoise( uv * 1.3 + 17.0 ) );
    g *= 1.0 - stain * 0.1;
    if ( up && near > 0.0 ) g *= 1.0 - 0.13 * crewCrack( uv, 0.9, 41.0, 0.004, 0.62 ) * near;
  } else if ( k == 7 ) {
    // asphalt: a speckle of aggregate near, darker patched repairs and lighter worn lanes far, the odd crack sealed with a line of
    // tar (a meandering dark ribbon, here and there, never a grid) and a drip of oil where a car stood
    float spec = gNoise( uv * 9.0 );
    g = 1.0 + ( spec - 0.5 ) * 0.1 * near + ( gNoise( uv * 0.25 ) - 0.5 ) * 0.14;
    float patchy = smoothstep( 0.7, 0.74, gNoise( uv * 0.18 + 5.0 ) );
    g *= 1.0 - patchy * 0.09;
    float far = 1.0 - smoothstep( 22.0, 60.0, vGrainDepth );
    if ( up && far > 0.0 ) {
      g *= 1.0 - 0.17 * crewCrack( uv, 0.32, 23.0, 0.009, 0.66 ) * far;
      float drip = smoothstep( 0.8, 0.9, gNoise( uv * 1.7 + 31.0 ) ) * smoothstep( 0.62, 0.72, gNoise( uv * 0.21 + 2.0 ) );
      g *= 1.0 - drip * 0.13 * far;
    }
  } else if ( k == 8 ) {
    // timber: a grain that runs along the board (up a post, along a deck), knots now and then
    vec2 q = up ? uv : vec2( uv.x, uv.y * 0.12 );
    float streak = gNoise( vec2( q.x * 1.2, q.y * 30.0 ) );
    if ( !up ) streak = gNoise( vec2( uv.x * 26.0, uv.y * 1.4 ) );
    g = 1.0 + ( streak - 0.5 ) * 0.11 * ( 0.35 + 0.65 * near ) + ( gNoise( uv * 0.9 ) - 0.5 ) * 0.06;
  } else if ( k == 9 ) {
    // foliage: no two bushes or trees the same green: a broad hue drift (sunny yellow-green to cool blue-green) and a leafy dapple
    float drift = gNoise( p.xz * 0.12 + p.y * 0.05 );
    tint = mix( vec3( 0.93, 1.0, 1.05 ), vec3( 1.08, 1.04, 0.88 ), drift );
    g = 1.0 + ( gNoise( vec2( p.x + p.y, p.z - p.y ) * 3.2 ) - 0.5 ) * 0.12 * ( 0.4 + 0.6 * near );
  } else if ( k == 10 ) {
    // soil and gravel: clods and stones
    g = 1.0 + ( gNoise( uv * 11.0 ) - 0.5 ) * 0.16 * near + ( gNoise( uv * 1.5 ) - 0.5 ) * 0.1;
  } else if ( k == 11 ) {
    // siding: the kit models the boards themselves (laps, battens); a weathered mottle, a faint grain and a dirtier foot
    g = 1.0 + ( gNoise( uv * 0.6 ) - 0.5 ) * 0.07 + ( gNoise( vec2( uv.x * 3.0, uv.y * 24.0 ) ) - 0.5 ) * 0.035 * near;
    if ( lift < 0.5 ) g *= mix( 0.88, 1.0, smoothstep( 0.0, 0.5, lift ) );
  } else if ( k == 12 ) {
    // cloth: a soft mottle and a weave too fine to see except up close
    g = 1.0 + ( gNoise( uv * 2.0 ) - 0.5 ) * 0.05;
    g *= 1.0 + ( gNoise( uv * 60.0 ) - 0.5 ) * 0.05 * ( 1.0 - smoothstep( 1.5, 4.0, vGrainDepth ) );
  }
  vec3 c = base * g * tint;
  // (the rime keeps a little of the lawn's patchiness, so it is never a flat sheet)
  if ( frost > 0.0 ) c = mix( c, uFrostColor * ( 1.0 + ( g - 1.0 ) * 0.5 ), frost );
  return c;
}`;

export const GRAIN_FRAGMENT_MAIN = /* glsl */ `
diffuseColor.rgb = crewGrain( diffuseColor.rgb );`;
