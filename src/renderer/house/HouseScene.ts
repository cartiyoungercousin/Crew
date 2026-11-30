import {
  Color,
  NeutralToneMapping,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Camera,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import type { GraphicsQuality } from '@shared/settings';
import { Backdrop, type BackdropView } from '../office/scene/backdrop/Backdrop';
import { FrameScheduler, isAttended, type FrameMode } from '../office/scene/frameScheduler';
import { PostFx } from '../office/scene/style/postFx';
import {
  FAST_FRAME_MS,
  QualityGovernor,
  RECOVER_SLOW_MS,
  RECOVER_SLOW_SHARE,
  stepDown,
} from '../office/scene/style/quality';
import { EVALUATE_EVERY_MS, blendAt, type BlendMove } from '../office/scene/style/timeOfDay';
import { arc, sceneClock } from '../office/scene/style/sceneClock';
import { OverviewCamera, type HouseCamera } from './camera/OverviewCamera';
import { zoomFactorFromWheel } from './camera/overviewMath';
import { HouseLighting } from './lighting/HouseLighting';

const MAX_PIXEL_RATIO = 1.5;
const OFF_PIXEL_RATIO = 1;

export function housePixelRatio(devicePixelRatio: number, quality: GraphicsQuality): number {
  const dpr = devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, quality === 'off' ? OFF_PIXEL_RATIO : MAX_PIXEL_RATIO);
}
const RECOVER_AFTER_MS = 20_000;
const RECOVER_MAX_MS = 5 * 60_000;
const FAILED_CLIMB_MS = 15_000;
const UPLOAD_SLICE_MS = 6;

export function texturesOf(root: Object3D): Texture[] {
  const out = new Set<Texture>();
  const add = (value: unknown): void => {
    const t = value as Texture | null;
    if (!t || !t.isTexture) return;
    const flags = t as Texture & { isRenderTargetTexture?: boolean; isVideoTexture?: boolean };
    if (flags.isRenderTargetTexture || flags.isVideoTexture || t.version === 0) return;
    out.add(t);
  };
  root.traverse((object) => {
    const material = (object as Object3D & { material?: Material | Material[] }).material;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) {
      for (const value of Object.values(m)) add(value);
      const uniforms = (m as Material & { uniforms?: Record<string, { value: unknown }> }).uniforms;
      if (uniforms) for (const u of Object.values(uniforms)) add(u?.value);
    }
  });
  return [...out];
}

export const BUILD_SETTLE_MS = 4000;
const QUALITY_ORDER: readonly GraphicsQuality[] = ['off', 'low', 'high'];

export function fastEnoughToClimb(frames: readonly number[]): boolean {
  if (frames.length === 0) return false;
  const sorted = [...frames].sort((a, b) => a - b);
  const mid = sorted[Math.floor(sorted.length / 2)] ?? Infinity;
  const slow = frames.filter((ms) => ms > RECOVER_SLOW_MS).length / frames.length;
  return mid < FAST_FRAME_MS && slow <= RECOVER_SLOW_SHARE;
}

// One level better than `q`, never above the user's setting. Pure, tested.
export function stepToward(q: GraphicsQuality, setting: GraphicsQuality): GraphicsQuality | null {
  const i = QUALITY_ORDER.indexOf(q);
  const top = QUALITY_ORDER.indexOf(setting);
  return i < top ? (QUALITY_ORDER[i + 1] ?? null) : null;
}
const MAX_DT = 0.1;
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'wheel', 'keydown'] as const;

export interface Projected {
  x: number;
  y: number;
  visible: boolean;
}

export interface PerfReport {
  frames: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  fps: number;
  cpuMeanMs: number;
  cpuP95Ms: number;
  drawCalls: number;
  triangles: number;
  drawCallsMax: number;
  quality: GraphicsQuality;
}

export class HouseScene {
  readonly scene = new Scene();
  readonly renderer: WebGLRenderer;
  readonly rig = new OverviewCamera();
  readonly lighting: HouseLighting;
  readonly post: PostFx;
  readonly backdrop = new Backdrop(undefined, 7);
  readonly labelLayer: HTMLElement;

  onFrame: ((dt: number, nowMs: number) => void) | null = null;
  // Asked every frame: is something moving (so the lights and shadows keep refreshing)?
  onClick: ((clientX: number, clientY: number, shift: boolean) => void) | null = null;
  onDoubleClick: ((clientX: number, clientY: number) => void) | null = null;
  onCamera: (() => void) | null = null;
  reducedMotion = false;
  fps = 0;
  overviewInput = true;
  keepAttended = false;

  private readonly scheduler = new FrameScheduler();
  private readonly governor = new QualityGovernor();
  private readonly resizeObserver: ResizeObserver;
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly scratch = new Vector3();
  private active: HouseCamera = this.rig;
  private quality: GraphicsQuality;
  private effectiveQuality: GraphicsQuality;
  private raf = 0;
  private running = false;
  private hidden = false;
  private lastTime = 0;
  private lastPointerAt = Number.NEGATIVE_INFINITY;
  private lastRenderAt = 0;
  private lastTod = Number.NEGATIVE_INFINITY;
  private hourOverride: number | null = null;
  private fpsFrames = 0;
  private fpsSince = 0;
  private width = 1;
  private height = 1;
  private drag: { x: number; y: number; moved: boolean; id: number } | null = null;
  private frameTimes: number[] = [];
  // The automatic step down's way back up
  private recover = {
    since: 0,
    fast: [] as number[],
    wait: RECOVER_AFTER_MS,
    lastUp: Number.NEGATIVE_INFINITY,
  };
  private cpuTimes: number[] = [];
  private callList: number[] = [];
  private triList: number[] = [];
  private readonly bdView: BackdropView;

  constructor(
    private readonly host: HTMLElement,
    labelLayer: HTMLElement,
    quality: GraphicsQuality,
  ) {
    this.labelLayer = labelLayer;
    this.quality = quality;
    this.effectiveQuality = quality;
    this.renderer = new WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(housePixelRatio(window.devicePixelRatio, quality));
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.localClippingEnabled = true;
    this.renderer.info.autoReset = false;
    this.renderer.domElement.className = 'house-canvas';
    host.appendChild(this.renderer.domElement);

    this.scene.background = new Color('#F3E6D3');
    this.lighting = new HouseLighting(this.scene);
    this.post = new PostFx(this.renderer, this.scene, this.rig.camera, { leanOff: true });
    this.bdView = {
      width: 1,
      height: 1,
      pan: { x: 0, y: 0 },
      zoomRatio: 1,
      camera: this.rig.camera,
      pxPerUnit: 1,
      room: { width: 8, depth: 8, wallHeight: 3 },
      reduced: false,
      allowVignettes: false,
      composer: false,
      plinth: false,
    };
    this.checkTimeOfDay(0, true);

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.handleDown);
    el.addEventListener('pointermove', this.handleMove);
    el.addEventListener('pointerup', this.handleUp);
    el.addEventListener('pointercancel', this.handleUp);
    el.addEventListener('wheel', this.handleWheel, { passive: false });
    el.addEventListener('dblclick', this.handleDouble);
    document.addEventListener('visibilitychange', this.handleVisibility);
    for (const type of INPUT_EVENTS) window.addEventListener(type, this.handleInput, true);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.applyQuality();
  }

  private firstPersonCap = false;

  setFirstPersonCap(on: boolean): void {
    if (on === this.firstPersonCap) return;
    this.firstPersonCap = on;
    this.applyQuality();
  }

  get activeQuality(): GraphicsQuality {
    return this.drawnQuality();
  }

  get budgetQuality(): GraphicsQuality {
    return this.effectiveQuality;
  }

  private drawnQuality(): GraphicsQuality {
    return this.firstPersonCap && this.effectiveQuality === 'high' ? 'low' : this.effectiveQuality;
  }

  setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality && quality === this.effectiveQuality) return;
    this.quality = quality;
    this.effectiveQuality = quality;
    this.governor.reset();
    this.recover = { since: 0, fast: [], wait: RECOVER_AFTER_MS, lastUp: Number.NEGATIVE_INFINITY };
    this.applyQuality();
  }

  restoreQuality(): void {
    if (this.effectiveQuality === this.quality) return;
    this.effectiveQuality = this.quality;
    this.governor.reset(performance.now());
    this.recover.since = 0;
    this.recover.fast = [];
    this.applyQuality();
  }

  private applyQuality(): void {
    const q = this.drawnQuality();
    const ratio = housePixelRatio(window.devicePixelRatio, q);
    // (setPixelRatio sets the canvas size again, which reallocates its drawing buffer even at the
    // same size)
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.lighting.setQuality(q === 'off' ? 'off' : q, this.renderer);
    const backdropOn = q === 'high';
    this.backdrop.setEnabled(backdropOn);
    this.lighting.setFlatBackground(!backdropOn);
    this.post.setBackdrop(backdropOn ? this.backdrop : null);
    this.post.setQuality(q);
    this.lighting.setBackgroundCompensation(this.post.active);
    this.resize();
  }

  currentHour(): number {
    return this.hourOverride ?? sceneClock.hour();
  }

  // Dev only: pretend it is this hour (0..24); null goes back to the clock.
  setHourOverride(hour: number | null): void {
    this.hourOverride = hour;
    this.lastTod = Number.NEGATIVE_INFINITY;
    this.checkTimeOfDay(performance.now(), hour !== null);
    this.wake();
  }

  private clockGen = -1;
  private lastBlendHour: number | null = null;
  /** Frames drawn (counted up to the first readings of the clock, which snap) */
  private todFrames = 0;

  private checkTimeOfDay(now: number, instant = false): void {
    const gen = sceneClock.generation;
    const every = this.hourOverride === null ? sceneClock.evaluateEveryMs : EVALUATE_EVERY_MS;
    if (now - this.lastTod < every && gen === this.clockGen && !instant) return;
    this.lastTod = now;
    const hour = this.currentHour();
    const blend = blendAt(hour);
    let how: BlendMove = 'follow';
    if (instant) how = 'snap';
    else if (
      gen !== this.clockGen ||
      this.lastBlendHour === null ||
      Math.abs(arc(this.lastBlendHour, hour)) > 0.5
    )
      how = this.reducedMotion ? 'snap' : 'fade';
    this.clockGen = gen;
    this.lastBlendHour = hour;
    this.lighting.setBlend(blend, how);
    this.backdrop.setBlend(blend, how);
    const scene = blend.name === 'night' ? 'night' : 'day';
    this.labelLayer.dataset.scene = scene;
  }

  start(): void {
    if (this.running || document.hidden) return;
    this.running = true;
    this.lastTime = performance.now();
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

  // The house is not showing (the office is): the loop idles at 0 fps.
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    // hidden, the composer's render targets give their memory back (the passes and their programs
    // stay
    this.post.setSuspended(hidden);
    if (!hidden) {
      this.scheduler.wake();
      this.lastTime = performance.now();
      this.resize();
    }
  }

  wake(): void {
    this.scheduler.wake();
  }

  warm(root: Object3D = this.scene): Promise<void> {
    const renderer = this.renderer;
    const previous = renderer.getRenderTarget();
    let compiled: Promise<unknown>;
    try {
      renderer.setRenderTarget(this.post.sceneTarget);
      compiled = renderer.compileAsync(root, this.active.camera, this.scene);
    } catch {
      compiled = Promise.resolve();
    } finally {
      renderer.setRenderTarget(previous);
    }
    return compiled.then(
      () => this.uploadTextures(texturesOf(root)),
      () => this.uploadTextures(texturesOf(root)),
    );
  }

  private async uploadTextures(textures: readonly Texture[]): Promise<void> {
    let sliceStart = performance.now();
    for (const texture of textures) {
      if (this.disposed) return;
      const image = texture.image as unknown;
      if (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement) {
        await image.decode().catch(() => undefined);
        if (this.disposed) return;
      }
      try {
        this.renderer.initTexture(texture);
      } catch {
        // a lost context or a texture disposed meanwhile: the frame that needs it uploads it
      }
      if (performance.now() - sliceStart > UPLOAD_SLICE_MS) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        sliceStart = performance.now();
      }
    }
  }

  get frameMode(): FrameMode {
    return this.scheduler.mode;
  }

  private readonly handleVisibility = (): void => {
    if (document.hidden) this.stop();
    else this.start();
  };

  private readonly handleInput = (event: Event): void => {
    const now = performance.now();
    if (event.type === 'pointermove' || event.type === 'pointerdown' || event.type === 'wheel') {
      this.lastPointerAt = now;
    }
  };

  private readonly tick = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    const focused = document.hasFocus();
    const render = this.scheduler.tick(now, {
      hidden: document.hidden || this.hidden,
      blurred: !focused,
      attended: this.keepAttended || isAttended(now - this.lastPointerAt),
      calm: false,
    });
    if (!render) return;
    const dt = Math.min(MAX_DT, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.fpsFrames++;
    if (now - this.fpsSince >= 500) {
      this.fps = (this.fpsFrames * 1000) / (now - this.fpsSince);
      this.fpsFrames = 0;
      this.fpsSince = now;
    }
    const cpu0 = performance.now();
    // (the first half second snaps
    this.checkTimeOfDay(now, this.todFrames++ < 30);
    this.onFrame?.(dt, now);
    const moved = this.active.update(dt);
    if (moved) this.onCamera?.();
    const faded = this.lighting.update(dt, now, this.renderer);
    if (faded) this.post.setSaturation(this.lighting.saturation);
    this.renderer.info.reset();
    this.updateBackdrop(dt);
    this.post.render(dt);
    this.cpuTimes.push(performance.now() - cpu0);
    if (this.cpuTimes.length > 4000) this.cpuTimes.shift();
    this.callList.push(this.renderer.info.render.calls);
    this.triList.push(this.renderer.info.render.triangles);
    if (this.callList.length > 4000) {
      this.callList.shift();
      this.triList.shift();
    }
    this.govern(now);
  };

  private updateBackdrop(dt: number): void {
    if (!this.backdrop.enabled || this.active !== this.rig) return;
    const v = this.bdView;
    v.width = this.width;
    v.height = this.height;
    v.pxPerUnit = this.height / this.rig.currentViewHeight;
    v.reduced = this.reducedMotion;
    v.composer = this.post.active;
    this.backdrop.update(dt, v);
  }

  // Until then the frame times do not count against the quality (Infinity: until `holdQuality` is
  // called again).
  private holdUntil = 0;

  holdQuality(ms: number): void {
    const now = performance.now();
    this.holdUntil = now + ms;
    this.governor.reset(now);
    this.recover.since = 0;
    this.recover.fast = [];
  }

  private govern(now: number): void {
    const ms = now - this.lastRenderAt;
    this.lastRenderAt = now;
    if (this.scheduler.mode !== 'full' || ms > 250 || now < this.holdUntil) {
      this.governor.reset(now);
      return;
    }
    this.frameTimes.push(ms);
    if (this.frameTimes.length > 4000) this.frameTimes.shift();
    if (this.governor.report(now, ms)) {
      const drawn = this.drawnQuality();
      const next = stepDown(drawn);
      if (next) {
        console.info(`Crew House frames are slow: graphics quality ${drawn} -> ${next}`);
        // stepping down right after a climb: that climb failed, so wait longer before the next
        if (now - this.recover.lastUp < FAILED_CLIMB_MS)
          this.recover.wait = Math.min(this.recover.wait * 2, RECOVER_MAX_MS);
        this.effectiveQuality = next;
        this.recover.since = now;
        this.recover.fast = [];
        this.applyQuality();
      }
      return;
    }
    this.climb(now, ms);
  }

  private climb(now: number, ms: number): void {
    const r = this.recover;
    if (this.effectiveQuality === this.quality) return;
    if (r.since === 0) r.since = now;
    r.fast.push(ms);
    if (r.fast.length > 600) r.fast.shift();
    if (now - r.since < r.wait || r.fast.length < 60) return;
    const fast = fastEnoughToClimb(r.fast);
    r.since = now;
    r.fast = [];
    if (!fast) return;
    const up = stepToward(this.effectiveQuality, this.quality);
    if (!up) return;
    console.info(
      `Crew House frames are fast again: graphics quality ${this.effectiveQuality} -> ${up}`,
    );
    this.effectiveQuality = up;
    r.lastUp = now;
    this.governor.reset(now);
    this.applyQuality();
  }

  resetPerf(): void {
    this.frameTimes = [];
    this.cpuTimes = [];
    this.callList = [];
    this.triList = [];
  }

  // Frame-time statistics since resetPerf(): mean, percentiles, and the median frame's draw calls
  // and triangles.
  perf(): PerfReport {
    const t = [...this.frameTimes].sort((a, b) => a - b);
    const cpu = [...this.cpuTimes].sort((a, b) => a - b);
    const at = (q: number): number => t[Math.min(t.length - 1, Math.floor(t.length * q))] ?? 0;
    const mean = t.length ? t.reduce((s, v) => s + v, 0) / t.length : 0;
    return {
      frames: t.length,
      meanMs: round(mean),
      p50Ms: round(at(0.5)),
      p95Ms: round(at(0.95)),
      p99Ms: round(at(0.99)),
      maxMs: round(t[t.length - 1] ?? 0),
      fps: round(mean > 0 ? 1000 / mean : 0),
      cpuMeanMs: round(cpu.length ? cpu.reduce((s, v) => s + v, 0) / cpu.length : 0),
      cpuP95Ms: round(cpu[Math.min(cpu.length - 1, Math.floor(cpu.length * 0.95))] ?? 0),
      drawCalls: median(this.callList),
      triangles: median(this.triList),
      drawCallsMax: Math.max(0, ...this.callList),
      quality: this.drawnQuality(),
    };
  }

  private sized = { w: 0, h: 0, ratio: 0 };

  resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.width = w;
    this.height = h;
    // only a real change resizes
    const ratio = this.renderer.getPixelRatio();
    const s = this.sized;
    if (s.w !== w || s.h !== h || s.ratio !== ratio) {
      this.sized = { w, h, ratio };
      this.renderer.setSize(w, h);
      this.post.resize(w, h);
    }
    this.rig.setAspect(w / h);
    this.active.setAspect(w / h);
    this.onCamera?.();
  }

  get camera(): Camera {
    return this.active.camera;
  }

  get isOverview(): boolean {
    return this.active === this.rig;
  }

  setCamera(cam: HouseCamera): void {
    if (cam === this.active) return;
    this.active = cam;
    cam.setAspect(this.width / this.height);
    this.post.setCamera(cam.camera);
    this.overviewInput = cam === this.rig;
    this.drag = null;
    this.wake();
  }

  get viewWidth(): number {
    return this.width;
  }

  get viewHeight(): number {
    return this.height;
  }

  project(world: Vector3, out: Projected): void {
    const v = this.scratch.copy(world).project(this.active.camera);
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

  pick(clientX: number, clientY: number, targets: Object3D[]): Object3D | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, this.active.camera);
    const hits = this.raycaster.intersectObjects(targets, false);
    return hits.length > 0 ? (hits[0]?.object ?? null) : null;
  }

  private readonly handleDown = (e: PointerEvent): void => {
    if (!this.overviewInput || (e.button !== 0 && e.button !== 1)) return;
    this.drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
  };

  private readonly handleMove = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    d.x = e.clientX;
    d.y = e.clientY;
    this.rig.panPixels(dx, dy, this.height);
    this.onCamera?.();
    this.wake();
  };

  private readonly handleUp = (e: PointerEvent): void => {
    const d = this.drag;
    this.drag = null;
    if (!d || d.id !== e.pointerId) return;
    this.renderer.domElement.releasePointerCapture?.(e.pointerId);
    if (!d.moved && e.type === 'pointerup' && e.button === 0)
      this.onClick?.(e.clientX, e.clientY, e.shiftKey);
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    if (!this.overviewInput) return;
    e.preventDefault();
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.rig.zoom(zoomFactorFromWheel(e.deltaY), nx, ny);
    this.wake();
  };

  private readonly handleDouble = (e: MouseEvent): void => {
    if (!this.overviewInput) return;
    this.onDoubleClick?.(e.clientX, e.clientY);
  };

  private disposed = false;

  dispose(): void {
    this.disposed = true;
    this.stop();
    document.removeEventListener('visibilitychange', this.handleVisibility);
    for (const type of INPUT_EVENTS) window.removeEventListener(type, this.handleInput, true);
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.handleDown);
    el.removeEventListener('pointermove', this.handleMove);
    el.removeEventListener('pointerup', this.handleUp);
    el.removeEventListener('pointercancel', this.handleUp);
    el.removeEventListener('wheel', this.handleWheel);
    el.removeEventListener('dblclick', this.handleDouble);
    this.resizeObserver.disconnect();
    this.post.dispose();
    this.backdrop.dispose();
    this.lighting.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    el.remove();
  }
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}
