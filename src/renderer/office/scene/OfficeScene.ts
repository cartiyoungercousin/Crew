import {
  Color,
  NeutralToneMapping,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Object3D,
  type Texture,
} from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import type { GraphicsQuality } from '@shared/settings';
import { FrameLog } from '../../shared/perf/frameLog';
import { ContextWatch } from './contextWatch';
import { DESK_TOP_Y, layoutOffice, type OfficeLayout } from './deskLayout';
import { pieceOnDesk } from './decor/deskClutter';
import type { Rect } from './navGrid';
import { Backdrop, type BackdropView } from './backdrop/Backdrop';
import { backdropThemeOf, type BackdropThemeId } from './backdrop/theme';
import { TreehouseFx } from './themeFx/TreehouseFx';
import { detailLevelFor, type DetailLevel } from './themeDetail/ThemeDetail';
import { panFromCamera } from './backdrop/motion';
import type { EnvironmentKit } from './environment';
import {
  FrameScheduler,
  hasAmbientMotion,
  isAttended,
  isCalm,
  isLongQuiet,
  type FrameMode,
} from './frameScheduler';
import {
  buildDesk,
  disposeObject,
  disposeSharedFurniture,
  Globe,
  setMonitorViewScale,
  type DeskHandle,
} from './furniture';
import {
  CAMERA_DIRECTION,
  floorFrameFor,
  homeFrameFor,
  homeZoom,
  type HomeFrame,
} from './homeView';
import { WALL_HEIGHT } from './layout';
import { Room } from './room';
import { RoomDecor } from './decor/RoomDecor';
import { RoomExtras } from './decor/RoomExtras';
import { doorFramePoints } from './decorSlots';
import { SideDoors } from './sideDoors';
import type { DoorLabels, DoorSide } from '@shared/roomRow';
import { themeOf, type RoomTheme } from '@shared/roomStyle/themes';
import { LightingRig, MAX_DESK_LAMPS } from './style/lighting';
import { lampLights, type DeskLamp } from './style/lightPlan';
import { PostFx } from './style/postFx';
import {
  AutoQuality,
  QualityGovernor,
  lightDetailFor,
  lookForStep,
  stepDown,
} from './style/quality';
import { RoomLight } from './style/roomLight';
import { setDecorGlowOverride, setLampGlow } from './style/toon';
import {
  lampFollow,
  lampTarget,
  lampToggle,
  lampsExpire,
  type LampSwitch,
} from '../props/propModel';
import { EVALUATE_EVERY_MS, blendAt, type BlendMove } from './style/timeOfDay';
import { arc, sceneClock } from './style/sceneClock';
import { makeBlobShadowTexture } from './textures';

const INPUT_EVENTS = ['pointerdown', 'pointermove', 'wheel', 'keydown'] as const;

const CAMERA_DISTANCE = 40;
const DECORATE_ZOOM_MIN = 0.45;
const VIEW_HEIGHT = 9.4;
const VIEW_MIN_WIDTH = 13.4;
const MAX_PIXEL_RATIO = 1.5;
const MAX_DT = 0.1;
const MAX_DT_CALM = 0.25;
const PAN_MARGIN = 1.5;
/** Camera glides (focus, reset, zoom) take this long, eased */
export const GLIDE_SECONDS = 0.6;
/** The office has been unattended with the strip showing this long: switch to the light renderer */
const DESK_MODE_AFTER_MS = 3000;

export interface Projected {
  x: number;
  y: number;
  visible: boolean;
}

export class OfficeScene {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  readonly renderer: WebGLRenderer;
  readonly controls: MapControls;
  // The desks that stand in the room, keyed by the id of the agent who owns each (moved to its slot
  // by setLayout).
  readonly desks = new Map<string, DeskHandle>();
  readonly spareDesks = new Map<string, DeskHandle>();
  readonly globe: Globe;
  readonly shadowTexture: Texture;
  readonly labelLayer: HTMLElement;
  readonly rig: LightingRig;
  readonly light: RoomLight;
  readonly post: PostFx;
  backdrop: Backdrop;
  readonly themeFx = new TreehouseFx();
  layout: OfficeLayout;
  room: Room | null = null;
  readonly decor = new RoomDecor();
  // The window view, the lighting mood, the loft and the gold trim of the room's level (not shop
  // items).
  readonly extras = new RoomExtras();
  readonly sideDoors = new SideDoors();

  onFrame: ((dt: number, nowMs: number) => void) | null = null;
  isActive: (() => boolean) | null = null;
  fps = 0;
  onClick: ((clientX: number, clientY: number, shiftKey: boolean) => void) | null = null;
  onDoubleClick: ((clientX: number, clientY: number) => void) | null = null;
  reducedMotion = false;
  lastFrameMs = 0;
  // Frame intervals and JS work of the last rendered frames (dev handle `__office.scene.frameLog`
  readonly frameLog = new FrameLog();

  private kit: EnvironmentKit | null = null;
  private readonly homeTarget = new Vector3(4, 0.7, 4);
  private homeZoom = 1;
  private homeFrame: HomeFrame | null = null;
  private homeExtra: Rect | null = null;
  private followHome = true;
  /** followHome as it was when the current pointer gesture began (a plain click gives it back) */
  private followHomeBefore = true;
  private readonly panMin = new Vector3();
  private readonly panMax = new Vector3();
  private width = 1;
  private height = 1;
  private raf = 0;
  private running = false;
  private lastTime = 0;
  private lastRenderedMode: FrameMode = 'full';
  private readonly scheduler = new FrameScheduler();
  private overlayVisible = false;
  private paused = false;
  private framesRendered = 0;
  private paintAfterResize = false;
  private windowHidden = false;
  private lastInputAt = 0;
  private lastPointerAt = Number.NEGATIVE_INFINITY;
  private lastActiveAt = 0;
  private cameraMoved = false;
  private fpsFrames = 0;
  private fpsSince = 0;
  private focus: {
    t: number;
    fromTarget: Vector3;
    toTarget: Vector3;
    fromZoom: number;
    toZoom: number;
  } | null = null;
  private down: { x: number; y: number } | null = null;
  private readonly resizeObserver: ResizeObserver;
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly scratch = new Vector3();
  private readonly scratch2 = new Vector3();

  private quality: GraphicsQuality;
  private effectiveQuality: GraphicsQuality;
  private deskMode = false;
  private unattendedSince = 0;
  // A manual 'low' still steps down to 'off' by itself (as before).
  private readonly governor = new QualityGovernor();
  private readonly auto = new AutoQuality();
  private lastRenderAt = 0;
  private hourOverride: number | null = null;
  private lastTodCheck = Number.NEGATIVE_INFINITY;
  private clockT = 0;
  private lastLamp = -1;
  private lampSw: LampSwitch = null;
  private lampShown = 0;
  private lastShown = -1;
  private readonly contextWatch: ContextWatch;
  private lampSwPeriod: string | null = null;
  private todName: string | null = null;
  private themeDetailLevel: DetailLevel = 2;

  constructor(
    private readonly host: HTMLElement,
    labelLayer: HTMLElement,
    quality: GraphicsQuality = 'high',
  ) {
    this.labelLayer = labelLayer;
    this.quality = quality;
    this.effectiveQuality = quality;
    // With the composer on, SMAA does the anti-aliasing, so the canvas itself is not multisampled.
    this.renderer = new WebGLRenderer({
      antialias: quality === 'off',
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.domElement.className = 'office-canvas';
    host.appendChild(this.renderer.domElement);
    // a lost graphics context
    this.contextWatch = new ContextWatch(this.renderer.domElement, () => {
      this.rig.invalidateShadows();
      this.scheduler.wake();
    });

    this.scene.background = new Color('#F3E6D3');
    this.rig = new LightingRig(this.scene);
    this.light = new RoomLight(this.scene);
    this.rig.setQuality(quality, this.renderer);
    this.backdrop = new Backdrop();
    this.scene.add(this.backdrop.group);
    const blend0 = blendAt(this.currentHour());
    this.backdrop.setBlend(blend0, 'snap');
    this.themeFx.setPeriod(blend0.name, true);
    this.scene.add(this.themeFx.group);
    this.rig.setBlend(blend0, 'snap');
    labelLayer.dataset.scene = blend0.name === 'night' ? 'night' : 'day';
    document.documentElement.dataset.scene = labelLayer.dataset.scene;
    this.setSceneBackdrop();

    this.globe = new Globe();
    this.scene.add(this.globe.group);
    this.scene.add(this.decor.group);
    this.scene.add(this.extras.group);
    this.scene.add(this.sideDoors.group);
    this.extras.onChange = () => this.wake();
    this.extras.setPeriod(blend0.name);
    this.decor.onChange = () => {
      this.syncDeskClutter();
      this.rig.invalidateShadows();
      this.setHomeExtra(this.decor.bounds());
      this.wake();
    };
    // the ghost, the rings and the highlights are only drawn on top: a redraw, but the shadow map
    // stays
    this.decor.onVisual = () => this.wake();
    // a soft shadow under every piece the user put out, and a pool of light under the lamps
    this.decor.onLights = () => this.light.setDecorLight(this.decor.lightPlan());
    this.shadowTexture = makeBlobShadowTexture();
    this.layout = layoutOffice(0);
    this.post = new PostFx(this.renderer, this.scene, this.camera);
    this.setLayout(this.layout, []);

    this.camera.position.copy(this.homeTarget).addScaledVector(CAMERA_DIRECTION, CAMERA_DISTANCE);
    this.camera.zoom = this.homeZoom;
    this.camera.lookAt(this.homeTarget);

    // Pan + zoom only: rotation is disabled so the isometric angle never changes.
    this.controls = new MapControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.homeTarget);
    this.controls.enableRotate = false;
    this.controls.screenSpacePanning = true;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.14;
    this.controls.zoomToCursor = true;
    this.controls.minZoom = 0.45; // zoom out far enough to see the whole room again
    this.controls.maxZoom = 4.2;
    this.controls.zoomSpeed = 0.9;
    this.controls.update();

    // The user took the camera: stop reframing it when the room changes size
    this.controls.addEventListener('start', () => {
      this.followHomeBefore = this.followHome;
      this.followHome = false;
    });

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.handleDown);
    el.addEventListener('pointerup', this.handleUp);
    el.addEventListener('dblclick', this.handleDouble);
    document.addEventListener('visibilitychange', this.handleVisibility);
    window.addEventListener('focus', this.handleFocus);
    for (const type of INPUT_EVENTS) window.addEventListener(type, this.handleInput, true);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.watchPixelRatio();
    this.resize();
    this.applyQuality();
  }

  setKit(kit: EnvironmentKit): void {
    this.kit = kit;
    this.decor.setKit(kit);
    for (const [, desk] of [...this.desks, ...this.spareDesks]) {
      this.scene.remove(desk.group);
      desk.dispose();
    }
    this.desks.clear();
    this.spareDesks.clear();
    this.setLayout(this.layout, []);
  }

  setLayout(layout: OfficeLayout, owners: readonly string[], spares: readonly string[] = []): void {
    this.layout = layout;

    // the new room is built BEFORE the old one is freed
    const previous = this.room;
    this.room = new Room(layout, this.kit, this.rig.glassMat);
    if (previous) {
      this.scene.remove(previous.group);
      previous.dispose();
    }
    this.room.setCorkNotes(this.corkNotes);
    this.room.setCorkTag(this.corkTag);
    this.room.setBeanFill(this.beanFill);
    this.room.setTheme(this.theme);
    this.room.setDetailLevel(this.themeDetailLevel);
    if (this.lastShown >= 0) this.room.setLampLevel(this.lastShown);
    this.scene.add(this.room.group);
    this.decor.setLayout(layout);
    this.extras.setLayout(layout);
    this.sideDoors.setTheme(this.theme);
    this.sideDoors.setLabels(this.doorLabels);
    this.sideDoors.setLayout(layout);
    this.themeFx.setLayout(layout.width, layout.depth);
    this.rig.setRoom(layout.width, layout.depth);
    this.light.setLayout(layout);
    this.light.setThemeGlows(this.room.themeGlows);

    for (const id of [...this.desks.keys(), ...this.spareDesks.keys()]) {
      if (!owners.includes(id) && !spares.includes(id)) this.releaseDesk(id);
    }
    owners.forEach((id, i) => this.seatDesk(id, i));
    spares.forEach((id) => this.seatDesk(id, null));
    this.placeLamps();

    const globe = layout.furniture.find((f) => f.kind === 'globe');
    if (globe) this.globe.setPosition(globe.position.x, globe.position.z);

    // Camera: home view, pan limits and minimum zoom follow the room
    this.homeExtra = null;
    this.homeFrame = homeFrameFor(layout, null, this.doorFramePoints());
    this.homeTarget.copy(this.homeFrame.target);
    this.homeZoom = this.computeHomeZoom();
    this.panMin.set(-PAN_MARGIN, -2.5, -PAN_MARGIN);
    this.panMax.set(layout.width + PAN_MARGIN, 3, layout.depth + PAN_MARGIN);
    if (this.controls) {
      if (this.followHome) this.resetView();
    }
  }

  deskFor(id: string): DeskHandle {
    return this.desks.get(id) ?? this.spareDesks.get(id) ?? this.seatDesk(id, null);
  }

  seatDesk(id: string, slot: number | null): DeskHandle {
    let desk = this.desks.get(id) ?? this.spareDesks.get(id);
    if (!desk) {
      desk = buildDesk(this.kit, slot ?? this.desks.size);
      this.scene.add(desk.group);
    }
    if (slot === null) {
      this.desks.delete(id);
      this.spareDesks.set(id, desk);
      desk.group.visible = false;
    } else {
      this.spareDesks.delete(id);
      this.desks.set(id, desk);
      desk.setSlot(slot);
      desk.group.visible = true;
      if (this.lastLamp >= 0) desk.setLamp(this.lastLamp);
      const at = this.layout.slots[slot];
      if (at) {
        desk.group.position.set(at.transform.x, 0, at.transform.z);
        desk.group.rotation.y = at.transform.yaw;
      }
      this.syncDeskClutter(desk);
    }
    return desk;
  }

  private syncDeskClutter(only?: DeskHandle): void {
    const pieces = this.decor.surfacePieces();
    let changed = false;
    for (const desk of only ? [only] : this.desks.values()) {
      const g = desk.group;
      const at = { x: g.position.x, z: g.position.z, yaw: g.rotation.y };
      if (desk.setClutterVisible(!pieceOnDesk(at, pieces, DESK_TOP_Y))) changed = true;
    }
    if (changed) this.rig.invalidateShadows();
  }

  /** The agent left the room (or the office closed): its desk goes for good */
  releaseDesk(id: string): void {
    const desk = this.desks.get(id) ?? this.spareDesks.get(id);
    if (!desk) return;
    this.scene.remove(desk.group);
    desk.dispose();
    disposeObject(desk.group);
    this.desks.delete(id);
    this.spareDesks.delete(id);
  }

  refreshLamps(): void {
    this.placeLamps();
  }

  private beanFill = 0;

  setBeanFill(fill: number): void {
    if (fill === this.beanFill) return;
    this.beanFill = fill;
    this.room?.setBeanFill(fill);
    this.wake();
  }

  private theme: RoomTheme = themeOf('starter');

  setTheme(theme: RoomTheme): void {
    this.theme = theme;
    this.decor.setTheme(theme);
    this.room?.setTheme(theme);
    this.light.setThemeGlows(this.room?.themeGlows ?? []);
    this.sideDoors.setTheme(theme);
    this.rig.setThemeTint(theme.tint, theme.tintMix);
    this.themeFx.setActive(theme.fx === 'treehouse');
    this.wake();
  }

  private backdropId: BackdropThemeId = 'cloud-terrace';

  setBackdropTheme(id: BackdropThemeId): void {
    if (id === this.backdropId) return;
    this.backdropId = id;
    const old = this.backdrop;
    const next = new Backdrop(backdropThemeOf(id), 1, old.models);
    next.setBlend(blendAt(this.currentHour()), 'snap');
    next.setEnabled(old.enabled);
    next.seasonOverride = old.seasonOverride;
    this.scene.remove(old.group);
    this.scene.add(next.group);
    this.backdrop = next;
    if (old.enabled) this.post.setBackdrop(next);
    old.dispose(true);
    this.wake();
  }

  /** The backdrop theme on show */
  get backdropThemeId(): BackdropThemeId {
    return this.backdropId;
  }

  pulseBeanJar(strength?: number): void {
    this.room?.pulseBeanJar(strength);
    this.wake();
  }

  get beanJarGlowing(): boolean {
    return this.room?.beanJarGlowing ?? false;
  }

  beanJarMouth(out: Vector3): boolean {
    return this.room?.beanJarMouth(out) ?? false;
  }

  get beansInJar(): number {
    return this.room?.beansInJar ?? 0;
  }

  // The pinned notes drawn on the corkboard (null = the sample notes); kept so a rebuilt room draws
  // them again
  private corkNotes: readonly string[] | null = null;

  setCorkNotes(notes: readonly string[] | null): void {
    this.corkNotes = notes;
    this.room?.setCorkNotes(notes);
    this.wake();
  }

  private corkTag: string | null = null;

  setCorkTag(tag: string | null): void {
    if (tag === this.corkTag) return;
    this.corkTag = tag;
    this.room?.setCorkTag(tag);
    this.wake();
  }

  // how bright the room's own lights are, 0..1 (1 = as the time of day sets them).
  setRoomLights(level: number): void {
    this.rig.setLightLevel(level);
    this.light.setLevel(Math.min(1, Math.max(0, level)));
    this.wake();
  }

  // The door in the z = 0 wall, as a world point a little inside the room (the room-switch camera
  // glides to it)
  doorPoint(out: Vector3): Vector3 {
    return out.set(this.layout.door.x, 1.0, 0.6);
  }

  warm(root: Object3D): Promise<void> {
    const renderer = this.renderer;
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.post.sceneTarget);
      return renderer.compileAsync(root, this.camera, this.scene).then(
        () => undefined,
        () => undefined,
      );
    } catch {
      return Promise.resolve();
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  warmRoom(): Promise<void> {
    this.decor.settleNow();
    return this.warm(this.scene);
  }

  // the name each side door carries (null = no door there); kept so a rebuilt room writes them at
  // once.
  private doorLabels: DoorLabels = { left: null, right: null };

  setDoorLabels(labels: DoorLabels): void {
    this.doorLabels = labels;
    this.sideDoors.setLabels(labels);
    this.wake();
  }

  private doorFramePoints(): { x: number; y: number; z: number }[] {
    return doorFramePoints(this.layout.sideDoors);
  }

  pickDoor(clientX: number, clientY: number): DoorSide | null {
    const targets = this.sideDoors.hitTargets();
    if (targets.length === 0) return null;
    return this.sideDoors.sideOf(this.pick(clientX, clientY, targets));
  }

  /** Where the camera is looking and how far it is zoomed in (the room switch moves it by hand) */
  cameraPose(out: { target: Vector3; zoom: number }): void {
    out.target.copy(this.controls.target);
    out.zoom = this.camera.zoom;
  }

  setCameraPose(target: Vector3, zoom: number): void {
    this.followHome = false;
    this.focus = null;
    this.scratch2.copy(target).sub(this.controls.target);
    this.camera.position.add(this.scratch2);
    this.controls.target.copy(target);
    this.camera.zoom = zoom;
    this.camera.updateProjectionMatrix();
  }

  homePose(out: { target: Vector3; zoom: number }): void {
    out.target.copy(this.homeTarget);
    out.zoom = this.homeZoom;
  }

  get cameraBusy(): boolean {
    return this.focus !== null || this.cameraMoved;
  }

  private placeLamps(): void {
    const lamps: DeskLamp[] = [];
    for (const desk of this.desks.values()) {
      desk.group.updateMatrixWorld(true);
      const p = desk.group.localToWorld(desk.lampLocal.clone());
      lamps.push({ x: p.x, y: desk.lampLocal.y - 0.35, z: p.z, yaw: desk.group.rotation.y });
    }
    // (more desks than lights: the two desks of an arm share one, so the whole room is lit)
    this.rig.setDeskLamps(lampLights(lamps, MAX_DESK_LAMPS));
    this.light.setDesks(
      [...this.desks.values()].map((d) => ({
        x: d.group.position.x,
        z: d.group.position.z,
        yaw: d.group.rotation.y,
        chair: d.chair.group,
      })),
    );
  }

  start(): void {
    if (this.running || document.hidden) return;
    this.running = true;
    this.lastTime = performance.now();
    this.lastInputAt = this.lastTime;
    this.lastActiveAt = this.lastTime;
    this.scheduler.wake();
    this.fpsSince = this.lastTime;
    this.fpsFrames = 0;
    this.governor.reset();
    this.raf = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private readonly handleVisibility = (): void => {
    // Hidden windows do not render: no GPU work and no animation time passes.
    if (document.hidden) this.stop();
    else this.start();
  };

  private readonly handleFocus = (): void => {
    this.wake();
  };

  private readonly handleInput = (event: Event): void => {
    const now = performance.now();
    this.lastInputAt = now;
    // A pointer over the canvas means the user is looking at the office even if it is not focused
    if (event.type === 'pointermove' || event.type === 'pointerdown' || event.type === 'wheel') {
      this.lastPointerAt = now;
    }
    this.wake();
  };

  /** Crew House or the Dashboard is showing in this window (the office does not render) */
  get isPaused(): boolean {
    return this.paused;
  }

  get renderedFrames(): number {
    return this.framesRendered;
  }

  // Crew House or the Dashboard is showing in this window
  setPaused(paused: boolean): void {
    this.paused = paused;
    // Paused, the composer's render targets give their memory back (~150 MB on a Retina screen
    this.post.setSuspended(paused);
    if (!paused) this.scheduler.wake();
  }

  setOverlayVisible(visible: boolean): void {
    this.overlayVisible = visible;
  }

  setWindowHidden(hidden: boolean): void {
    this.windowHidden = hidden;
    if (!hidden) this.scheduler.wake();
  }

  get isWindowHidden(): boolean {
    return this.windowHidden;
  }

  get inDeskMode(): boolean {
    return this.overlayVisible && (this.deskMode || this.windowHidden);
  }

  /** something changed (an agent event, input): leave the calm rate for the next frame */
  wake(): void {
    if (this.scheduler.mode === 'calm' || this.scheduler.mode === 'steady') this.scheduler.wake();
  }

  get frameMode(): FrameMode {
    return this.scheduler.mode;
  }

  get viewWidth(): number {
    return this.width;
  }

  get viewHeight(): number {
    return this.height;
  }

  setQuality(quality: GraphicsQuality): void {
    // choosing a quality (even the one already set) lifts any automatic step-down
    if (quality === this.quality && quality === this.effectiveQuality && this.auto.step === 0)
      return;
    this.quality = quality;
    this.effectiveQuality = quality;
    this.governor.reset();
    this.auto.clear();
    this.applyQuality();
  }

  get activeQuality(): GraphicsQuality {
    return this.deskMode ? 'off' : this.levelQuality;
  }

  /** The quality level without desk mode */
  private get levelQuality(): GraphicsQuality {
    if (this.quality === 'high') return this.auto.step === 0 ? 'high' : 'low';
    return this.effectiveQuality;
  }

  get autoStep(): number {
    return this.quality === 'high' ? this.auto.step : 0;
  }

  private wantedPixelRatio(): number {
    if (this.deskMode) return 1;
    const look = lookForStep(this.autoStep);
    return Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO, look.pixelRatioCap);
  }

  private dprQuery: MediaQueryList | null = null;

  private watchPixelRatio(): void {
    this.dprQuery?.removeEventListener('change', this.handlePixelRatioChange);
    this.dprQuery = null;
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    query.addEventListener('change', this.handlePixelRatioChange);
    this.dprQuery = query;
  }

  private readonly handlePixelRatioChange = (): void => {
    this.watchPixelRatio();
    this.resize();
    this.wake();
  };

  private applyQuality(): void {
    const q = this.activeQuality;
    this.renderer.setPixelRatio(this.wantedPixelRatio());
    this.rig.setQuality(q === 'off' ? 'off' : q, this.renderer);
    // the animated backdrop belongs to the 'high' setting
    const backdropOn = this.quality === 'high' && !this.deskMode;
    this.backdrop.setEnabled(backdropOn);
    this.rig.setFlatBackground(!backdropOn);
    this.post.setBackdrop(backdropOn ? this.backdrop : null);
    this.post.setQuality(this.levelQuality);
    this.post.setDeskMode(this.deskMode);
    this.rig.setBackgroundCompensation(this.post.active);
    const lightDetail = lightDetailFor(
      this.quality,
      this.effectiveQuality,
      this.autoStep,
      this.deskMode,
    );
    this.light.setDetail(lightDetail, q === 'high');
    // the theme's detail is drawn in tiers on the same ladder
    this.themeDetailLevel = detailLevelFor(lightDetail);
    this.room?.setDetailLevel(this.themeDetailLevel);
    this.resize();
  }

  currentHour(): number {
    return this.hourOverride ?? sceneClock.hour();
  }

  // Dev only: pretend it is this hour (0..24); null goes back to the real clock.
  setHourOverride(hour: number | null): void {
    this.hourOverride = hour;
    this.lastTodCheck = Number.NEGATIVE_INFINITY;
    this.checkTimeOfDay(performance.now(), hour !== null);
    this.wake();
  }

  get lampSwitch(): LampSwitch {
    return this.lampSw;
  }

  // The level the room's lights show right now (0..1).
  get lampsShown(): number {
    return this.lampShown;
  }

  toggleLamps(): LampSwitch {
    this.setLampSwitch(lampToggle(this.lampShown));
    return this.lampSw;
  }

  setLampSwitch(sw: LampSwitch): void {
    this.lampSw = sw;
    this.lampSwPeriod = sw === null ? null : this.todName;
    if (sw === null) setDecorGlowOverride(null);
    else if (this.reducedMotion) this.lampShown = lampTarget(sw, this.rig.lampFactor);
    this.lastShown = -1; // paint the next frame
    this.wake();
  }

  // True while the lamps are still fading to the switch (the office keeps drawing frames until they
  // have settled).
  get lampsFading(): boolean {
    return (
      this.lampSw !== null &&
      Math.abs(lampTarget(this.lampSw, this.rig.lampFactor) - this.lampShown) > 0.002
    );
  }

  /** The scene clock's generation and hour last applied */
  private clockGen = -1;
  private lastBlendHour: number | null = null;

  private checkTimeOfDay(now: number, instant = false): void {
    const gen = sceneClock.generation;
    const every = this.hourOverride === null ? sceneClock.evaluateEveryMs : EVALUATE_EVERY_MS;
    if (now - this.lastTodCheck < every && gen === this.clockGen && !instant) return;
    this.lastTodCheck = now;
    const hour = this.currentHour();
    const blend = blendAt(hour);
    let how: BlendMove = 'follow';
    // (the first half second snaps
    if (instant || this.framesRendered < 30) how = 'snap';
    else if (
      gen !== this.clockGen ||
      this.lastBlendHour === null ||
      Math.abs(arc(this.lastBlendHour, hour)) > 0.5
    )
      how = this.reducedMotion ? 'snap' : 'fade';
    this.clockGen = gen;
    this.lastBlendHour = hour;
    this.todName = blend.name;
    if (lampsExpire(this.lampSwPeriod, blend.name)) this.setLampSwitch(null);
    this.rig.setBlend(blend, how);
    this.backdrop.setBlend(blend, how);
    this.themeFx.setPeriod(blend.name, how === 'snap' || this.reducedMotion);
    this.extras.setPeriod(blend.name);
    // Head labels are text with a halo: cream-on-dark by night, ink-on-cream by day
    this.labelLayer.dataset.scene = blend.name === 'night' ? 'night' : 'day';
    document.documentElement.dataset.scene = this.labelLayer.dataset.scene;
    this.setSceneBackdrop();
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    if (this.contextWatch.lost) return;

    // rAF keeps firing at the display's rate (cheap); the scheduler decides which ticks do the
    // work.
    const active = this.isActive ? this.isActive() : true;
    if (active) this.lastActiveAt = now;
    const fading = this.rig.fade.fading;
    // Polled (a cheap property read) instead of tracked from events, so the first frame is right
    // too.
    const focused = document.hasFocus();
    const attended = isAttended(now - this.lastPointerAt);
    const msSinceInput = now - Math.max(this.lastInputAt, this.lastActiveAt);
    const cameraMoving = this.cameraMoved || this.focus !== null;
    const calm = isCalm({
      actorsActive: active || fading,
      cameraMoving,
      msSinceInput,
      ambientMotion: hasAmbientMotion(this.reducedMotion),
      blurred: !focused,
      attended,
    });
    const render = this.scheduler.tick(now, {
      hidden: document.hidden || this.windowHidden || this.paused,
      blurred: !focused,
      attended,
      calm,
      longQuiet: isLongQuiet({ actorsActive: active || fading, cameraMoving, msSinceInput }),
    });
    if (!render) return;
    // dt is measured between RENDERED frames, so animation speed does not depend on the frame rate
    const mode = this.scheduler.mode;
    const maxDt = mode === 'calm' || this.lastRenderedMode === 'calm' ? MAX_DT_CALM : MAX_DT;
    this.lastRenderedMode = mode;
    const dt = Math.min(maxDt, Math.max(0, (now - this.lastTime) / 1000));
    const gapMs = now - this.lastTime;
    this.lastTime = now;

    this.fpsFrames++;
    if (this.framesRendered++ === 0) performance.mark('crew:first-frame');
    if (now - this.fpsSince >= 500) {
      this.fps = (this.fpsFrames * 1000) / (now - this.fpsSince);
      this.fpsFrames = 0;
      this.fpsSince = now;
    }

    const workStart = performance.now();
    this.updateDeskMode(now, focused);
    this.onFrame?.(dt, now);
    this.updateFocus(dt);
    this.cameraMoved = this.controls.update();
    this.clampPan();
    this.updateStyle(dt, now);
    this.post.render(dt);
    this.frameLog.record(gapMs, performance.now() - workStart);
    this.governQuality(now);
  };

  private updateDeskMode(now: number, focused: boolean): void {
    const away = this.overlayVisible && !focused && !isAttended(now - this.lastPointerAt);
    if (!away) this.unattendedSince = 0;
    else if (this.unattendedSince === 0) this.unattendedSince = now;
    const want = away && now - this.unattendedSince >= DESK_MODE_AFTER_MS;
    if (want !== this.deskMode) {
      this.deskMode = want;
      this.applyQuality();
    }
  }

  // lighting fade, clock, plants, lamps, steam: everything that makes the room feel alive.
  private updateStyle(dt: number, now: number): void {
    this.clockT += dt;
    this.checkTimeOfDay(now);
    this.rig.update(dt, now, this.renderer);
    const auto = this.rig.lampFactor;
    // the lamps follow the hour, or the user's switch (about half a second to fade; at once with
    // reduced motion)
    this.lampShown =
      this.lampSw === null
        ? auto
        : lampFollow(this.lampShown, lampTarget(this.lampSw, auto), dt, this.reducedMotion);
    const lamp = this.lampShown;
    // the hour's colour balance
    this.post.setGrade(this.rig.fade.current);
    const worldWidth = (this.camera.right - this.camera.left) / this.camera.zoom;
    this.light.update(this.clockT, this.rig.fade.current, {
      reduced: this.reducedMotion,
      pxScale: (this.width / worldWidth) * this.renderer.getPixelRatio(),
      lamp,
    });
    // (the desk lamps and the shared shade are an agent's presence: they always follow the hour,
    // never the switch)
    if (Math.abs(auto - this.lastLamp) > 0.002) {
      this.lastLamp = auto;
      setLampGlow(auto);
      for (const desk of this.desks.values()) desk.setLamp(auto);
    }
    if (Math.abs(lamp - this.lastShown) > 0.002) {
      this.lastShown = lamp;
      if (this.lampSw !== null) setDecorGlowOverride(lamp);
      this.room?.setLampLevel(lamp);
      this.globe.setLamp(lamp);
    }
    // the desks' state cues
    setMonitorViewScale(this.width / ((this.camera.right - this.camera.left) / this.camera.zoom));
    const cueMotion = this.reducedMotion ? 'still' : this.autoStep >= 2 ? 'lean' : 'full';
    for (const desk of this.desks.values()) desk.ambient(dt, this.clockT, cueMotion);
    this.room?.update(this.clockT, new Date(), this.reducedMotion);
    this.decor.update(this.clockT, cueMotion);
    this.extras.update(this.clockT, this.reducedMotion);
    this.sideDoors.update(dt, this.reducedMotion);
    this.rig.setWarmth(this.extras.warmth);
    if (this.backdrop.enabled) this.backdrop.update(dt, this.backdropView());
    if (this.themeFx.isActive) {
      const worldWidth = (this.camera.right - this.camera.left) / this.camera.zoom;
      this.themeFx.update(
        dt,
        this.clockT,
        this.width / worldWidth,
        this.renderer.getPixelRatio(),
        this.reducedMotion,
      );
    }
  }

  private readonly homeCamera = this.camera.clone();

  private readonly bdView: BackdropView = {
    width: 1,
    height: 1,
    pan: { x: 0, y: 0 },
    zoomRatio: 1,
    camera: this.camera,
    pxPerUnit: 1,
    room: { width: 8, depth: 8, wallHeight: WALL_HEIGHT },
    homeCamera: this.homeCamera,
    reduced: false,
    allowVignettes: false,
    composer: false,
  };

  // What the backdrop needs this frame: the camera's pan and zoom from home, the room's size, the
  // gates
  private backdropView(): BackdropView {
    const v = this.bdView;
    const e = this.camera.matrixWorld.elements;
    const worldWidth = (this.camera.right - this.camera.left) / this.camera.zoom;
    const ppu = this.width / worldWidth;
    const t = this.controls.target;
    v.width = this.width;
    v.height = this.height;
    v.pxPerUnit = ppu;
    v.pan = panFromCamera(
      [t.x - this.homeTarget.x, t.y - this.homeTarget.y, t.z - this.homeTarget.z],
      [e[0]!, e[1]!, e[2]!],
      [e[4]!, e[5]!, e[6]!],
      ppu,
    );
    v.zoomRatio = this.homeZoom > 0 ? this.camera.zoom / this.homeZoom : 1;
    v.room.width = this.layout.width;
    v.room.depth = this.layout.depth;
    // what the walls and the theme's shell draw beyond the bare box (a cornice, a roof edge)
    v.room.outline = this.room?.outline;
    const hc = this.homeCamera;
    hc.left = this.camera.left;
    hc.right = this.camera.right;
    hc.top = this.camera.top;
    hc.bottom = this.camera.bottom;
    hc.near = this.camera.near;
    hc.far = this.camera.far;
    hc.zoom = this.homeZoom;
    hc.position.copy(this.homeTarget).addScaledVector(CAMERA_DIRECTION, CAMERA_DISTANCE);
    hc.lookAt(this.homeTarget);
    hc.updateProjectionMatrix();
    hc.updateMatrixWorld(true);
    v.reduced = this.reducedMotion;
    v.allowVignettes =
      (this.scheduler.mode === 'full' || this.scheduler.mode === 'steady') &&
      !this.reducedMotion &&
      this.quality === 'high' &&
      this.auto.step < 2 &&
      !this.deskMode;
    v.composer = this.post.active;
    v.autoStep = this.auto.step;
    return v;
  }

  private governQuality(now: number): void {
    const ms = now - this.lastRenderAt;
    this.lastRenderAt = now;
    if (this.scheduler.mode !== 'full' || ms > 250 || this.deskMode) {
      this.governor.reset(now);
      this.auto.reset(now);
      return;
    }
    this.lastFrameMs = ms;
    if (this.quality === 'high') {
      const move = this.auto.report(now, ms);
      if (move) {
        const look = lookForStep(move.to);
        // A console warning reaches the main log (windows.ts forwards [crew:quality] lines to the
        // log folder)
        console.warn(
          `[crew:quality] frames are ${move.direction === 'down' ? 'slow' : 'fast again'} ` +
            `(median ${move.medianMs.toFixed(1)} ms): look step ${move.from} -> ${move.to} ` +
            `(pixel ratio cap ${look.pixelRatioCap}, soft shadows ${look.ao ? 'on' : 'off'}, backdrop on)`,
        );
        this.applyQuality();
      }
      return;
    }
    if (this.governor.report(now, ms)) {
      const next = stepDown(this.effectiveQuality);
      if (next) {
        console.warn(
          `[crew:quality] frames are slow: graphics quality ${this.effectiveQuality} -> ${next}`,
        );
        this.effectiveQuality = next;
        this.applyQuality();
      }
    }
  }

  resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.width = w;
    this.height = h;
    // the display's scale can change under a window of the same CSS size (dragged to another
    // monitor)
    const ratio = this.wantedPixelRatio();
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.post.resize(w, h);
    this.paintAfterResize = true;
    const aspect = w / h;
    const viewH = Math.max(VIEW_HEIGHT, VIEW_MIN_WIDTH / aspect);
    const viewW = viewH * aspect;
    this.camera.left = -viewW / 2;
    this.camera.right = viewW / 2;
    this.camera.top = viewH / 2;
    this.camera.bottom = -viewH / 2;
    this.camera.updateProjectionMatrix();
    if (this.inset > 0) this.applyViewInset();
    // The home zoom depends on the window's shape: refit it (no glide) while the camera is at home.
    if (this.homeFrame) {
      this.homeZoom = this.computeHomeZoom();
      if (this.followHome && this.focus === null) {
        this.camera.zoom = this.homeZoom;
        this.camera.updateProjectionMatrix();
      }
    }
    this.redrawNow();
  }

  private redrawNow(): void {
    if (!this.paintAfterResize) return;
    this.paintAfterResize = false;
    if (!this.running && this.framesRendered === 0) return;
    try {
      this.post.render(0);
    } catch {
      // a lost context or a half-built composer: the next frame draws it
    }
  }

  private setSceneBackdrop(): void {
    this.host.style.backgroundColor = this.rig.fade.target.background;
  }

  private revealTimer: ReturnType<typeof setTimeout> | null = null;

  revealFloor(): void {
    if (this.reducedMotion || !this.controls) return;
    const frame = floorFrameFor(this.layout);
    const viewW = this.camera.right - this.camera.left;
    const viewH = this.camera.top - this.camera.bottom;
    const fit = Math.min(
      viewW / 2 / Math.max(1e-3, frame.halfW * 1.08),
      viewH / 2 / Math.max(1e-3, frame.halfH * 1.08),
    );
    this.glideTo(frame.target, Math.min(1.2, Math.max(this.controls.minZoom, fit)));
    if (this.revealTimer !== null) clearTimeout(this.revealTimer);
    this.revealTimer = setTimeout(() => {
      this.revealTimer = null;
      if (this.followHome) this.resetView();
    }, 3400);
    this.wake();
  }

  // Frame the dressed floor too (null: just the desks).
  private setHomeExtra(raw: Rect | null): void {
    const extra: Rect | null =
      this.inset > 0
        ? {
            minX: Math.min(raw?.minX ?? 0, 0),
            maxX: Math.max(raw?.maxX ?? 0, this.layout.width),
            minZ: Math.min(raw?.minZ ?? 0, 0),
            maxZ: Math.max(raw?.maxZ ?? 0, this.layout.depth),
          }
        : raw;
    const same =
      extra === this.homeExtra ||
      (extra !== null &&
        this.homeExtra !== null &&
        Math.abs(extra.minX - this.homeExtra.minX) < 0.01 &&
        Math.abs(extra.maxX - this.homeExtra.maxX) < 0.01 &&
        Math.abs(extra.minZ - this.homeExtra.minZ) < 0.01 &&
        Math.abs(extra.maxZ - this.homeExtra.maxZ) < 0.01);
    if (same) return;
    this.homeExtra = extra;
    this.homeFrame = homeFrameFor(this.layout, extra, this.doorFramePoints());
    this.homeTarget.copy(this.homeFrame.target);
    this.homeZoom = this.computeHomeZoom();
    if (this.controls && this.followHome) this.resetView();
  }

  private computeHomeZoom(): number {
    if (!this.homeFrame) return 1;
    return homeZoom(
      this.homeFrame,
      (this.camera.right - this.camera.left) * (1 - this.inset / this.width),
      this.camera.top - this.camera.bottom,
      // (beside the Room panel every wall and corner must be in reach of the pointer
      this.inset > 0 ? DECORATE_ZOOM_MIN : undefined,
    );
  }

  private inset = 0;

  setViewInset(right: number): void {
    const next = Math.max(0, Math.min(Math.round(right), Math.floor(this.width * 0.6)));
    if (next === this.inset) return;
    this.inset = next;
    this.applyViewInset();
    // (the home view changes with the inset: the whole floor in the free part, or the room as it
    // was)
    this.homeExtra = null;
    this.setHomeExtra(this.decor.bounds());
    if (this.homeFrame) {
      this.homeZoom = this.computeHomeZoom();
      if (this.followHome && this.focus === null) this.resetView(this.reducedMotion);
    }
    this.wake();
  }

  private applyViewInset(): void {
    if (this.inset <= 0) this.camera.clearViewOffset();
    else
      this.camera.setViewOffset(
        this.width,
        this.height,
        this.inset / 2,
        0,
        this.width,
        this.height,
      );
    this.camera.updateProjectionMatrix();
  }

  setPanEnabled(on: boolean): void {
    this.controls.enabled = on;
    // the press that starts a drag never reaches the camera
    if (!on) this.followHomeBefore = this.followHome;
  }

  private clampPan(): void {
    const t = this.controls.target;
    const c = this.scratch.copy(t).clamp(this.panMin, this.panMax);
    const d = this.scratch2.copy(c).sub(t);
    if (d.lengthSq() > 1e-10) {
      this.camera.position.add(d);
      t.copy(c);
    }
  }

  // Smoothly pan + zoom to look at a world position (double-click on a character).
  focusOn(world: Vector3, zoom = 2.6): void {
    this.followHome = false;
    this.glideTo(
      new Vector3(world.x, Math.max(0.3, world.y * 0.6), world.z),
      Math.min(this.controls.maxZoom, zoom),
    );
  }

  resetView(instant = false): void {
    this.followHome = true;
    this.glideTo(this.homeTarget.clone(), this.homeZoom, instant);
  }

  /** zoom in or out by a factor around the current view centre, with the same glide */
  zoomBy(factor: number): void {
    this.followHome = false;
    const zoom = Math.min(
      this.controls.maxZoom,
      Math.max(this.controls.minZoom, this.camera.zoom * factor),
    );
    this.glideTo(this.controls.target.clone(), zoom);
  }

  private glideTo(target: Vector3, zoom: number, instant = false): void {
    this.focus = {
      t: instant || this.reducedMotion ? 1 : 0,
      fromTarget: this.controls.target.clone(),
      toTarget: target,
      fromZoom: this.camera.zoom,
      toZoom: zoom,
    };
  }

  private updateFocus(dt: number): void {
    const f = this.focus;
    if (!f) return;
    f.t = Math.min(1, f.t + dt / GLIDE_SECONDS);
    const k = f.t * f.t * (3 - 2 * f.t);
    const target = this.scratch.lerpVectors(f.fromTarget, f.toTarget, k);
    const delta = this.scratch2.copy(target).sub(this.controls.target);
    this.camera.position.add(delta);
    this.controls.target.copy(target);
    this.camera.zoom = f.fromZoom + (f.toZoom - f.fromZoom) * k;
    this.camera.updateProjectionMatrix();
    if (f.t >= 1) this.focus = null;
  }

  // How many pixels one metre is on screen at the current zoom (the Decorate tab's pick distance
  // follows it)
  viewScale(): number {
    return this.width / ((this.camera.right - this.camera.left) / this.camera.zoom);
  }

  // world point -> pixels inside the label layer.
  project(world: Vector3, out: Projected): void {
    const v = this.scratch.copy(world).project(this.camera);
    out.x = (v.x * 0.5 + 0.5) * this.width;
    out.y = (-v.y * 0.5 + 0.5) * this.height;
    out.visible =
      v.z > -1 &&
      v.z < 1 &&
      out.x > -80 &&
      out.x < this.width + 80 &&
      out.y > -80 &&
      out.y < this.height + 80;
  }

  // Nearest hit among `targets` under the pointer, or null.
  pick(clientX: number, clientY: number, targets: Object3D[]): Object3D | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(targets, false);
    return hits.length > 0 ? hits[0].object : null;
  }

  pickUtility(
    clientX: number,
    clientY: number,
  ): { id: string; label: string; object: Object3D } | null {
    const room = this.room;
    if (!room || room.utilities.length === 0) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(
      room.utilities.map((u) => u.object),
      true,
    );
    for (const hit of hits) {
      let node: Object3D | null = hit.object;
      while (node) {
        const id = node.userData.utility;
        if (typeof id === 'string') {
          const target = room.utilities.find((u) => u.id === id);
          return { id, label: target?.label ?? id, object: hit.object };
        }
        node = node.parent;
      }
    }
    return null;
  }

  pickGlobe(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.intersectObject(this.globe.group, true).length > 0;
  }

  // the key of the decor piece the pointer is on (the nearest one a ray hits), or null.
  pickDecorPiece(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.decor.pickPlaced(this.raycaster);
  }

  private readonly handleDown = (e: PointerEvent): void => {
    this.down = { x: e.clientX, y: e.clientY };
  };

  private readonly handleUp = (e: PointerEvent): void => {
    const d = this.down;
    this.down = null;
    if (!d || e.button !== 0) return;
    // A click, not a pan: the pointer barely moved.
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) {
      this.followHome = this.followHomeBefore; // a click did not move the camera
      this.onClick?.(e.clientX, e.clientY, e.shiftKey);
    }
  };

  private readonly handleDouble = (e: MouseEvent): void => {
    this.onDoubleClick?.(e.clientX, e.clientY);
  };

  dispose(): void {
    this.stop();
    this.contextWatch.dispose();
    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('focus', this.handleFocus);
    for (const type of INPUT_EVENTS) window.removeEventListener(type, this.handleInput, true);
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.handleDown);
    el.removeEventListener('pointerup', this.handleUp);
    el.removeEventListener('dblclick', this.handleDouble);
    this.resizeObserver.disconnect();
    this.dprQuery?.removeEventListener('change', this.handlePixelRatioChange);
    this.dprQuery = null;
    this.controls.dispose();
    this.post.dispose();
    if (this.revealTimer !== null) clearTimeout(this.revealTimer);
    this.decor.dispose();
    this.extras.dispose();
    this.sideDoors.dispose();
    this.room?.dispose();
    this.backdrop.dispose();
    this.themeFx.dispose();
    this.light.dispose();
    this.rig.dispose();
    disposeObject(this.scene);
    for (const desk of this.desks.values()) desk.dispose();
    for (const desk of this.spareDesks.values()) desk.dispose();
    this.desks.clear();
    this.spareDesks.clear();
    this.globe.dispose();
    disposeSharedFurniture();
    this.shadowTexture.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    el.remove();
  }
}
