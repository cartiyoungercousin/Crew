import type { TimeOfDayName } from '../../../shared/theme/sceneTokens';
import { blendKey, mixHex, type BlendMove, type SkyBlend } from '../style/timeOfDay';
import type { Season } from './motion';
import auroraNight from './themes/aurora-night.json';
import cloudTerrace from './themes/cloud-terrace.json';

export const PRESETS: readonly TimeOfDayName[] = ['morning', 'day', 'golden', 'night'];
/** Where a vignette's actors move: the sky, or a ribbon of road / runway / path / rail, or a pond */
export const STAGES = ['sky', 'road', 'runway', 'path', 'pond', 'rail'] as const;
export type StageId = (typeof STAGES)[number];

export interface BackdropPalette {
  sky: [string, string, string];
  hillsFar: string;
  hillsNear: string;
  hillsAlpha: number;
  moon: string;
  moonHalo: string;
  moonAlpha: number;
  starAlpha: number;
  windowAlpha: number;
  plinthTop: string;
  plinthSide: string;
  shadow: string;
  shadowAlpha: number;
  mote: string;
  moteAlpha: number;
  cloud?: string;
  cloudAlpha?: number;
  driftAlpha?: number;
  bird?: string;
  birdAlpha?: number;
  night: number;
  auroraAlpha?: number;
  snowAlpha?: number;
  sun?: string;
  sunHalo?: string;
  sunAlpha?: number;
  sunX?: number;
  sunY?: number;
  rays?: number;
  haze?: string;
  hazeAlpha?: number;
  hillsMist?: number;
  // the warm line of light along each ridge's crest (the low sun catching it).
  rim?: string;
  rimAlpha?: number;
  /** Soft brush mottling of the sky gradient (0 = a clean gradient) */
  mottle?: number;
  // A high plane's contrail now and then (the theme's `contrail` timing); 0 = none at this hour.
  trailAlpha?: number;
}

export interface CloudBand {
  parallax: number;
  width: [number, number];
  speed: [number, number];
  alpha: number;
}

export interface DriftSeason {
  /** An ambient atlas tile: "petal", "leaf", "seed" or "dot" */
  tile: string;
  tints: string[];
  alpha: number;
  size: [number, number];
  fall: number;
  wind: number;
  tumble: number;
  // 0..1: how much the sprite turns edge-on as it tumbles.
  flip: number;
}

export interface DayAmbientTheme {
  clouds: {
    count: number;
    // The share of the clouds in the far band (smaller, slower, less parallax).
    farShare: number;
    tiles: string[];
    band: [number, number];
    far: CloudBand;
    near: CloudBand;
  };
  drift: {
    count: number;
    parallax: number;
    sway: [number, number];
    swayPeriod: [number, number];
    tumblePeriod: [number, number];
    seasons: Record<Season, DriftSeason>;
  };
  birds: {
    // A flock may cross once per slot (s)
    slot: number;
    minGap: number;
    duration: number;
    skip: number;
    // [fewest, most] birds in a flock (a V).
    flock: [number, number];
    // Height range as fractions of the screen height.
    band: [number, number];
    size: number;
    spacing: number;
    flap: number;
    parallax: number;
  };
}

// The most ribbons one aurora layer draws (one full-screen quad, a short loop in the shader).
export const MAX_AURORA_RIBBONS = 3;
export const MAX_SNOW = 80;

// The most sprites the daytime layer may ever have on screen at once (clouds + drifters + the
// biggest flock).
export const DAY_AMBIENT_MAX = 30;

/** The sprites a theme's day layer can have at once: its batch is this big and never needs more */
export function ambientBudget(cfg: DayAmbientTheme | undefined): number {
  if (!cfg) return 0;
  return cfg.clouds.count + cfg.drift.count + cfg.birds.flock[1];
}

export interface AuroraRibbon {
  /** Where the curtain's foot sits, as a fraction of the screen height from the top */
  base: number;
  reach: number;
  // How fast it waves (1 = the default pace).
  speed: number;
  gain: number;
  low: string;
  high: string;
  waves: number;
  rays: number;
  seed: number;
}

export interface SnowTheme {
  count: number;
  /** flake size range (px at 1000 px tall); size also sets the speed and the parallax */
  size: [number, number];
  // px/s downwards for the smallest and the biggest flake.
  fall: [number, number];
  wind: number;
  sway: [number, number];
  swayPeriod: [number, number];
  parallax: [number, number];
  alpha: number;
  tint: string;
}

export interface AuroraTheme {
  ribbons: AuroraRibbon[];
  parallax: number;
  snow: SnowTheme;
}

export interface HillRidge {
  id: string;
  color: 'hillsFar' | 'hillsNear';
  parallax: number;
  base: number;
  amp: number;
  // [frequency, phase, weight] of each sine in the silhouette.
  waves: [number, number, number][];
  windows?: { count: number; size: [number, number] };
  trees?: { width: number; height: number; cover: number };
  // How far this ridge always fades into the haze (0 = none)
  aerial?: number;
  // Drawn by day only (it fades out with `night`): the far mountain range, which would merge with
  // the night hills.
  dayOnly?: boolean;
}

/** A plane's contrail drawn high across the day sky now and then */
export interface ContrailTheme {
  slot: number;
  skip: number;
  duration: number;
  linger: number;
  band: [number, number];
}

/** A lane is a line in the world, relative to the room: "W" and "D" are the floor's width and depth */
export interface LaneDef {
  a: [string, string];
  b: [string, string];
  y: number;
  width: number;
  color?: string;
  line?: string;
  /** A round pond instead of a ribbon */
  disc?: boolean;
}

export interface BackdropTheme {
  id: string;
  name: string;
  about?: string;
  signature: { id: string; note?: string };
  sky: { dither: number; stops: [number, number, number] };
  celestial: { parallax: number; pos: [number, number]; radius: number; halo: number };
  stars: {
    count: number;
    twinkling: number;
    period: [number, number];
    parallax: number;
    size: [number, number];
    band: [number, number];
  };
  hills: HillRidge[];
  plinth: { margin: number; thickness: number; radius: number; top: number };
  shadow: { size: number; drop: number; bob: [number, number] };
  motes: { count: number; size: [number, number]; rise: number; sway: number; parallax: number };
  lanes: Record<StageId, LaneDef>;
  stages: Record<StageId, { lane: StageId }>;
  vignettes: {
    max: number;
    modelScale: number;
    preset?: TimeOfDayName;
    weather?: boolean;
  };
  aurora?: AuroraTheme;
  /** The quiet daytime layer (clouds, petals, birds). Absent = none. */
  dayAmbient?: DayAmbientTheme;
  contrail?: ContrailTheme;
  islet?: { parallax: number };
  palettes: Record<TimeOfDayName, BackdropPalette>;
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

export function evalExpr(expr: string, width: number, depth: number): number {
  const terms = expr.replace(/\s+/g, '').match(/[+-]?[^+-]+/g) ?? [];
  let sum = 0;
  for (const term of terms) {
    const sign = term.startsWith('-') ? -1 : 1;
    const body = term.replace(/^[+-]/, '');
    let product = 1;
    for (const factor of body.split('*')) {
      product *= factor === 'W' ? width : factor === 'D' ? depth : Number(factor);
    }
    sum += sign * product;
  }
  return sum;
}

export interface LaneWorld {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y: number;
  width: number;
  latSign?: 1 | -1;
  dx: number;
  dz: number;
  length: number;
}

export function laneWorld(lane: LaneDef, width: number, depth: number): LaneWorld {
  const ax = evalExpr(lane.a[0], width, depth);
  const az = evalExpr(lane.a[1], width, depth);
  const bx = evalExpr(lane.b[0], width, depth);
  const bz = evalExpr(lane.b[1], width, depth);
  const length = Math.hypot(bx - ax, bz - az) || 1;
  return {
    ax,
    az,
    bx,
    bz,
    y: lane.y,
    width: lane.width,
    dx: (bx - ax) / length,
    dz: (bz - az) / length,
    length,
  };
}

export function validateTheme(theme: BackdropTheme): string[] {
  const problems: string[] = [];
  const hex = (path: string, value: unknown) => {
    if (typeof value !== 'string' || !HEX.test(value))
      problems.push(`${path}: "${String(value)}" is not #rrggbb`);
  };
  const num = (path: string, value: unknown, min = -Infinity, max = Infinity) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      problems.push(`${path}: ${String(value)} is not a number in ${min}..${max}`);
    }
  };
  const reference = theme.palettes.day;
  for (const preset of PRESETS) {
    const palette = theme.palettes[preset] as unknown as Record<string, unknown> | undefined;
    if (!palette) {
      problems.push(`palettes.${preset} is missing`);
      continue;
    }
    for (const key of Object.keys(reference)) {
      if (!(key in palette)) problems.push(`palettes.${preset}.${key} is missing`);
    }
    for (const key of Object.keys(palette)) {
      if (!(key in reference)) problems.push(`palettes.${preset}.${key} is not in the day palette`);
      const value = palette[key];
      if (key === 'sky') {
        if (!Array.isArray(value) || value.length !== 3)
          problems.push(`palettes.${preset}.sky needs 3 colours`);
        else value.forEach((c, i) => hex(`palettes.${preset}.sky[${i}]`, c));
      } else if (typeof value === 'string') hex(`palettes.${preset}.${key}`, value);
      else num(`palettes.${preset}.${key}`, value, 0, 1);
    }
  }
  for (const ridge of theme.hills) {
    num(`hills.${ridge.id}.base`, ridge.base, 0.3, 1);
    num(`hills.${ridge.id}.amp`, ridge.amp, 0, 0.2);
    num(`hills.${ridge.id}.parallax`, ridge.parallax, 0, 0.5);
    if (!(ridge.color in reference))
      problems.push(`hills.${ridge.id}.color "${ridge.color}" is not a palette key`);
    if (ridge.aerial !== undefined) num(`hills.${ridge.id}.aerial`, ridge.aerial, 0, 1);
    if (ridge.trees) {
      num(`hills.${ridge.id}.trees.width`, ridge.trees.width, 2, 40);
      num(`hills.${ridge.id}.trees.height`, ridge.trees.height, 0, 30);
      num(`hills.${ridge.id}.trees.cover`, ridge.trees.cover, 0, 1);
    }
  }
  for (const stage of STAGES) {
    const lane = theme.lanes[stage];
    if (!lane) {
      problems.push(`lanes.${stage} is missing`);
      continue;
    }
    for (const expr of [...lane.a, ...lane.b]) {
      if (!Number.isFinite(evalExpr(expr, 8, 8)))
        problems.push(`lanes.${stage}: "${expr}" is not an expression`);
    }
    num(`lanes.${stage}.y`, lane.y, -10, 20);
    num(`lanes.${stage}.width`, lane.width, 0, 12);
    if (lane.color) hex(`lanes.${stage}.color`, lane.color);
    if (!theme.stages[stage]) problems.push(`stages.${stage} is missing`);
  }
  num('stars.count', theme.stars.count, 0, 200);
  num('motes.count', theme.motes.count, 0, 80);
  num('vignettes.max', theme.vignettes.max, 0, 4);
  num('vignettes.modelScale', theme.vignettes.modelScale, 0.05, 2);
  if (theme.vignettes.preset !== undefined && !PRESETS.includes(theme.vignettes.preset))
    problems.push(`vignettes.preset "${theme.vignettes.preset}" is not a time of day`);
  if (theme.dayAmbient) validateDayAmbient(theme.dayAmbient, problems, hex, num);
  if (theme.contrail) {
    const c = theme.contrail;
    num('contrail.duration', c.duration, 5, 120);
    num('contrail.linger', c.linger, 0, 120);
    num('contrail.slot', c.slot, c.duration + c.linger, 3600);
    num('contrail.skip', c.skip, 0, 1);
    num('contrail.band[0]', c.band[0], 0, 0.6);
    num('contrail.band[1]', c.band[1], c.band[0], 0.6);
  }
  if (theme.islet) num('islet.parallax', theme.islet.parallax, 0, 0.5);
  if (theme.aurora) validateAurora(theme.aurora, problems, hex, num);
  return problems;
}

function validateAurora(
  aurora: AuroraTheme,
  problems: string[],
  hex: (path: string, value: unknown) => void,
  num: (path: string, value: unknown, min?: number, max?: number) => void,
): void {
  if (aurora.ribbons.length < 1 || aurora.ribbons.length > MAX_AURORA_RIBBONS)
    problems.push(`aurora.ribbons needs 1 to ${MAX_AURORA_RIBBONS} ribbons`);
  aurora.ribbons.forEach((r, i) => {
    const at = `aurora.ribbons[${i}]`;
    num(`${at}.base`, r.base, 0.05, 0.7);
    num(`${at}.reach`, r.reach, 0.04, 0.5);
    num(`${at}.speed`, r.speed, 0, 3);
    num(`${at}.gain`, r.gain, 0, 1);
    num(`${at}.waves`, r.waves, 0.2, 6);
    num(`${at}.rays`, r.rays, 2, 80);
    num(`${at}.seed`, r.seed, 0, 100);
    hex(`${at}.low`, r.low);
    hex(`${at}.high`, r.high);
  });
  num('aurora.parallax', aurora.parallax, 0, 0.5);
  const s = aurora.snow;
  num('aurora.snow.count', s.count, 0, MAX_SNOW);
  num('aurora.snow.size[0]', s.size[0], 1, 40);
  num('aurora.snow.size[1]', s.size[1], s.size[0], 40);
  num('aurora.snow.fall[0]', s.fall[0], 0, 80);
  num('aurora.snow.fall[1]', s.fall[1], s.fall[0], 80);
  num('aurora.snow.wind', s.wind, -60, 60);
  num('aurora.snow.sway[0]', s.sway[0], 0, 60);
  num('aurora.snow.sway[1]', s.sway[1], s.sway[0], 60);
  num('aurora.snow.swayPeriod[0]', s.swayPeriod[0], 1, 30);
  num('aurora.snow.swayPeriod[1]', s.swayPeriod[1], s.swayPeriod[0], 30);
  num('aurora.snow.parallax[0]', s.parallax[0], 0, 0.5);
  num('aurora.snow.parallax[1]', s.parallax[1], s.parallax[0], 0.5);
  num('aurora.snow.alpha', s.alpha, 0, 1);
  hex('aurora.snow.tint', s.tint);
}

function validateDayAmbient(
  ambient: DayAmbientTheme,
  problems: string[],
  hex: (path: string, value: unknown) => void,
  num: (path: string, value: unknown, min?: number, max?: number) => void,
): void {
  const { clouds, drift, birds } = ambient;
  num('dayAmbient.clouds.count', clouds.count, 0, 10);
  num('dayAmbient.clouds.farShare', clouds.farShare, 0, 1);
  num('dayAmbient.clouds.band[0]', clouds.band[0], 0, 1);
  num('dayAmbient.clouds.band[1]', clouds.band[1], clouds.band[0], 1);
  if (clouds.count > 0 && clouds.tiles.length === 0)
    problems.push('dayAmbient.clouds.tiles needs at least one tile');
  for (const [name, band] of [
    ['far', clouds.far],
    ['near', clouds.near],
  ] as const) {
    num(`dayAmbient.clouds.${name}.parallax`, band.parallax, 0, 0.5);
    num(`dayAmbient.clouds.${name}.width[0]`, band.width[0], 20, 400);
    num(`dayAmbient.clouds.${name}.width[1]`, band.width[1], band.width[0], 400);
    num(`dayAmbient.clouds.${name}.speed[0]`, band.speed[0], 0, 30);
    num(`dayAmbient.clouds.${name}.speed[1]`, band.speed[1], band.speed[0], 30);
    num(`dayAmbient.clouds.${name}.alpha`, band.alpha, 0, 1);
  }
  num('dayAmbient.drift.count', drift.count, 0, 16);
  num('dayAmbient.drift.parallax', drift.parallax, 0, 0.5);
  for (const key of ['sway', 'swayPeriod', 'tumblePeriod'] as const) {
    num(`dayAmbient.drift.${key}[0]`, drift[key][0], 0, 60);
    num(`dayAmbient.drift.${key}[1]`, drift[key][1], drift[key][0], 60);
  }
  for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
    const d = drift.seasons[season];
    const at = `dayAmbient.drift.seasons.${season}`;
    if (!d) {
      problems.push(`${at} is missing`);
      continue;
    }
    if (d.tints.length === 0 || d.tints.length > 4)
      problems.push(`${at}.tints needs 1 to 4 colours`);
    d.tints.forEach((c, i) => hex(`${at}.tints[${i}]`, c));
    num(`${at}.alpha`, d.alpha, 0, 1);
    num(`${at}.size[0]`, d.size[0], 1, 80);
    num(`${at}.size[1]`, d.size[1], d.size[0], 80);
    num(`${at}.fall`, d.fall, -60, 60);
    num(`${at}.wind`, d.wind, -60, 60);
    num(`${at}.tumble`, d.tumble, 0, 3);
    num(`${at}.flip`, d.flip, 0, 1);
  }
  num('dayAmbient.birds.duration', birds.duration, 4, 120);
  num('dayAmbient.birds.minGap', birds.minGap, 0, 600);
  num('dayAmbient.birds.slot', birds.slot, birds.duration + birds.minGap, 1200);
  num('dayAmbient.birds.skip', birds.skip, 0, 1);
  num('dayAmbient.birds.flock[0]', birds.flock[0], 0, 5);
  num('dayAmbient.birds.flock[1]', birds.flock[1], birds.flock[0], 5);
  num('dayAmbient.birds.size', birds.size, 4, 60);
  num('dayAmbient.birds.spacing', birds.spacing, 2, 80);
  num('dayAmbient.birds.flap', birds.flap, 0.2, 4);
  num('dayAmbient.birds.parallax', birds.parallax, 0, 0.5);
  if (ambientBudget(ambient) > DAY_AMBIENT_MAX)
    problems.push(
      `dayAmbient can have ${ambientBudget(ambient)} sprites at once; keep it to ${DAY_AMBIENT_MAX} or fewer`,
    );
}

function mixValue<T>(a: T, b: T, k: number): T {
  if (typeof a === 'string' && typeof b === 'string') return mixHex(a, b, k) as T;
  if (typeof a === 'number' && typeof b === 'number') return (a + (b - a) * k) as T;
  if (Array.isArray(a) && Array.isArray(b)) return a.map((v, i) => mixValue(v, b[i], k)) as T;
  return (k < 0.5 ? a : b) as T;
}

/** A palette k (0..1) of the way from `a` to `b`: every colour mixed in sRGB, every number lerped */
export function mixPalette(a: BackdropPalette, b: BackdropPalette, k: number): BackdropPalette {
  const t = Math.min(1, Math.max(0, k));
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(a) as (keyof BackdropPalette)[]) {
    out[key] = mixValue(a[key], b[key], t);
  }
  return out as unknown as BackdropPalette;
}

export class PaletteFade {
  current: BackdropPalette;
  private from: BackdropPalette;
  private to: BackdropPalette;
  private t = 1;
  private name: TimeOfDayName | null = null;
  private key: string | null = null;

  constructor(
    private readonly palettes: Record<TimeOfDayName, BackdropPalette>,
    private readonly seconds = 4,
  ) {
    this.current = palettes.day;
    this.from = palettes.day;
    this.to = palettes.day;
  }

  get fading(): boolean {
    return this.t < 1;
  }

  get period(): TimeOfDayName | null {
    return this.name;
  }

  // Head for a preset. The first call (or `instant`) snaps. Returns true when something changed.
  setPeriod(name: TimeOfDayName, instant = false): boolean {
    if (name === this.name && this.key === name) return false;
    const first = this.name === null;
    this.name = name;
    this.key = name;
    this.from = this.current;
    this.to = this.palettes[name];
    if (first || instant) {
      this.t = 1;
      this.current = this.to;
      this.from = this.to;
    } else {
      this.t = 0;
    }
    return true;
  }

  setBlend(blend: SkyBlend, how: BlendMove): boolean {
    const key = blendKey(blend);
    if (key === this.key) return false;
    const first = this.name === null;
    this.key = key;
    this.name = blend.name;
    const a = this.palettes[blend.a];
    const target =
      blend.k <= 0 || blend.a === blend.b
        ? a
        : blend.k >= 1
          ? this.palettes[blend.b]
          : mixPalette(a, this.palettes[blend.b], blend.k);
    this.to = target;
    if (first || how === 'snap') {
      this.t = 1;
      this.current = target;
      this.from = target;
    } else if (how === 'fade') {
      this.from = this.current;
      this.t = 0;
    } else if (this.t >= 1) {
      this.current = target;
      this.from = target;
    }
    return true;
  }

  // Advance the fade; true while the palette changed this step.
  step(dt: number): boolean {
    if (this.t >= 1) return false;
    this.t = Math.min(1, this.t + dt / this.seconds);
    const k = this.t * this.t * (3 - 2 * this.t);
    this.current = this.t >= 1 ? this.to : mixPalette(this.from, this.to, k);
    return true;
  }
}

export const CLOUD_TERRACE = cloudTerrace as unknown as BackdropTheme;

export const AURORA_NIGHT = auroraNight as unknown as BackdropTheme;

/** The backdrop themes there are, by id */
export const BACKDROP_THEME_IDS = ['cloud-terrace', 'aurora-night'] as const;
export type BackdropThemeId = (typeof BACKDROP_THEME_IDS)[number];

export function backdropThemeOf(id: BackdropThemeId): BackdropTheme {
  return id === 'aurora-night' ? AURORA_NIGHT : CLOUD_TERRACE;
}
