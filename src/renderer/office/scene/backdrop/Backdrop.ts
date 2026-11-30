import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Shape,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from 'three';
import type { TimeOfDayName } from '../../../shared/theme/sceneTokens';
import { publishAmbient, type AmbientSource } from '../../audio/ambience/ambientSources';
import { neutralPrecompensate } from '../style/lighting';
import type { BlendMove, SkyBlend } from '../style/timeOfDay';
import { ActorRig } from './actors';
import { ambientSourcesOf, QUIET_SOUND, soundAt, type SceneSound } from './ambientPublish';
import {
  ISLET_H,
  ISLET_SCALE,
  ISLET_W,
  hudChipCorner,
  isletSounds,
  onWindow,
  type IsletPlacement,
} from './islet';
import { planIslet } from './isletPlan';
import { IsletLayer } from './IsletLayer';
import { fillIsletColours, newIsletFrame } from './isletTint';
import { lifeAmounts } from './life';
import { ActorShadows, SHADOW_MAX_HEIGHT } from './shadows';
import { SpriteBatch, setColor } from './spriteBatch';
import { ModelLibrary, type ModelStatus } from './models';
import { actorDataOf } from './vignettes/actorData';
import { clamp, createRng, hash01, lerp } from './rng';
import {
  ambientAlphas,
  ambientClock,
  cloudPosition,
  contrailAt,
  dayKey,
  driftPosition,
  flockAt,
  flockBird,
  layoutClouds,
  layoutDrifters,
  layoutMotes,
  layoutStars,
  motePosition,
  parallaxFor,
  ridgeY,
  seasonOf,
  type BirdOut,
  type CloudSeed,
  type DriftOut,
  type DriftSeed,
  type Flock,
  type MoteSeed,
  type Offset2,
  type Season,
  type StarSeed,
  type Trail,
} from './motion';
import { Ribbons } from './ribbons';
import { fitLanes, silhouette } from './laneFit';
import { roomOutline, type OutlinePoint } from '../themeDetail/plan';
import {
  FlockGate,
  LayoutGate,
  actorExtent,
  lanesOverIslet,
  roomZone,
  platformZone,
  zoneRectFor,
  type ZoneLayout,
} from './zones';
import { PLATFORM_STAGES } from './platform';
import type { Poly, Rect } from './zoneGeometry';
import {
  auroraAlphas,
  layoutSnow,
  ribbonUniforms,
  snowPosition,
  type SnowOut,
  type SnowSeed,
} from './aurora';
import {
  AURORA_FRAG,
  FULLSCREEN_VERT,
  HILLS_FRAG,
  HILLS_VERT,
  PLINTH_FRAG,
  PLINTH_VERT,
  SKY_FRAG,
  SPRITE_FRAG,
  SPRITE_VERT,
} from './shaders';
import { buildAmbientAtlas, buildVignetteAtlas, type Atlas, type Tile } from './sprites';
import {
  ambientBudget,
  CLOUD_TERRACE,
  laneWorld,
  MAX_AURORA_RIBBONS,
  PaletteFade,
  STAGES,
  type BackdropPalette,
  type BackdropTheme,
  type LaneWorld,
  type StageId,
} from './theme';
import { catalogFor } from './vignettes/catalog';
import {
  drawRun,
  runFade,
  type ActorState,
  type DrawContext,
  type PoseSink,
} from './vignettes/engine';
import {
  EVENT_PATIENCE_SECONDS,
  SUSPEND_FADE_SECONDS,
  VignetteScheduler,
  type Run,
} from './vignettes/scheduler';
import { RARITIES, type VignetteDef } from './vignettes/types';
import {
  layoutWeather,
  weatherCount,
  weatherParticle,
  weatherTint,
  WEATHER_SPECS,
  WeatherScheduler,
  type WeatherKind,
  type WeatherOut,
  type WeatherSeed,
} from './weather';

export const PARTICLE_CAPACITY = 400;

/** Pixels at the top of the window that the toolbar covers: lanes are fitted below them */
const TOOLBAR_PX = 64;

// The aurora shader's uniforms that change every frame (the ribbons' own numbers are set once).
interface AuroraUniforms {
  uRes: { value: Vector2 };
  uOff: { value: Vector2 };
  uScale: { value: number };
  uTime: { value: number };
  uAlpha: { value: number };
}

export interface BackdropView {
  width: number;
  height: number;
  pan: Offset2;
  zoomRatio: number;
  // The room's camera (to project the plinth and the particles) and its screen px per world unit.
  camera: OrthographicCamera;
  pxPerUnit: number;
  room: { width: number; depth: number; wallHeight: number; outline?: readonly OutlinePoint[] };
  homeCamera?: OrthographicCamera;
  /** Reduced motion: no twinkle, no motes, no vignettes */
  reduced: boolean;
  allowVignettes: boolean;
  /** The composer's output pass will tone-map this; compensate the colours */
  composer: boolean;
  plinth?: boolean;
  ambient?: boolean;
  autoStep?: number;
}

// Why a vignette is or is not running.
export interface VignetteStatus {
  id: string;
  rarity: VignetteDef['rarity'];
  state: 'ready' | 'loading' | 'needs-asset';
  waitingOn: string[];
}

const scratchColor = new Color();
const STORM_CLOUD = '#A9B6C6';

const SUN_RADIUS = 30;

function hazeLineOf(theme: BackdropTheme): number {
  if (theme.hills.length === 0) return 0.72;
  return theme.hills.reduce((sum, h) => sum + h.base, 0) / theme.hills.length;
}

function fullscreenGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}

function uniforms<T extends Record<string, unknown>>(
  values: T,
): { [K in keyof T]: { value: T[K] } } {
  const out: Record<string, { value: unknown }> = {};
  for (const [k, v] of Object.entries(values)) out[k] = { value: v };
  return out as { [K in keyof T]: { value: T[K] } };
}

export function catalogModelIds(catalog: readonly VignetteDef[]): string[] {
  return [...new Set(catalog.flatMap((d) => d.actors.flatMap((a) => ModelLibrary.idsOf(a.model))))];
}

const RAD = Math.PI / 180;

export class Backdrop {
  /** Off = nothing is drawn (the scene shows its flat background). Set with setEnabled. */
  enabled = true;
  readonly theme: BackdropTheme;
  readonly scheduler: VignetteScheduler;
  readonly weather: WeatherScheduler;
  readonly models: ModelLibrary;
  readonly group = new Group();
  /** Seconds of rendered time; freezes when the scheduler stops rendering */
  time = 0;
  seasonOverride: Season | null = null;

  private readonly palette: PaletteFade;
  private readonly screen = new Scene();
  private readonly dummyCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly ambient: Atlas;
  private readonly sprites: Atlas;
  private readonly spriteUniforms;
  private readonly sky;
  private readonly hills;
  private readonly plinth;
  private readonly stars: SpriteBatch;
  private readonly windows: SpriteBatch;
  private readonly shadow: SpriteBatch;
  private readonly motes: SpriteBatch;
  private readonly islet: IsletLayer | null;
  private readonly isletFrame = newIsletFrame();
  private isletHold: number | null = null;
  private holdClock = 0;
  private soundClock = 1;
  private flockSound: SceneSound = { level: 0, pan: 0 };
  private driftLevel = 0;
  private readonly day: SpriteBatch;
  private readonly particles: SpriteBatch;
  // Aurora Night only: the ribbons (one full-screen quad), the snow (one batch) and what they need.
  private readonly aurora: {
    mesh: Mesh;
    uniforms: AuroraUniforms;
    low: Color[];
    high: Color[];
  } | null = null;
  private readonly snow: SpriteBatch | null = null;
  private readonly snowSeeds: SnowSeed[] = [];
  private readonly snowOut: SnowOut = { x: 0, y: 0, size: 0, parallax: 0, alpha: 0 };
  private readonly catalog: readonly VignetteDef[];
  private readonly starSeeds: StarSeed[];
  private readonly moteSeeds: MoteSeed[];
  private readonly cloudSeeds: CloudSeed[];
  private readonly driftSeeds: DriftSeed[];
  private readonly cloudTiles: Tile[];
  // scratch for the daytime layer: reused every frame, nothing is allocated
  private readonly flock: Flock = { slot: 0, count: 0, dir: 1, progress: 0, x: 0, y: 0, alpha: 0 };
  private readonly driftOut: DriftOut = { x: 0, y: 0, rot: 0, flip: 1 };
  private readonly birdOut: BirdOut = { x: 0, y: 0, frame: 0, scale: 1 };
  private readonly driftRgb = new Float32Array(12);
  private readonly weatherSeeds: Record<WeatherKind, WeatherSeed[]>;
  private readonly weatherOut: WeatherOut = { x: 0, y: 0, scale: 1, rot: 0, alpha: 0 };
  // How grey the clouds are this frame (0 = their own colour), set by the weather.
  private gloom = 0;
  private weatherDrawn = 0;
  private celebrateAt = 0;
  private driftSeason: Season | null = null;
  private driftComposer = false;
  private readonly windowSeeds: {
    x: number;
    y: number;
    size: number;
    period: number;
    phase: number;
  }[] = [];
  private readonly ribbons: Ribbons;
  /** Soft contact shadows under the actors on a lane (one instanced draw) */
  private readonly shadows = new ActorShadows();
  private readonly actors = new Group();
  private readonly rigs = new Map<number, ActorRig[]>();
  private readonly lanes = {} as Record<StageId, LaneWorld>;
  private readonly activeStages = new Set<StageId>();
  private paletteDirty = true;
  private lastComposer: boolean | null = null;
  private plinthMesh: Mesh | null = null;
  private plinthKey = '';
  private readonly corner = new Vector3();
  private readonly pA: Offset2 = { x: 0, y: 0 };
  private readonly rgb: [number, number, number] = [1, 1, 1];
  private view: BackdropView | null = null;
  private k = 1;
  private currentRun: Run | null = null;
  private currentRigs: ActorRig[] = [];
  private readonly sink: PoseSink;
  private readonly drawContext: DrawContext;

  constructor(
    theme: BackdropTheme = CLOUD_TERRACE,
    seed = 1,
    models: ModelLibrary = new ModelLibrary(),
  ) {
    this.theme = theme;
    this.models = models;
    this.palette = new PaletteFade(theme.palettes);
    this.catalog = catalogFor(theme.id);
    this.scheduler = new VignetteScheduler(
      this.catalog,
      seed,
      theme.vignettes.max,
      (d) => this.statusOf(d).state === 'ready',
    );
    this.weather = new WeatherScheduler(seed);
    this.weatherSeeds = {
      rain: layoutWeather('rain'),
      snow: layoutWeather('snow'),
    };
    this.ambient = buildAmbientAtlas();
    this.sprites = buildVignetteAtlas();
    this.starSeeds = layoutStars(theme.stars);
    this.moteSeeds = layoutMotes(theme.motes);
    const ambientCfg = theme.dayAmbient;
    this.cloudTiles = (ambientCfg?.clouds.tiles ?? []).flatMap((n) => {
      const tile = this.ambient.tiles.get(n);
      return tile ? [tile] : [];
    });
    this.cloudSeeds =
      ambientCfg && this.cloudTiles.length > 0 ? layoutClouds(ambientCfg.clouds) : [];
    this.driftSeeds = ambientCfg ? layoutDrifters(ambientCfg.drift) : [];
    this.models.prepare(catalogModelIds(this.catalog));

    const geometry = fullscreenGeometry();
    this.sky = uniforms({
      uRes: new Vector2(1, 1),
      uSky0: new Color(),
      uSky1: new Color(),
      uSky2: new Color(),
      uStops: new Vector3(...theme.sky.stops),
      uMoonPos: new Vector2(),
      uMoonR: theme.celestial.radius,
      uMoonAlpha: 0,
      uMoonCol: new Color(),
      uHaloCol: new Color(),
      uHalo: theme.celestial.halo,
      uDither: 0,
      uTime: 0,
      uMottle: 0,
      uHaze: new Color(),
      uHazeAlpha: 0,
      uHazeY: hazeLineOf(theme),
      uSunPos: new Vector2(),
      uSunR: SUN_RADIUS,
      uSunAlpha: 0,
      uSunCol: new Color(),
      uSunHaloCol: new Color(),
      uRays: 0,
      uTrail: new Vector4(),
      uTrailLook: new Vector2(),
    });
    const skyMesh = new Mesh(
      geometry,
      new ShaderMaterial({
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: this.sky,
        transparent: false,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    skyMesh.renderOrder = -100;
    skyMesh.frustumCulled = false;

    // Aurora Night: the ribbons sit over the sky and under the stars, additive (nothing is above
    // 0.92: no bloom)
    const auroraCfg = theme.aurora;
    if (auroraCfg) {
      const ribbons = auroraCfg.ribbons.slice(0, MAX_AURORA_RIBBONS);
      const slot = <T>(make: () => T): T[] => Array.from({ length: MAX_AURORA_RIBBONS }, make);
      const low = slot(() => new Color());
      const high = slot(() => new Color());
      const band = slot(() => new Vector4());
      const shape = slot(() => new Vector4());
      ribbons.forEach((r, i) => {
        const u = ribbonUniforms(r);
        band[i]!.set(...u.band);
        shape[i]!.set(...u.shape);
      });
      const auroraUniforms = uniforms({
        uRes: new Vector2(1, 1),
        uOff: new Vector2(),
        uScale: 1,
        uTime: 0,
        uAlpha: 0,
        uCount: ribbons.length,
        uBand: band,
        uShape: shape,
        uLow: low,
        uHigh: high,
      });
      const auroraMesh = new Mesh(
        geometry,
        new ShaderMaterial({
          vertexShader: FULLSCREEN_VERT,
          fragmentShader: AURORA_FRAG,
          uniforms: auroraUniforms,
          transparent: true,
          blending: AdditiveBlending,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      auroraMesh.renderOrder = -97;
      auroraMesh.frustumCulled = false;
      auroraMesh.visible = false;
      this.aurora = { mesh: auroraMesh, uniforms: auroraUniforms, low, high };
      this.snowSeeds = layoutSnow(auroraCfg.snow);
    }

    this.hills = theme.hills.map((ridge, i) => {
      const u = uniforms({
        uRes: new Vector2(1, 1),
        uOff: new Vector2(),
        uScale: 1,
        uCol: new Color(),
        uBase: ridge.base,
        uAmp: ridge.amp,
        uAlpha: 0,
        uW0: new Vector3(...(ridge.waves[0] ?? [1, 0, 0])),
        uW1: new Vector3(...(ridge.waves[1] ?? [1, 0, 0])),
        uW2: new Vector3(...(ridge.waves[2] ?? [1, 0, 0])),
        uWsum: ridge.waves.slice(0, 3).reduce((sum, w) => sum + w[2], 0) || 1,
        uTop: 0,
        uTrees: new Vector3(),
        uHaze: new Color(),
        uAerial: ridge.aerial ?? 0,
        uMist: 0,
        uRim: new Color(),
        uRimAlpha: 0,
      });
      const mesh = new Mesh(
        geometry,
        new ShaderMaterial({
          vertexShader: HILLS_VERT,
          fragmentShader: HILLS_FRAG,
          uniforms: u,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      mesh.renderOrder = -90 + i * 4;
      mesh.frustumCulled = false;
      return { ridge, uniforms: u, mesh };
    });

    const spriteMaterial = (atlas: Atlas) =>
      new ShaderMaterial({
        vertexShader: SPRITE_VERT,
        fragmentShader: SPRITE_FRAG,
        uniforms: {
          uAtlas: { value: atlas.texture },
          uRes: { value: new Vector2(1, 1) },
          uPan: { value: new Vector2() },
          uZoom: { value: 1 },
          uTime: { value: 0 },
          uCompensate: { value: 0 },
        },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: DoubleSide,
      });
    const ambientMaterial = spriteMaterial(this.ambient);
    const vignetteMaterial = spriteMaterial(this.sprites);
    this.spriteUniforms = [ambientMaterial.uniforms, vignetteMaterial.uniforms];
    this.islet = theme.islet ? new IsletLayer(theme.islet.parallax) : null;
    if (this.islet) this.spriteUniforms.push(...this.islet.uniformSets);
    this.stars = new SpriteBatch(ambientMaterial, theme.stars.count, -95);
    this.windows = new SpriteBatch(ambientMaterial, 32, -80);
    this.shadow = new SpriteBatch(ambientMaterial, 2, -60);
    this.motes = new SpriteBatch(ambientMaterial, theme.motes.count, -50);
    // the daytime layer: under the shadow blob and the motes, over the (night) sky and hills it
    // replaces
    this.day = new SpriteBatch(ambientMaterial, Math.max(1, ambientBudget(ambientCfg)), -65);
    this.day.mesh.visible = false;
    this.particles = new SpriteBatch(vignetteMaterial, PARTICLE_CAPACITY, -40);
    if (theme.aurora && this.snowSeeds.length > 0)
      this.snow = new SpriteBatch(ambientMaterial, this.snowSeeds.length, -55);

    // ridge windows: stable spots along the near ridge
    const near = theme.hills.find((h) => h.windows);
    if (near?.windows) {
      const rng = createRng(31);
      for (let i = 0; i < near.windows.count; i++) {
        const x = (i + 0.2 + rng() * 0.6) / near.windows.count;
        this.windowSeeds.push({
          x,
          y: ridgeY(near, x) + 0.012 + rng() * 0.03,
          size: lerp(near.windows.size[0], near.windows.size[1], rng()),
          period: 4 + rng() * 6,
          phase: rng() * 6.28,
        });
      }
    }
    for (const m of [
      skyMesh,
      ...(this.aurora ? [this.aurora.mesh] : []),
      ...(this.snow ? [this.snow.mesh] : []),
      this.stars.mesh,
      ...this.hills.map((h) => h.mesh),
      this.windows.mesh,
      this.day.mesh,
      ...(this.islet ? this.islet.meshes : []),
      this.shadow.mesh,
      this.motes.mesh,
      this.particles.mesh,
    ]) {
      this.screen.add(m);
    }

    this.plinth = uniforms({ uTop: new Color(), uSide: new Color() });
    this.ribbons = new Ribbons(theme);
    this.group.name = 'Backdrop';
    this.group.add(this.ribbons.group, this.actors, this.shadows.mesh);

    this.drawContext = {
      width: 1,
      height: 1,
      lanes: this.lanes,
      project: (x, y, z, out) => this.project(x, y, z, out),
      k: 1,
      modelScale: theme.vignettes.modelScale,
      fade: 1,
    };
    this.sink = {
      actor: (i, x, y, z, yaw, pitch, roll, scale, state, stage) =>
        this.poseActor(i, x, y, z, yaw, pitch, roll, scale, state, stage),
      particle: (name, x, y, scale, rot, alpha, tint) =>
        this.addParticle(name, x, y, scale, rot, alpha, tint),
    };
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.group.visible = on;
    if (!on) {
      this.scheduler.clear();
      this.flockGate.reset();
      this.weather.clear();
      this.isletHold = null;
      publishAmbient('backdrop', []);
    }
  }

  /** head for a time of day's palette (the lighting rig fades to the same preset at the same moment) */
  setPeriod(name: TimeOfDayName, instant = false): void {
    if (this.palette.setPeriod(name, instant)) this.paletteDirty = true;
  }

  // Show a moment of the continuous day (the scene clock's hour through blendAt), in step with the
  // lighting rig
  setBlend(blend: SkyBlend, how: BlendMove): void {
    if (this.palette.setBlend(blend, how)) this.paletteDirty = true;
  }

  get period(): TimeOfDayName | null {
    return this.palette.period;
  }

  get night(): number {
    return this.palette.current.night;
  }

  statusOf(def: VignetteDef): VignetteStatus {
    const waiting: string[] = [];
    let state: VignetteStatus['state'] = 'ready';
    for (const actor of def.actors) {
      const ids = ModelLibrary.idsOf(actor.model);
      const statuses: [string, ModelStatus][] = ids.map((id) => [id, this.models.status(id)]);
      if (statuses.some(([, s]) => s === 'ready')) continue;
      const loading = statuses.some(([, s]) => s === 'loading');
      if (loading && state === 'ready') state = 'loading';
      if (!loading) state = 'needs-asset';
      waiting.push(...statuses.map(([id]) => id));
    }
    return { id: def.id, rarity: def.rarity, state, waitingOn: waiting };
  }

  /** Every vignette and whether it runs now or waits on assets */
  statuses(): VignetteStatus[] {
    return this.catalog.map((d) => this.statusOf(d));
  }

  play(id: string): boolean {
    return this.scheduler.force(id) !== null;
  }

  celebrate(now: number = Date.now()): boolean {
    if (!this.enabled) return false;
    const taken = this.scheduler.queueEvent();
    if (taken) this.celebrateAt = now;
    return taken;
  }

  playWeather(kind: WeatherKind, seconds?: number): boolean {
    return this.weather.force(kind, seconds);
  }

  showRibbons(): void {
    this.ribbons.setAllGrown();
  }

  update(dt: number, view: BackdropView, date: Date = new Date()): void {
    this.view = view;
    this.time += dt;
    const { width: W, height: H } = view;
    this.k = clamp(H / 1000, 0.7, 1.4);
    this.group.visible = this.enabled;
    if (this.palette.step(dt)) this.paletteDirty = true;
    if (view.composer !== this.lastComposer) {
      this.lastComposer = view.composer;
      this.paletteDirty = true;
    }
    if (this.paletteDirty) this.applyPalette(this.palette.current, view.composer);
    const pal = this.palette.current;

    // full-screen layers
    const cel = this.theme.celestial;
    const moonPar = parallaxFor(cel.parallax, view.pan, view.zoomRatio);
    this.sky.uRes.value.set(W, H);
    this.sky.uMoonPos.value.set(
      W / 2 + (cel.pos[0] * W - W / 2) * moonPar.scale + moonPar.dx,
      H / 2 + (cel.pos[1] * H - H / 2) * moonPar.scale + moonPar.dy,
    );
    this.sky.uMoonR.value = cel.radius * this.k * moonPar.scale;
    this.sky.uMoonAlpha.value = pal.moonAlpha;
    // (a painted day sky is dithered too: its long soft gradients would band on an 8-bit screen)
    this.sky.uDither.value =
      this.theme.sky.dither * Math.max(pal.night, (pal.mottle ?? 0) > 0 ? 0.7 : 0);
    this.updateSky(pal, view, moonPar);
    for (const h of this.hills) {
      const p = parallaxFor(h.ridge.parallax, view.pan, view.zoomRatio);
      const u = h.uniforms;
      u.uRes.value.set(W, H);
      u.uOff.value.set(p.dx, p.dy);
      u.uScale.value = p.scale;
      const alpha = pal.hillsAlpha * (h.ridge.dayOnly ? 1 - pal.night : 1);
      u.uAlpha.value = alpha;
      h.mesh.visible = alpha > 0.004;
      const trees = h.ridge.trees;
      u.uTrees.value.set(
        (trees?.width ?? 1) * this.k,
        (trees?.height ?? 0) * this.k,
        trees?.cover ?? 0,
      );
      // the highest the crest (and its trees) can reach, in screen px: the quad starts there
      const crest = (h.ridge.base - h.ridge.amp) * H - (trees?.height ?? 0) * this.k;
      u.uTop.value = Math.max(0, (crest + p.dy - H / 2) * p.scale + H / 2 - 4);
      u.uMist.value = pal.hillsMist ?? 0;
      u.uRimAlpha.value = pal.rimAlpha ?? 0;
    }
    for (const u of this.spriteUniforms) {
      (u.uRes!.value as Vector2).set(W, H);
      (u.uPan!.value as Vector2).set(view.pan.x, view.pan.y);
      u.uZoom!.value = view.zoomRatio;
      u.uTime!.value = view.reduced ? 0 : this.time;
      u.uCompensate!.value = view.composer ? 1 : 0;
    }

    this.placeLanes(view);

    this.updateAurora(pal, view);
    this.updateSnow(pal, view);
    this.updateStars(pal, view);
    this.updateWindows(pal, view);
    if (view.plinth !== false) this.updateShadow(pal, view);
    this.updateMotes(pal, view);
    this.updateDayAmbient(pal, view, date);
    this.updateIslet(dt, pal, view, date);
    this.models.setNight(pal.night);
    this.updateVignettes(dt, view, date);
    this.updatePlinth(view);
  }

  private laneKey = '';
  private zoneRect: Rect = { x0: 0, y0: TOOLBAR_PX, x1: 1, y1: 1 };
  // Whether the ambient flock that is crossing may be drawn (it needs its strip of sky free in the
  // ledger).
  private readonly flockGate = new FlockGate();
  lanePlacement: ReturnType<typeof fitLanes> | null = null;
  private outlineSeen: readonly OutlinePoint[] | undefined = undefined;
  private outlineGen = 0;

  private placeLanes(view: BackdropView): void {
    const home = view.homeCamera;
    if (!home) {
      const key = `theme:${view.room.width.toFixed(2)}x${view.room.depth.toFixed(2)}`;
      if (key === this.laneKey) return;
      this.laneKey = key;
      for (const stage of STAGES)
        this.lanes[stage] = laneWorld(this.theme.lanes[stage], view.room.width, view.room.depth);
      this.ribbons.setLanes(this.lanes, key);
      this.setZones(view, view.camera);
      return;
    }
    const e = home.matrixWorld.elements;
    // (the room hands over the same outline array until its theme changes
    if (view.room.outline !== this.outlineSeen) {
      this.outlineSeen = view.room.outline;
      this.outlineGen++;
    }
    const key = [
      view.width,
      view.height,
      home.zoom.toFixed(4),
      e[12]!.toFixed(3),
      e[13]!.toFixed(3),
      e[14]!.toFixed(3),
      view.room.width.toFixed(2),
      view.room.depth.toFixed(2),
      view.room.wallHeight.toFixed(2),
      this.outlineGen,
    ].join('|');
    if (key === this.laneKey) return;
    this.laneKey = key;
    const scratch = new Vector3();
    const project = (x: number, y: number, z: number) => {
      scratch.set(x, y, z).project(home);
      return { x: (scratch.x * 0.5 + 0.5) * view.width, y: (-scratch.y * 0.5 + 0.5) * view.height };
    };
    const fitView = { width: view.width, height: view.height, top: TOOLBAR_PX, project };
    const fitRoom = {
      width: view.room.width,
      depth: view.room.depth,
      wallHeight: view.room.wallHeight,
      plinthMargin: this.theme.plinth.margin,
      plinthBottom: this.theme.plinth.top - this.theme.plinth.thickness,
      outline: view.room.outline ?? roomOutline(view.room, null),
    };
    const wanted = this.islet !== null && (view.ambient ?? view.plinth !== false);
    let placed: ReturnType<typeof fitLanes>;
    let placement: IsletPlacement | null = null;
    if (wanted) {
      const cel = this.theme.celestial;
      const mx = cel.pos[0] * view.width;
      const my = cel.pos[1] * view.height;
      const mr = cel.radius * this.k * cel.halo * 0.7;
      const plan = planIslet({
        view: fitView,
        room: fitRoom,
        laneDefs: this.theme.lanes,
        catalog: this.catalog,
        scale: this.k * ISLET_SCALE,
        avoid: [{ x0: mx - mr, y0: my - mr, x1: mx + mr, y1: my + mr }],
        keepClear: [hudChipCorner(view.width, TOOLBAR_PX)],
      });
      placed = plan.lanes;
      placement = plan.placement;
    } else placed = fitLanes(fitView, fitRoom, this.theme.lanes);
    this.lanePlacement = placed;
    this.roomPoly = roomZone(silhouette(fitView, fitRoom));
    this.releaseRoomHold();
    for (const stage of STAGES) this.lanes[stage] = placed[stage].world;
    this.ribbons.setLanes(this.lanes, key);
    this.setZones(view, home);
    this.placeIslet(home, view, placement);
  }

  private setZones(view: BackdropView, camera: OrthographicCamera): void {
    const scratch = new Vector3();
    const rect: Rect = { x0: 0, y0: TOOLBAR_PX, x1: view.width, y1: view.height };
    this.zoneRect = rect;
    const layout: ZoneLayout = {
      lanes: { ...this.lanes },
      project: (x, y, z) => {
        scratch.set(x, y, z).project(camera);
        return {
          x: (scratch.x * 0.5 + 0.5) * view.width,
          y: (-scratch.y * 0.5 + 0.5) * view.height,
        };
      },
      rect: zoneRectFor(view.width, view.height),
    };
    // (the running scenes' zones are cut again from the new layout
    this.scheduler.setGate(new LayoutGate(layout), () => this.ensureRoomHold());
    this.platformZones.length = 0;
    for (const stage of PLATFORM_STAGES) {
      const poly = platformZone(stage, layout);
      if (poly) this.platformZones.push([stage, poly]);
    }
  }

  private readonly trail: Trail = { x0: 0, y0: 0, x1: 0, y1: 0, alpha: 0 };

  // The painted day sky's per-frame uniforms
  private updateSky(
    pal: BackdropPalette,
    view: BackdropView,
    par: { dx: number; dy: number; scale: number },
  ): void {
    const { width: W, height: H } = view;
    const sky = this.sky;
    sky.uTime.value = view.reduced ? 0 : this.time;
    sky.uMottle.value = pal.mottle ?? 0;
    sky.uHazeAlpha.value = pal.hazeAlpha ?? 0;
    const sunAlpha = pal.sunAlpha ?? 0;
    sky.uSunAlpha.value = sunAlpha;
    sky.uRays.value = pal.rays ?? 0;
    if (sunAlpha > 0.001) {
      sky.uSunPos.value.set(
        W / 2 + ((pal.sunX ?? 0.2) * W - W / 2) * par.scale + par.dx,
        H / 2 + ((pal.sunY ?? 0.3) * H - H / 2) * par.scale + par.dy,
      );
      sky.uSunR.value = SUN_RADIUS * this.k * par.scale;
    }
    // a contrail now and then by day (never with reduced motion: it moves)
    const cfg = this.theme.contrail;
    const trailAlpha = pal.trailAlpha ?? 0;
    const look = sky.uTrailLook.value;
    if (
      cfg &&
      trailAlpha > 0.004 &&
      !view.reduced &&
      contrailAt(this.time, cfg, W, H, this.trail)
    ) {
      const t = this.trail;
      sky.uTrail.value.set(t.x0, t.y0, t.x1, t.y1);
      look.set(t.alpha * trailAlpha * 0.55, 1.5 * this.k);
    } else {
      look.set(0, 1);
    }
  }

  private applyPalette(p: BackdropPalette, composer: boolean): void {
    this.paletteDirty = false;
    setColor(this.sky.uSky0.value, p.sky[0], composer);
    setColor(this.sky.uSky1.value, p.sky[1], composer);
    setColor(this.sky.uSky2.value, p.sky[2], composer);
    setColor(this.sky.uMoonCol.value, p.moon, composer);
    setColor(this.sky.uHaloCol.value, p.moonHalo, composer);
    for (const h of this.hills) {
      setColor(h.uniforms.uCol.value, p[h.ridge.color], composer);
      setColor(h.uniforms.uHaze.value, p.haze ?? p.sky[2], composer);
      setColor(h.uniforms.uRim.value, p.rim ?? p.sky[2], composer);
    }
    setColor(this.sky.uHaze.value, p.haze ?? p.sky[2], composer);
    setColor(this.sky.uSunCol.value, p.sun ?? p.moon, composer);
    setColor(this.sky.uSunHaloCol.value, p.sunHalo ?? p.moonHalo, composer);
    setColor(this.plinth.uTop.value, p.plinthTop, composer);
    setColor(this.plinth.uSide.value, p.plinthSide, composer);
    const ribbons = this.theme.aurora?.ribbons;
    if (this.aurora && ribbons) {
      ribbons.slice(0, MAX_AURORA_RIBBONS).forEach((r, i) => {
        setColor(this.aurora!.low[i]!, r.low, composer);
        setColor(this.aurora!.high[i]!, r.high, composer);
      });
    }
  }

  private tint(hex: string, composer: boolean): void {
    setColor(scratchColor, hex, composer);
    this.rgb[0] = scratchColor.r;
    this.rgb[1] = scratchColor.g;
    this.rgb[2] = scratchColor.b;
  }

  private project(x: number, y: number, z: number, out: Offset2): void {
    const v = this.view;
    if (!v) return;
    this.corner.set(x, y, z).project(v.camera);
    out.x = (this.corner.x * 0.5 + 0.5) * v.width;
    out.y = (-this.corner.y * 0.5 + 0.5) * v.height;
  }

  private updateStars(pal: BackdropPalette, view: BackdropView): void {
    const { width: W, height: H } = view;
    this.stars.begin();
    if (pal.starAlpha > 0.004) {
      const tile = this.ambient.tiles.get('star')!;
      this.tint('#FFF6D8', view.composer);
      const par = this.theme.stars.parallax;
      for (const s of this.starSeeds) {
        const size = s.size * 2 * this.k;
        this.stars.push(
          s.x * W,
          s.y * H,
          size,
          size,
          0,
          par,
          2,
          tile,
          this.rgb[0],
          this.rgb[1],
          this.rgb[2],
          pal.starAlpha * (s.twinkles ? 0.95 : 0.7),
          s.twinkles && !view.reduced ? 0.65 : 0,
          s.period,
          s.phase,
        );
      }
    }
    this.stars.end();
  }

  private updateWindows(pal: BackdropPalette, view: BackdropView): void {
    const { width: W, height: H } = view;
    this.windows.begin();
    const alpha = pal.windowAlpha * pal.hillsAlpha;
    if (alpha > 0.004) {
      const tile = this.ambient.tiles.get('window')!;
      this.tint('#FFD98A', view.composer);
      const near = this.theme.hills.find((h) => h.windows);
      for (const w of this.windowSeeds) {
        const size = w.size * this.k;
        this.windows.push(
          w.x * W,
          w.y * H,
          size,
          size,
          0,
          near?.parallax ?? 0.08,
          2,
          tile,
          this.rgb[0],
          this.rgb[1],
          this.rgb[2],
          alpha,
          view.reduced ? 0 : 0.35,
          w.period,
          w.phase,
        );
      }
    }
    this.windows.end();
  }

  private updateAurora(pal: BackdropPalette, view: BackdropView): void {
    const aurora = this.aurora;
    if (!aurora) return;
    const alpha = auroraAlphas(pal, view.reduced).aurora;
    aurora.mesh.visible = alpha > 0.004;
    if (!aurora.mesh.visible) return;
    const par = parallaxFor(this.theme.aurora!.parallax, view.pan, view.zoomRatio);
    const u = aurora.uniforms;
    u.uRes.value.set(view.width, view.height);
    u.uOff.value.set(par.dx, par.dy);
    u.uScale.value = par.scale;
    u.uTime.value = view.reduced ? 0 : this.time;
    u.uAlpha.value = alpha;
  }

  private updateSnow(pal: BackdropPalette, view: BackdropView): void {
    const batch = this.snow;
    const cfg = this.theme.aurora?.snow;
    if (!batch || !cfg) return;
    const alphas = auroraAlphas(pal, view.reduced);
    batch.begin();
    if (alphas.snow > 0.004) {
      const tile = this.ambient.tiles.get('dot');
      if (tile) {
        this.tint(cfg.tint, view.composer);
        const { width: W, height: H } = view;
        const slack = 40 + 0.08 * Math.max(W, H);
        const out = this.snowOut;
        for (const s of this.snowSeeds) {
          snowPosition(s, this.time, W, H, slack, cfg, out);
          const size = out.size * this.k;
          batch.push(
            out.x,
            out.y,
            size,
            size,
            0,
            out.parallax,
            2,
            tile,
            this.rgb[0],
            this.rgb[1],
            this.rgb[2],
            out.alpha * alphas.snow,
          );
        }
      }
    }
    batch.end();
  }

  private updateShadow(pal: BackdropPalette, view: BackdropView): void {
    const { width: W, height: H, room, camera } = view;
    this.shadow.begin();
    const sh = this.theme.shadow;
    const pl = this.theme.plinth;
    camera.updateMatrixWorld();
    const bob = view.reduced ? 0 : sh.bob[0] * Math.sin((this.time / sh.bob[1]) * Math.PI * 2);
    const m = pl.margin;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [cx, cz] of [
      [-m, -m],
      [room.width + m, -m],
      [room.width + m, room.depth + m],
      [-m, room.depth + m],
    ] as const) {
      this.project(cx, pl.top - pl.thickness - sh.drop, cz, this.pA);
      minX = Math.min(minX, this.pA.x);
      maxX = Math.max(maxX, this.pA.x);
      minY = Math.min(minY, this.pA.y);
      maxY = Math.max(maxY, this.pA.y);
    }
    void W;
    void H;
    this.tint(pal.shadow, view.composer);
    const blob = this.ambient.tiles.get('blob')!;
    this.shadow.push(
      (minX + maxX) / 2,
      (minY + maxY) / 2 + bob,
      (maxX - minX) * sh.size,
      (maxY - minY) * sh.size * 0.9,
      0,
      0,
      2,
      blob,
      this.rgb[0],
      this.rgb[1],
      this.rgb[2],
      pal.shadowAlpha,
    );
    this.shadow.end();
  }

  private updateMotes(pal: BackdropPalette, view: BackdropView): void {
    const { width: W, height: H } = view;
    this.motes.begin();
    if (!view.reduced && pal.moteAlpha > 0.004) {
      const tile = this.ambient.tiles.get('mote')!;
      this.tint(pal.mote, view.composer);
      const fly = clamp((pal.moteAlpha - 0.3) / 0.5, 0, 1);
      for (let i = 0; i < this.moteSeeds.length; i++) {
        const m = this.moteSeeds[i]!;
        const p = motePosition(m, this.time, W, H);
        const size = m.size * this.k * (1 + fly * 0.8) * 2;
        this.motes.push(
          p.x,
          p.y,
          size,
          size,
          0,
          this.theme.motes.parallax,
          2,
          tile,
          this.rgb[0],
          this.rgb[1],
          this.rgb[2],
          pal.moteAlpha,
          fly * 0.6,
          2 + (i % 5) * 0.7,
          m.phase,
        );
      }
    }
    this.motes.end();
  }

  // Fill the drifters' tint table (up to four colours of the season) when the season or the output
  // path changed.
  private prepareDriftTints(season: Season, tints: readonly string[], composer: boolean): number {
    const n = Math.min(4, tints.length);
    if (season === this.driftSeason && composer === this.driftComposer) return n;
    this.driftSeason = season;
    this.driftComposer = composer;
    for (let i = 0; i < n; i++) {
      setColor(scratchColor, tints[i]!, composer);
      this.driftRgb[i * 3] = scratchColor.r;
      this.driftRgb[i * 3 + 1] = scratchColor.g;
      this.driftRgb[i * 3 + 2] = scratchColor.b;
    }
    return n;
  }

  private updateDayAmbient(pal: BackdropPalette, view: BackdropView, date: Date): void {
    const cfg = this.theme.dayAmbient;
    const batch = this.day;
    const alphas = ambientAlphas(pal, view.reduced);
    const cloudA = this.cloudSeeds.length > 0 ? alphas.cloud : 0;
    const driftA = this.driftSeeds.length > 0 ? alphas.drift : 0;
    const birdA = alphas.bird;
    const wanted = view.ambient ?? view.plinth !== false;
    this.flockSound.level = 0;
    this.driftLevel = wanted ? driftA : 0;
    if (!cfg || !wanted || (cloudA <= 0.004 && driftA <= 0.004 && birdA <= 0.004)) {
      if (batch.count > 0) {
        batch.begin();
        batch.end();
      }
      return;
    }
    const { width: W, height: H } = view;
    const k = this.k;
    const t = ambientClock(this.time, view.reduced);
    // how far past the screen edge a sprite waits unseen: the parallax slides it up to 40 px, a
    // zoom-out pulls it in
    const slack = 40 + 0.08 * Math.max(W, H);
    batch.begin();

    if (cloudA > 0.004) {
      this.tint(pal.cloud ?? '#FFFFFF', view.composer);
      // a rain or snow day greys the clouds a little (and thickens them): the quietest cue that the
      // weather turned
      const gloom = this.gloom;
      if (gloom > 0.004) {
        setColor(scratchColor, STORM_CLOUD, view.composer);
        this.rgb[0] = lerp(this.rgb[0], scratchColor.r, gloom);
        this.rgb[1] = lerp(this.rgb[1], scratchColor.g, gloom);
        this.rgb[2] = lerp(this.rgb[2], scratchColor.b, gloom);
      }
      const thick = 1 + gloom * 0.4;
      const pos = this.pA;
      for (const c of this.cloudSeeds) {
        const tile = this.cloudTiles[c.tile % this.cloudTiles.length]!;
        const w = c.w * k;
        cloudPosition(c, t, W, H, w / 2 + slack, pos);
        batch.push(
          pos.x,
          pos.y,
          w,
          (w * tile.h) / tile.w,
          0,
          c.parallax,
          2,
          tile,
          this.rgb[0],
          this.rgb[1],
          this.rgb[2],
          Math.min(0.95, c.alpha * cloudA * thick),
        );
      }
    }

    if (driftA > 0.004) {
      const season = this.seasonOverride ?? seasonOf(date);
      const d = cfg.drift.seasons[season];
      const tile = this.ambient.tiles.get(d.tile);
      const tints = this.prepareDriftTints(season, d.tints, view.composer);
      if (tile && tints > 0) {
        const out = this.driftOut;
        for (let i = 0; i < this.driftSeeds.length; i++) {
          const s = this.driftSeeds[i]!;
          const size = (d.size[0] + (d.size[1] - d.size[0]) * s.pick) * k;
          driftPosition(s, t, W, H, size + slack, d, out);
          const c = (i % tints) * 3;
          batch.push(
            out.x,
            out.y,
            size * out.flip,
            (size * tile.h) / tile.w,
            out.rot,
            cfg.drift.parallax,
            2,
            tile,
            this.driftRgb[c]!,
            this.driftRgb[c + 1]!,
            this.driftRgb[c + 2]!,
            d.alpha * driftA * s.shade,
          );
        }
      }
    }

    if (birdA > 0.004) {
      const b = cfg.birds;
      const wing0 = this.ambient.tiles.get('bird-0');
      const wing1 = this.ambient.tiles.get('bird-1');
      const pad = slack + (b.size + b.spacing * 3) * k;
      if (
        wing0 &&
        wing1 &&
        flockAt(t, b, W, H, pad, this.flock) &&
        this.flockGate.mayFly(
          this.flock,
          b,
          H,
          k,
          { ...this.zoneRect, x1: W, y1: H },
          this.scheduler,
        )
      ) {
        this.tint(pal.bird ?? '#8C6A5A', view.composer);
        this.flockSound.level = birdA * this.flock.alpha;
        this.flockSound.pan = clamp((this.flock.x / W) * 2 - 1, -1, 1);
        const out = this.birdOut;
        for (let i = 0; i < this.flock.count; i++) {
          flockBird(this.flock, i, t, b, k, out);
          const tile = out.frame === 0 ? wing0 : wing1;
          const w = b.size * k * out.scale;
          batch.push(
            out.x,
            out.y,
            w,
            (w * tile.h) / tile.w,
            0,
            b.parallax,
            2,
            tile,
            this.rgb[0],
            this.rgb[1],
            this.rgb[2],
            birdA * this.flock.alpha,
          );
        }
      }
    }
    batch.end();
  }

  private lifeCount = 0;

  private placeIslet(
    home: OrthographicCamera,
    view: BackdropView,
    placement: IsletPlacement | null,
  ): void {
    const islet = this.islet;
    if (!islet) return;
    this.releaseIsletHold();
    if (!placement) {
      islet.placement = null;
      this.isletAnchor = null;
      this.isletPoly = null;
      return;
    }
    const h = placement.home;
    this.isletPoly = [
      { x: h.x0, y: h.y0 },
      { x: h.x1, y: h.y0 },
      { x: h.x1, y: h.y1 },
      { x: h.x0, y: h.y1 },
    ];
    const ndc = this.corner.set(
      ((h.x0 + h.x1) / 2 / view.width) * 2 - 1,
      -((h.y0 + h.y1) / 2 / view.height) * 2 + 1,
      0,
    );
    ndc.unproject(home);
    const dir = home.getWorldDirection(this.dirScratch);
    const t = Math.abs(dir.y) > 1e-6 ? (0 - ndc.y) / dir.y : 0;
    this.isletAnchor = new Vector3().copy(ndc).addScaledVector(dir, t);
    islet.placement = placement;
  }

  private roomPoly: Poly | null = null;
  private roomHold: number | null = null;

  private releaseRoomHold(): void {
    if (this.roomHold !== null) this.scheduler.ledger.release(this.roomHold);
    this.roomHold = null;
  }

  // Keep the room in the zone ledger: no scene that stands on a lane may touch it.
  private ensureRoomHold(): void {
    const ledger = this.scheduler.ledger;
    if (this.roomHold !== null && !ledger.held().some((r) => r.id === this.roomHold))
      this.roomHold = null;
    if (this.roomHold !== null || !this.roomPoly) return;
    const held = this.scheduler.holdZones(
      'room',
      { ground: [], air: [], room: [this.roomPoly] },
      1e9,
    );
    this.roomHold = held ? held.id : null;
  }

  private readonly platformZones: [StageId, Poly][] = [];
  private isletPoly: Poly | null = null;

  private laneOverIslet(): boolean {
    const poly = this.isletPoly;
    if (!poly) return false;
    // (a scene that has just started has its stage in the list before its ribbon has begun to grow)
    const showing = new Set<StageId>(this.ribbons.showing());
    for (const run of this.scheduler.active) {
      showing.add(run.def.stage);
      for (const actor of run.def.actors) if (actor.stage) showing.add(actor.stage);
    }
    return lanesOverIslet(this.platformZones, poly, showing);
  }

  private isletAnchor: Vector3 | null = null;
  private readonly dirScratch = new Vector3();

  private followCamera(view: BackdropView): void {
    const islet = this.islet;
    const pl = islet?.placement;
    if (!islet || !pl || !this.isletAnchor) return;
    this.corner.copy(this.isletAnchor).project(view.camera);
    const cx = (this.corner.x * 0.5 + 0.5) * view.width;
    const cy = (-this.corner.y * 0.5 + 0.5) * view.height;
    const s = pl.homeScale * view.zoomRatio;
    const hw = (ISLET_W * s) / 2;
    const hh = (ISLET_H * s) / 2;
    pl.scale = s;
    pl.rect.x0 = cx - hw;
    pl.rect.x1 = cx + hw;
    pl.rect.y0 = cy - hh;
    pl.rect.y1 = cy + hh;
    islet.onScreen = onWindow(pl.rect, view.width, TOOLBAR_PX, view.height) > 0.01;
  }

  private releaseIsletHold(): void {
    if (this.isletHold !== null) this.scheduler.ledger.release(this.isletHold);
    this.isletHold = null;
  }

  // Keep the islet's rectangle in the zone ledger like a scene's zones
  private ensureIsletHold(): void {
    const pl = this.islet?.placement;
    const ledger = this.scheduler.ledger;
    if (this.isletHold !== null && !ledger.held().some((r) => r.id === this.isletHold))
      this.isletHold = null;
    if (!pl) {
      this.releaseIsletHold();
      return;
    }
    if (this.isletHold !== null) return;
    if (!pl.held) {
      this.releaseIsletHold();
      return;
    }
    const r = pl.home;
    const poly: Poly = [
      { x: r.x0, y: r.y0 },
      { x: r.x1, y: r.y0 },
      { x: r.x1, y: r.y1 },
      { x: r.x0, y: r.y1 },
    ];
    const held = this.scheduler.holdZones('scenery', { ground: [poly], air: [] }, 1e9);
    this.isletHold = held ? held.id : null;
  }

  private updateIslet(dt: number, pal: BackdropPalette, view: BackdropView, date: Date): void {
    const islet = this.islet;
    const season = this.seasonOverride ?? seasonOf(date);
    const wanted = view.ambient ?? view.plinth !== false;
    const raining = this.weather.kind === 'rain' ? this.weather.amount : 0;
    const snowing = this.weather.kind === 'snow' ? this.weather.amount : 0;
    if (islet) {
      this.followCamera(view);
      const f = this.isletFrame;
      f.time = this.time;
      f.frozenAt = 12.5;
      f.reduced = view.reduced;
      f.step = view.autoStep ?? 0;
      f.night = pal.night;
      f.season = season;
      f.rain = raining;
      f.frozen = season === 'winter' ? 1 : 0;
      fillIsletColours(f, pal.cloud ?? '#FFFFFF', view.composer);
      if (++this.holdClock >= 20) {
        this.holdClock = 0;
        this.ensureIsletHold();
        this.ensureRoomHold();
      }
      islet.yielding = this.laneOverIslet();
      islet.update(dt, f);
      const amounts = lifeAmounts(pal.night, season, Math.max(raining, snowing));
      this.lifeCount = wanted
        ? islet.updateLife(f, view.width, view.height, this.k, amounts, view.composer)
        : islet.updateLife(
            f,
            view.width,
            view.height,
            this.k,
            { butterfly: 0, dragonfly: 0, bat: 0 },
            view.composer,
          );
    }
    this.soundClock += dt;
    if (this.soundClock >= 0.25) {
      this.soundClock = 0;
      this.publishSounds(view, pal, season, raining, snowing, wanted);
    }
  }

  private publishSounds(
    view: BackdropView,
    pal: BackdropPalette,
    season: Season,
    rain: number,
    snow: number,
    wanted: boolean,
  ): void {
    const W = view.width;
    const H = view.height;
    const road: number[] = [];
    const pond: number[] = [];
    const fire: number[] = [];
    const birds: number[] = [];
    const gust: number[] = [];
    const leafGust: number[] = [];
    for (const run of this.scheduler.active) {
      const rigs = this.rigs.get(run.serial) ?? [];
      const xs: number[] = [];
      for (const rig of rigs) {
        if (!rig.group.visible || rig.group.scale.x < 0.02) continue;
        this.corner.copy(rig.group.position).project(view.camera);
        const x = (this.corner.x * 0.5 + 0.5) * W;
        const y = (-this.corner.y * 0.5 + 0.5) * H;
        if (x > 0 && x < W && y > TOOLBAR_PX && y < H) xs.push(x);
      }
      const id = run.def.id;
      if (id.endsWith('-gust')) {
        (id === 'leaf-gust' ? leafGust : gust).push(W / 2);
        continue;
      }
      if (xs.length === 0) continue;
      if (run.def.stage === 'road') road.push(...xs.slice(0, 2));
      else if (run.def.stage === 'pond') pond.push(...xs);
      if (id === 'camp-night') fire.push(...xs);
      if (
        run.def.actors.some((a) =>
          (Array.isArray(a.model) ? a.model : [a.model]).some(
            (m) => m === 'proc:bird' || m === 'proc:goose',
          ),
        )
      )
        birds.push(...xs);
    }
    const islet = this.islet;
    const sounds = islet?.placement
      ? isletSounds(islet.placement, W, TOOLBAR_PX, H, islet.shown, season === 'winter' ? 1 : 0)
      : [];
    const level = (xs: number[], per: number) =>
      xs.length === 0 ? QUIET_SOUND : soundAt(xs, W, Math.min(1, xs.length * per));
    this.published = ambientSourcesOf({
      on: this.enabled && wanted,
      reduced: view.reduced,
      night: pal.night,
      season,
      rain,
      snow,
      islet: sounds,
      flock: this.flockSound,
      drifters: this.driftLevel,
      birds: level(birds, 0.5),
      road: level(road, 0.5),
      pond: level(pond, 0.6),
      fire: level(fire, 1),
      gust: gust.length > 0 ? { level: 1, pan: 0 } : QUIET_SOUND,
      leafGust: leafGust.length > 0 ? { level: 1, pan: 0 } : QUIET_SOUND,
    });
    publishAmbient('backdrop', this.published);
  }

  /** what was last published to the ambient store (read by the capture scripts and tests */
  published: readonly AmbientSource[] = [];

  private addParticle(
    name: string,
    x: number,
    y: number,
    scale: number,
    rot: number,
    alpha: number,
    tint: number,
  ): void {
    const tile = this.sprites.tiles.get(name);
    if (!tile) return;
    const w = tile.w * scale * this.k;
    const h = tile.h * scale * this.k;
    let r = 1;
    let g = 1;
    let b = 1;
    if (tint >= 0) {
      scratchColor.setHex(tint);
      if (this.lastComposer) scratchColor.copy(neutralPrecompensate(scratchColor));
      r = scratchColor.r;
      g = scratchColor.g;
      b = scratchColor.b;
    }
    this.particles.push(
      x,
      tile.anchor === 'bottom' ? y - h / 2 : y,
      w,
      h,
      rot * RAD,
      0,
      tile.mask ? 2 : 0,
      tile,
      r,
      g,
      b,
      alpha,
    );
  }

  // Build the actors of a run the first time it is drawn: pick a model from each pool, make the
  // rigs
  private buildRigs(run: Run): ActorRig[] | null {
    const rigs: ActorRig[] = [];
    for (let i = 0; i < run.def.actors.length; i++) {
      const actor = run.def.actors[i]!;
      const ready = this.models.readyIds(actor.model);
      if (ready.length === 0) {
        for (const r of rigs) r.dispose();
        return null;
      }
      const id = ready[Math.floor(hash01(run.seed, i, 77) * ready.length) % ready.length]!;
      const data = actorDataOf(id);
      // A colour variant of the model, picked per run (Blender actors ship several)
      const variant = data
        ? ((actor.variant ? data.variants.find((x) => x.id === actor.variant) : undefined) ??
          data.variants[
            Math.floor(hash01(run.seed, i, 78) * data.variants.length) % data.variants.length
          ])
        : undefined;
      const model = this.models.make(id, {
        ...(actor.tint ? { tint: actor.tint } : {}),
        ...(variant ? { variant: variant.id } : {}),
      });
      if (!model) {
        for (const r of rigs) r.dispose();
        return null;
      }
      // Blender actors carry their own glowing materials (lit_*): the scene's bulbs would double
      // them
      const rig = new ActorRig(model, data && data.lit.length > 0 ? [] : actor.lights);
      rig.group.visible = false;
      this.actors.add(rig.group);
      rigs.push(rig);
    }
    return rigs;
  }

  private poseActor(
    i: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    roll: number,
    scale: number,
    state: ActorState,
    stage: StageId,
  ): void {
    const run = this.currentRun;
    const rig = this.currentRigs[i];
    if (!run || !rig) return;
    rig.pose(
      x,
      y,
      z,
      yaw,
      pitch,
      roll,
      scale,
      state,
      run.t,
      this.palette.current.night,
      this.drawContext.fade,
    );
    // a soft shadow on the ground under whatever stands or rolls on its lane (none for one hidden
    // deep in a portal)
    const lane = this.lanes[stage];
    if (scale > 0 && stage !== 'sky' && lane && y - lane.y < SHADOW_MAX_HEIGHT) {
      const e = actorExtent(run.def.actors[i]!);
      if (e && e.kind !== 'flyer' && e.kind !== 'plane') {
        const k = Math.min(1, state.s) * this.drawContext.fade;
        this.shadows.add(
          x,
          lane.y,
          z,
          Math.max(0.1, e.r) * 1.2,
          Math.max(0.12, e.len) * 0.55,
          yaw * RAD,
          k,
        );
      }
    }
  }

  private drawWeather(view: BackdropView): void {
    const kind = this.weather.kind;
    const amount = this.weather.amount;
    this.weatherDrawn = 0;
    if (!kind || amount <= 0.003) {
      this.gloom = 0;
      return;
    }
    const spec = WEATHER_SPECS[kind];
    this.gloom = amount * spec.gloom;
    const seeds = this.weatherSeeds[kind];
    const n = weatherCount(seeds.length, amount);
    const tint = weatherTint(spec, this.palette.current.night);
    const out = this.weatherOut;
    const t = this.weather.t;
    for (let i = 0; i < n; i++) {
      weatherParticle(spec, seeds[i]!, t, view.width, view.height, this.k, amount, out);
      this.addParticle(spec.sprite, out.x, out.y, out.scale, out.rot, out.alpha, tint);
    }
    this.weatherDrawn = n;
  }

  private updateVignettes(dt: number, view: BackdropView, date: Date): void {
    const allowed = view.allowVignettes && !view.reduced;
    if (view.reduced) {
      this.scheduler.clear();
      this.flockGate.reset();
      this.weather.clear();
    }
    const season = seasonOf(date);
    // a celebration asked for while the window was paused (no frames
    if (
      this.scheduler.eventPending &&
      date.getTime() - this.celebrateAt > EVENT_PATIENCE_SECONDS * 1000
    )
      this.scheduler.cancelEvent();
    // rain and snow days share the vignettes' gate
    this.weather.tick(dt, {
      allowed,
      season,
      day: dayKey(date),
      dryBusy: this.scheduler.active.some((r) => r.def.dry === true),
    });
    // a theme with its own snow (Aurora Night) has no rain or snow days
    if (this.theme.vignettes.weather === false) this.weather.clear();
    this.scheduler.tick(dt, {
      allowed,
      preset: this.theme.vignettes.preset ?? this.palette.period ?? 'day',
      season,
      day: dayKey(date),
      weather: this.weather.active,
      weatherKind: this.weather.kind,
    });
    if (!allowed) this.scheduler.dropFaded();
    this.particles.begin();
    this.shadows.begin();
    scratchColor.set(this.palette.current.shadow);
    this.shadows.setStyle(
      scratchColor,
      Math.min(0.5, Math.max(0.18, this.palette.current.shadowAlpha * 2.2)),
    );
    this.drawWeather(view);
    this.activeStages.clear();
    const ctx = this.drawContext;
    ctx.k = this.k;
    ctx.width = view.width;
    ctx.height = view.height;
    for (const run of this.scheduler.active) {
      let rigs = this.rigs.get(run.serial);
      if (!rigs) {
        const built = this.buildRigs(run);
        if (!built) continue;
        rigs = built;
        this.rigs.set(run.serial, rigs);
      }
      this.activeStages.add(run.def.stage);
      for (const a of run.def.actors) if (a.stage) this.activeStages.add(a.stage);
      ctx.fade = runFade(run.t, run.def.duration, run.suspended, SUSPEND_FADE_SECONDS);
      this.currentRun = run;
      this.currentRigs = rigs;
      drawRun(run, ctx, this.sink);
    }
    this.currentRun = null;
    this.shadows.end();
    this.particles.end();
    this.ribbons.update(dt, this.activeStages);
    // runs that are gone: take their actors out of the world
    if (this.rigs.size > this.scheduler.active.length) {
      const live = new Set(this.scheduler.active.map((r) => r.serial));
      for (const [serial, rigs] of this.rigs) {
        if (live.has(serial)) continue;
        for (const rig of rigs) rig.dispose();
        this.rigs.delete(serial);
      }
    }
  }

  private updatePlinth(view: BackdropView): void {
    const { room } = view;
    const key = `${room.width.toFixed(2)}x${room.depth.toFixed(2)}`;
    if (key === this.plinthKey && this.plinthMesh) return;
    this.plinthKey = key;
    if (this.plinthMesh) {
      this.group.remove(this.plinthMesh);
      this.plinthMesh.geometry.dispose();
    }
    const pl = this.theme.plinth;
    const m = pl.margin;
    const x0 = -m;
    const x1 = room.width + m;
    const z0 = -m;
    const z1 = room.depth + m;
    const r = Math.min(pl.radius, (x1 - x0) / 2, (z1 - z0) / 2);
    const shape = new Shape();
    shape.moveTo(x0 + r, z0);
    shape.lineTo(x1 - r, z0);
    shape.quadraticCurveTo(x1, z0, x1, z0 + r);
    shape.lineTo(x1, z1 - r);
    shape.quadraticCurveTo(x1, z1, x1 - r, z1);
    shape.lineTo(x0 + r, z1);
    shape.quadraticCurveTo(x0, z1, x0, z1 - r);
    shape.lineTo(x0, z0 + r);
    shape.quadraticCurveTo(x0, z0, x0 + r, z0);
    const geometry = new ExtrudeGeometry(shape, {
      depth: pl.thickness,
      bevelEnabled: false,
      curveSegments: 10,
    });
    geometry.rotateX(Math.PI / 2); // shape y -> world z; the extrusion hangs below
    const mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        vertexShader: PLINTH_VERT,
        fragmentShader: PLINTH_FRAG,
        uniforms: this.plinth,
        toneMapped: false,
      }),
    );
    mesh.position.y = pl.top;
    mesh.frustumCulled = false;
    mesh.userData.noAO = true;
    this.plinthMesh = mesh;
    this.group.add(mesh);
  }

  render(renderer: WebGLRenderer): void {
    if (!this.enabled || !this.view) return;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.screen, this.dummyCamera);
    renderer.clearDepth();
    renderer.autoClear = autoClear;
  }

  get stats(): {
    vignettes: number;
    instances: number;
    actors: number;
    weather: WeatherKind | null;
    weatherSprites: number;
  } {
    let actors = 0;
    for (const rigs of this.rigs.values()) actors += rigs.length;
    return {
      vignettes: this.scheduler.active.length,
      weather: this.weather.kind,
      weatherSprites: this.weatherDrawn,
      instances:
        this.stars.count +
        this.windows.count +
        this.shadow.count +
        this.motes.count +
        this.day.count +
        (this.snow?.count ?? 0) +
        (this.islet?.count ?? 0) +
        this.lifeCount +
        this.particles.count,
      actors,
    };
  }

  /** The rarities, for the docs */
  static readonly RARITIES = RARITIES;

  // `keepModels`: the actors' models are shared with another backdrop (a theme swap) and must
  // outlive this one.
  dispose(keepModels = false): void {
    for (const b of [
      this.stars,
      this.windows,
      this.shadow,
      this.motes,
      this.day,
      this.particles,
      ...(this.snow ? [this.snow] : []),
    ])
      b.dispose();
    this.screen.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh) (mesh.material as ShaderMaterial).dispose();
    });
    for (const rigs of this.rigs.values()) for (const rig of rigs) rig.dispose();
    this.rigs.clear();
    this.ribbons.dispose();
    this.islet?.dispose();
    this.shadows.dispose();
    publishAmbient('backdrop', []);
    this.plinthMesh?.geometry.dispose();
    if (!keepModels) this.models.dispose();
    this.ambient.texture.dispose();
    this.sprites.texture.dispose();
  }
}
