import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  type BufferGeometry,
  type Material,
} from 'three';
import type { AgentState } from '@shared/agent';
import { DESK_TOP_Y } from './deskLayout';
import {
  RedrawGate,
  TAIL_ROWS,
  easeToward,
  gaugeTarget,
  lampsFor,
  layoutTail,
  mixHex,
  showsTail,
  tailCacheKey,
  tailChanged,
  trafficLightState,
  type LightState,
  type TailRow,
} from './deskProps';
import type { MonitorScreen } from './furniture';
import type { TailTone } from './stateCues';
import { addOutline, PROP_OUTLINE } from './style/outline';
import { toonMaterial } from './style/toon';
import { SCREEN, STATE, SURFACE } from '../../shared/theme/sceneTokens';

const MONO = '"JetBrains Mono", Consolas, monospace';

export type DeskInfoInput = Pick<
  AgentState,
  'outputTail' | 'lastTest' | 'context' | 'label' | 'activeTool'
>;

const GAUGE_AT = { x: 0.3, z: 2.64 } as const;
const LIGHT_AT = { x: 0.3, z: 2.86 } as const;

const GAUGE_H = 0.3;
const LIGHT_H = 0.3;
const POLE_H = 0.06;
const HOUSING_W = 0.11;
const LIT_LEVEL = 1.5;

const geometries = new Map<string, BufferGeometry>();
const basicMaterials = new Map<string, MeshBasicMaterial>();

function geometry<T extends BufferGeometry>(key: string, make: () => T): T {
  let g = geometries.get(key) as T | undefined;
  if (!g) {
    g = make();
    g.userData.crewKeep = true;
    geometries.set(key, g);
  }
  return g;
}

function basic(color: string, level: number): MeshBasicMaterial {
  const key = `${color}|${level}`;
  let m = basicMaterials.get(key);
  if (!m) {
    m = new MeshBasicMaterial({ color });
    m.color.multiplyScalar(level);
    m.toneMapped = false;
    basicMaterials.set(key, m);
  }
  return m;
}

export function disposeDeskInfoShared(): void {
  for (const g of geometries.values()) g.dispose();
  geometries.clear();
  for (const m of basicMaterials.values()) m.dispose();
  basicMaterials.clear();
}

const LAMP_COLORS = {
  red: STATE.error.color,
  yellow: STATE.waiting.color,
  green: STATE.done.color,
};
const LEVEL_COLORS = {
  ok: STATE.working.color,
  warn: STATE.waiting.color,
  high: STATE.error.color,
  none: STATE.idle.color,
} as const;
const dimLamp = (color: string): string => mixHex(color, SURFACE.outline, 0.75);

export const TAIL_CANVAS = { w: 320, h: 180 } as const;
const ROW_H = 21;
const PAD_X = 10;
const PAD_Y = 8;
const ERROR_BG = mixHex(SCREEN.terminal.bg, STATE.error.color, 0.42);
const TONES: Record<TailTone, { bg: string; fg: string }> = {
  terminal: { bg: SCREEN.terminal.bg, fg: SCREEN.terminal.fg },
  code: { bg: SCREEN.code.bg, fg: SCREEN.code.fg },
  error: { bg: ERROR_BG, fg: STATE.error.tint },
};

function drawTail(ctx: CanvasRenderingContext2D, rows: readonly TailRow[], tone: TailTone): void {
  const { w, h } = TAIL_CANVAS;
  const colors = TONES[rows[0]?.kind === 'error' ? 'error' : tone];
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.font = `13px ${MONO}`;
  ctx.textBaseline = 'middle';
  // The last rows sit at the bottom, like a terminal: fewer lines than TAIL_ROWS start lower
  const total = TAIL_ROWS + 1;
  const first = total - rows.length;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const y = PAD_Y + (first + i) * ROW_H + ROW_H / 2;
    if (row.kind === 'prompt') {
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = colors.fg;
      ctx.fillText(`${row.text} _`, PAD_X, y);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = colors.fg;
      ctx.fillText(row.text, PAD_X, y, w - PAD_X * 2);
    }
  }
}

export class DeskInfo {
  readonly group = new Group();
  readonly pickTargets: Mesh[] = [];
  /** Called once per accepted monitor redraw (the controller wakes a calm office with it) */
  onRedraw: (() => void) | null = null;

  private readonly lamps: Record<'red' | 'yellow' | 'green', Mesh>;
  private readonly fill: Mesh;
  private light: LightState | null = null;
  private fillNow = 0;
  private fillTarget = 0;
  private level: keyof typeof LEVEL_COLORS | null = null;

  private tail: DeskInfoInput['outputTail'] = null;
  private tone: TailTone = 'terminal';
  private needsDraw = false;
  private drawnKey: string | null = null;
  private showing = false;
  private readonly gate = new RedrawGate();
  private disposed = false;

  constructor(private readonly monitor: MonitorScreen) {
    const dark = toonMaterial(SURFACE.outline);

    const light = new Group();
    light.position.set(LIGHT_AT.x, DESK_TOP_Y, LIGHT_AT.z);
    const body = new Group();
    const foot = this.part(
      geometry('di-foot', () => new CylinderGeometry(0.06, 0.068, 0.012, 10)),
      dark,
      0,
      0.006,
      0,
    );
    const pole = this.part(
      geometry('di-pole', () => new BoxGeometry(0.02, POLE_H, 0.02)),
      dark,
      0,
      0.012 + POLE_H / 2,
      0,
    );
    const housingY = 0.012 + POLE_H + LIGHT_H / 2;
    const housing = this.part(
      geometry('di-housing', () => new BoxGeometry(HOUSING_W, LIGHT_H, HOUSING_W)),
      dark,
      0,
      housingY,
      0,
    );
    body.add(foot, pole, housing);
    light.add(body);
    addOutline(body, PROP_OUTLINE);
    const lampGeometry = geometry('di-lamp', () => {
      const g = new CylinderGeometry(0.034, 0.034, 0.014, 12);
      g.rotateZ(Math.PI / 2); // axis along x: the flat face looks along -x, at the camera
      return g;
    });
    const lamp = (color: string, y: number): Mesh => {
      const m = this.part(lampGeometry, basic(dimLamp(color), 1), -HOUSING_W / 2, housingY + y, 0);
      m.castShadow = false;
      m.receiveShadow = false;
      m.userData.noAO = true;
      light.add(m);
      return m;
    };
    this.lamps = {
      red: lamp(LAMP_COLORS.red, LIGHT_H * 0.3),
      yellow: lamp(LAMP_COLORS.yellow, 0),
      green: lamp(LAMP_COLORS.green, -LIGHT_H * 0.3),
    };
    this.pickTargets.push(housing, pole, this.lamps.red, this.lamps.yellow, this.lamps.green);
    for (const target of this.pickTargets) target.userData.deskProp = 'trafficLight';
    this.group.add(light);

    // Context gauge: a slim dark track with an emissive fill growing from the bottom.
    const gauge = new Group();
    gauge.position.set(GAUGE_AT.x, DESK_TOP_Y, GAUGE_AT.z);
    const gaugeBody = new Group();
    gaugeBody.add(
      this.part(
        geometry('di-gauge-foot', () => new BoxGeometry(0.09, 0.012, 0.1)),
        dark,
        0,
        0.006,
        0,
      ),
      this.part(
        geometry('di-gauge-track', () => new BoxGeometry(0.045, GAUGE_H, 0.07)),
        dark,
        0,
        0.012 + GAUGE_H / 2,
        0,
      ),
    );
    gauge.add(gaugeBody);
    addOutline(gaugeBody, PROP_OUTLINE);
    this.fill = new Mesh(
      geometry('di-fill', () => new BoxGeometry(1, 1, 1)),
      basic(LEVEL_COLORS.none, 1),
    );
    this.fill.castShadow = false;
    this.fill.userData.noAO = true;
    this.fill.visible = false;
    gauge.add(this.fill);
    this.group.add(gauge);
    this.applyFill();
    this.setLight('none');
  }

  private part(g: BufferGeometry, m: Material, x: number, y: number, z: number): Mesh {
    const mesh = new Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  setAgentId(id: string): void {
    for (const target of this.pickTargets) target.userData.agentId = id;
  }

  /** Feed one agent update (called from the controller; cheap: only compares and stores) */
  setAgent(agent: DeskInfoInput): void {
    if (this.disposed) return;
    this.setLight(trafficLightState(agent));
    const target = gaugeTarget(agent.context);
    this.fillTarget = target.fill;
    if (target.level !== this.level) {
      this.level = target.level;
      this.fill.material = basic(LEVEL_COLORS[target.level], LIT_LEVEL);
    }
    if (tailChanged(this.tail, agent.outputTail)) {
      this.tail = agent.outputTail;
      this.needsDraw = this.tail !== null;
      if (!this.tail) this.clearTail();
    }
  }

  /** The colours of the output text now (the state's own */
  setTone(tone: TailTone): void {
    if (tone === this.tone || this.disposed) return;
    this.tone = tone;
    // the text is drawn again in the new colours the next time the monitor shows it
    if (this.tail) this.needsDraw = true;
  }

  get animating(): boolean {
    return this.fillNow !== this.fillTarget || (this.needsDraw && this.showing);
  }

  update(dt: number): void {
    if (this.fillNow !== this.fillTarget) {
      this.fillNow = easeToward(this.fillNow, this.fillTarget, dt);
      this.applyFill();
    }
    this.updateTail();
  }

  private updateTail(): void {
    const tail = this.tail;
    if (!tail) return;
    const now = Date.now();
    const show = showsTail({
      hasTail: true,
      tailTs: tail.ts,
      now,
      monitorIdle: this.monitor.isIdle,
    });
    if (!show) {
      // Idle and the tail is old: the screensaver is back, nothing to draw
      if (this.showing) {
        this.showing = false;
        this.monitor.setTailDisplay(false);
      }
      return;
    }
    if (this.needsDraw && this.gate.ready(now)) {
      const rows = layoutTail(tail.tail, tail.isError);
      const key = `${this.tone}|${tailCacheKey(rows)}`;
      this.needsDraw = false;
      if (key !== this.drawnKey) {
        const surface = this.monitor.ensureTailSurface(TAIL_CANVAS.w, TAIL_CANVAS.h);
        drawTail(surface.ctx, rows, this.tone);
        surface.texture.needsUpdate = true;
        this.drawnKey = key;
        this.gate.accept(now);
        this.onRedraw?.();
      }
    }
    // Show it once something has been drawn (never a blank canvas), hide it again when it expires
    if (!this.showing && this.drawnKey !== null) {
      this.showing = true;
      this.monitor.setTailDisplay(true);
    }
  }

  private clearTail(): void {
    this.needsDraw = false;
    this.drawnKey = null;
    if (this.showing) {
      this.showing = false;
      this.monitor.setTailDisplay(false);
    }
  }

  private setLight(state: LightState): void {
    if (state === this.light) return;
    this.light = state;
    const on = lampsFor(state);
    for (const name of ['red', 'yellow', 'green'] as const) {
      const color = LAMP_COLORS[name];
      this.lamps[name].material = on[name] ? basic(color, LIT_LEVEL) : basic(dimLamp(color), 1);
    }
  }

  private applyFill(): void {
    const f = this.fillNow;
    this.fill.visible = f > 0.005;
    this.fill.scale.set(0.052, Math.max(0.001, f * (GAUGE_H - 0.03)), 0.056);
    this.fill.position.set(0, 0.012 + 0.015 + (f * (GAUGE_H - 0.03)) / 2, 0);
  }

  /** Free what this desk owns; the shared geometries and materials stay for the other desks */
  dispose(): void {
    this.disposed = true;
    this.onRedraw = null;
    // Only the outline hulls own a geometry here; the hull material is the shared one
    this.group.traverse((o) => {
      if (o.userData.isOutline) (o as Mesh).geometry.dispose();
    });
    this.group.removeFromParent();
  }
}
