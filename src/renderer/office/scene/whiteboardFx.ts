import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { isActiveRun, type Workflow } from '@shared/workflow';
import { alarmFor, type RunEnding } from '@shared/workflowAlarm';
import { routePreview } from '@shared/workflowEditorModel';
import type { AutomationStatus } from '@shared/workflowArming';
import { describeSchedule, describeTrigger } from '@shared/workflowTriggers';
import { workflowStore } from '../../shared/workflowStore';
import { agentStore } from '../../shared/agentStore';
import { CSS_VARS } from '../../shared/theme/tokens';
import { drawAlarmClock } from './alarmClockDraw';
import type { OfficeScene, Projected } from './OfficeScene';

const FONT = CSS_VARS['--font-ui'] ?? 'sans-serif';
const color = (name: string): string => CSS_VARS[name] ?? '#000000';

const TEX_W = 256;
const TEX_H = 192;
const CARD_W = 0.66;
const CARD_H = CARD_W * (TEX_H / TEX_W);
const SLOTS = [-0.7, 0, 0.7];
const CARD_Y = 0.06;

const KIND_COLOR: Record<string, string> = {
  agent: '--accent-periwinkle',
  check: '--st-working',
  gate: '--st-waiting',
  condition: '--env-sticky',
  fanout: '--accent-apricot',
  loop: '--accent-periwinkle',
  wait: '--c-text-3',
  notify: '--accent-lilac',
  handoff: '--accent-rose',
  stage: '--env-leaf-dark',
};

const CONFETTI = 36;
const CONFETTI_SECONDS = 2.4;
const ACCENTS = [
  '--accent-coral',
  '--accent-apricot',
  '--accent-butter',
  '--accent-mint',
  '--accent-sky',
  '--accent-periwinkle',
  '--accent-lilac',
  '--accent-rose',
];

interface CardView {
  workflowId: string;
  mesh: Mesh;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: CanvasTexture;
  drawn: string;
  slot: number;
  tilt: number;
  /** 0 pinned .. 1 hanging from one pin */
  hang: number;
  ringUntil: number;
  stamp: { kind: RunEnding; until: number } | null;
}

interface Bit {
  mesh: Mesh;
  vx: number;
  vy: number;
  spin: number;
  age: number;
}

const tiltOf = (id: string): number => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
  return (((h % 9) - 4) * 0.35 * Math.PI) / 180;
};

const wrap = (
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  lines: number,
): string[] => {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line === '' ? word : `${line} ${word}`;
    if (ctx.measureText(next).width > width && line !== '') {
      out.push(line);
      line = word;
      if (out.length === lines - 1) break;
    } else line = next;
  }
  if (out.length < lines && line !== '') out.push(line);
  const last = out.length === lines ? out[lines - 1] : undefined;
  if (last !== undefined && words.join(' ').length > out.join(' ').length) {
    let cut = last;
    while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
    out[lines - 1] = `${cut}…`;
  }
  return out;
};

export class WhiteboardFx {
  private face: Mesh | null = null;
  private group: Group | null = null;
  private readonly cards = new Map<string, CardView>();
  private readonly bits: Bit[] = [];
  private readonly bitGeometry = new PlaneGeometry(0.02, 0.034);
  private readonly bitMaterials = ACCENTS.map(
    (a) => new MeshBasicMaterial({ color: color(a), transparent: true, toneMapped: false }),
  );
  private dirty = true;
  private clock = 0;
  private readonly unsubscribe: () => void;
  private readonly scratch = new Vector3();

  constructor(
    private readonly scene: OfficeScene,
    private readonly host: HTMLElement,
  ) {
    workflowStore.start();
    this.unsubscribe = workflowStore.subscribe(() => {
      this.dirty = true;
      this.scene.wake();
    });
  }

  ring(workflowId: string): void {
    const card = this.cards.get(workflowId);
    if (card) card.ringUntil = this.clock + 4.5;
    this.dirty = true;
    this.scene.wake();
  }

  celebrate(workflowId: string, ending: RunEnding): void {
    const card = this.cards.get(workflowId);
    if (!card) return;
    card.stamp = { kind: ending, until: this.clock + 12 };
    if (ending === 'done') this.burst(card);
    this.dirty = true;
    this.scene.wake();
  }

  screenRect(): { x: number; y: number; w: number; h: number } | null {
    const face = this.face;
    if (!face) return null;
    face.updateWorldMatrix(true, false);
    const out: Projected = { x: 0, y: 0, visible: false };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      this.scratch.set(sx * 1.07, sy * 0.52, 0).applyMatrix4(face.matrixWorld);
      this.scene.project(this.scratch, out);
      minX = Math.min(minX, out.x);
      maxX = Math.max(maxX, out.x);
      minY = Math.min(minY, out.y);
      maxY = Math.max(maxY, out.y);
    }
    const box = this.host.getBoundingClientRect();
    const rect = { x: box.left + minX, y: box.top + minY, w: maxX - minX, h: maxY - minY };
    const onScreen =
      rect.w > 8 &&
      rect.h > 8 &&
      rect.x + rect.w > 0 &&
      rect.y + rect.h > 0 &&
      rect.x < window.innerWidth &&
      rect.y < window.innerHeight;
    return onScreen ? rect : null;
  }

  update(dt: number): void {
    this.clock += dt;
    const room = this.scene.room;
    const face = room?.whiteboardFace ?? null;
    if (face !== this.face) this.attach(face);
    if (!this.group) return;

    const workflows = workflowStore.getWorkflows();
    const status = workflowStore.getAutomation();
    const runs = workflowStore.getRuns();
    if (this.dirty) this.sync(workflows);
    this.dirty = false;

    const reduced = this.scene.reducedMotion;
    for (const card of this.cards.values()) {
      const active = runs.some((r) => r.workflowId === card.workflowId && isActiveRun(r));
      const target = active ? 1 : 0;
      card.hang += (target - card.hang) * Math.min(1, dt * (reduced ? 40 : 5));
      if (Math.abs(target - card.hang) < 0.003) card.hang = target;
      const ringing = card.ringUntil > this.clock;
      if (card.stamp && card.stamp.until < this.clock) card.stamp = null;
      const shake =
        ringing && !reduced
          ? Math.sin(this.clock * 55) * 0.07 * Math.min(1, card.ringUntil - this.clock)
          : 0;
      const x = SLOTS[card.slot] ?? 0;
      card.mesh.position.set(x + 0.035 * card.hang, CARD_Y - 0.06 * card.hang, 0.004);
      card.mesh.rotation.z = card.tilt + 0.3 * card.hang + shake;
      this.paint(card, workflows, status, ringing, reduced);
    }
    this.stepBits(dt);
  }

  private attach(face: Mesh | null): void {
    this.detach();
    this.face = face;
    if (!face) return;
    this.group = new Group();
    this.group.name = 'WhiteboardCards';
    face.add(this.group);
    this.dirty = true;
  }

  private detach(): void {
    for (const card of this.cards.values()) this.disposeCard(card);
    this.cards.clear();
    for (const bit of this.bits) bit.mesh.removeFromParent();
    this.bits.length = 0;
    this.group?.removeFromParent();
    this.group = null;
  }

  private disposeCard(card: CardView): void {
    card.mesh.removeFromParent();
    card.texture.dispose();
    (card.mesh.material as MeshBasicMaterial).dispose();
    card.mesh.geometry.dispose();
  }

  /** The cards on the board: armed ones first, then ones with a run going, then the rest by name */
  private sync(workflows: readonly Workflow[]): void {
    const group = this.group;
    if (!group) return;
    const status = workflowStore.getAutomation();
    const runs = workflowStore.getRuns();
    const rank = (w: Workflow): number =>
      alarmFor(w.id, status).state !== 'none'
        ? 0
        : runs.some((r) => r.workflowId === w.id && isActiveRun(r))
          ? 1
          : 2;
    const chosen = [...workflows]
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
      .slice(0, SLOTS.length);
    const keep = new Set(chosen.map((w) => w.id));
    for (const [id, card] of this.cards) {
      if (!keep.has(id)) {
        this.disposeCard(card);
        this.cards.delete(id);
      }
    }
    chosen.forEach((w, slot) => {
      const existing = this.cards.get(w.id);
      if (existing) {
        existing.slot = slot;
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = TEX_W;
      canvas.height = TEX_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      const mesh = new Mesh(
        new PlaneGeometry(CARD_W, CARD_H),
        new MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }),
      );
      mesh.userData.noAO = true;
      mesh.userData.keep = true;
      mesh.name = `WorkflowCard:${w.name}`;
      group.add(mesh);
      this.cards.set(w.id, {
        workflowId: w.id,
        mesh,
        canvas,
        ctx,
        texture,
        drawn: '',
        slot,
        tilt: tiltOf(w.id),
        hang: 0,
        ringUntil: 0,
        stamp: null,
      });
    });
  }

  private paint(
    card: CardView,
    workflows: readonly Workflow[],
    status: AutomationStatus,
    ringing: boolean,
    reduced: boolean,
  ): void {
    const workflow = workflows.find((w) => w.id === card.workflowId);
    if (!workflow) return;
    const alarm = alarmFor(workflow.id, status);
    // The clock hand steps once a second (redrawn at most once a second); ringing redraws every
    // frame
    const second = alarm.state === 'ticking' && !reduced ? Math.floor(this.clock) : 0;
    const frame = ringing ? Math.floor(this.clock * 12) : 0;
    const signature = [
      workflow.name,
      workflow.steps.length,
      workflow.trigger.kind,
      alarm.state,
      Math.round(alarm.budgetLeft * 24),
      second,
      frame,
      card.hang > 0.5 ? 'hung' : 'pinned',
      card.stamp?.kind ?? '',
    ].join('|');
    if (signature === card.drawn) return;
    card.drawn = signature;

    const { ctx } = card;
    const accent = (() => {
      const first = workflow.steps
        .flatMap((s) => (s.kind === 'agent' && s.agent.mode === 'fixed' ? [s.agent.agentId] : []))
        .map((id) => agentStore.getAgent(id)?.config.color)
        .find((c): c is string => typeof c === 'string');
      return first ?? color('--accent-periwinkle');
    })();
    ctx.clearRect(0, 0, TEX_W, TEX_H);
    // paper with a coloured top band and ruled lines
    ctx.fillStyle = color('--env-paper');
    ctx.fillRect(2, 6, TEX_W - 4, TEX_H - 10);
    ctx.fillStyle = accent;
    ctx.fillRect(2, 6, TEX_W - 4, 20);
    ctx.strokeStyle = color('--accent-sky');
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.5;
    for (let y = 56; y < TEX_H - 14; y += 20) {
      ctx.beginPath();
      ctx.moveTo(6, y);
      ctx.lineTo(TEX_W - 6, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color('--c-line-strong');
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 6, TEX_W - 4, TEX_H - 10);

    // the pin (a card that is hanging has lost its other pin)
    ctx.fillStyle = color('--st-error');
    ctx.beginPath();
    ctx.arc(card.hang > 0.5 ? TEX_W - 22 : TEX_W / 2, 10, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = color('--c-ink');
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 26px ${FONT}`;
    const lines = wrap(ctx, workflow.name, alarm.state === 'none' ? TEX_W - 28 : TEX_W - 112, 2);
    lines.forEach((line, i) => ctx.fillText(line, 14, 58 + i * 26));
    ctx.fillStyle = color('--c-text-2');
    ctx.font = `600 17px ${FONT}`;
    const trigger =
      workflow.trigger.kind === 'schedule'
        ? describeSchedule(workflow.trigger.cron)
        : describeTrigger(workflow.trigger);
    const triggerLines = wrap(ctx, trigger, TEX_W - 28, 2);
    triggerLines.forEach((line, i) => ctx.fillText(line, 14, 118 + i * 20));

    // the route as little coloured squares
    routePreview(workflow.steps)
      .slice(0, 10)
      .forEach((stop, i) => {
        ctx.fillStyle = color(KIND_COLOR[stop.kind] ?? '--c-text-3');
        ctx.fillRect(14 + i * 22, TEX_H - 34, 16, 16);
        ctx.strokeStyle = color('--c-ink');
        ctx.lineWidth = 1.5;
        ctx.strokeRect(14 + i * 22, TEX_H - 34, 16, 16);
      });

    if (alarm.state !== 'none') {
      ctx.save();
      ctx.translate(TEX_W - 106, 18);
      ctx.rotate(0.1);
      drawAlarmClock(ctx, 100, {
        alarm,
        t: this.clock,
        ringing,
        still: reduced,
        clear: false,
      });
      ctx.restore();
    }

    if (card.stamp) {
      ctx.save();
      ctx.translate(TEX_W - 76, TEX_H - 46);
      ctx.rotate(-0.16);
      if (card.stamp.kind === 'done') {
        ctx.fillStyle = color('--accent-butter');
        ctx.strokeStyle = color('--st-waiting-deep');
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.roundRect(-58, -24, 116, 48, 10);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color('--st-waiting-deep');
        ctx.font = `700 30px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Done', 0, 2);
      } else {
        // a small rain cloud sticker, no drama
        ctx.fillStyle = color('--st-working-tint');
        ctx.strokeStyle = color('--st-working-deep');
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(-18, 0, 18, Math.PI * 0.55, Math.PI * 1.5);
        ctx.arc(2, -10, 22, Math.PI * 1.1, Math.PI * 1.95);
        ctx.arc(26, 2, 16, Math.PI * 1.5, Math.PI * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = color('--st-working');
        for (const dx of [-14, 2, 18]) {
          ctx.beginPath();
          ctx.moveTo(dx, 22);
          ctx.lineTo(dx - 4, 34);
          ctx.stroke();
        }
      }
      ctx.restore();
      ctx.textAlign = 'start';
    }
    card.texture.needsUpdate = true;
  }

  private burst(card: CardView): void {
    const group = this.group;
    if (!group) return;
    const x0 = SLOTS[card.slot] ?? 0;
    for (let i = 0; i < CONFETTI; i++) {
      const seed = (i + 1) * 12.9898;
      const r = (k: number): number => {
        const v = Math.sin(seed * k + 78.233) * 43758.5453;
        return v - Math.floor(v);
      };
      const mesh = new Mesh(this.bitGeometry, this.bitMaterials[i % this.bitMaterials.length]);
      mesh.userData.noAO = true;
      mesh.position.set(x0 + (r(1) - 0.5) * 0.3, CARD_Y + 0.1, 0.03);
      group.add(mesh);
      this.bits.push({
        mesh,
        vx: (r(2) - 0.5) * 0.9,
        vy: 0.35 + r(3) * 0.7,
        spin: (r(4) - 0.5) * 14,
        age: -r(5) * 0.25,
      });
    }
  }

  private stepBits(dt: number): void {
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const bit = this.bits[i];
      if (!bit) continue;
      bit.age += dt;
      if (bit.age < 0) continue;
      bit.vy -= 1.5 * dt;
      bit.mesh.position.x += bit.vx * dt;
      bit.mesh.position.y += bit.vy * dt;
      bit.mesh.rotation.z += bit.spin * dt;
      const fade = Math.max(0, Math.min(1, (CONFETTI_SECONDS - bit.age) / 0.6));
      bit.mesh.scale.setScalar(0.4 + fade * 0.6);
      if (bit.age > CONFETTI_SECONDS) {
        bit.mesh.removeFromParent();
        this.bits.splice(i, 1);
      }
    }
  }

  get animating(): boolean {
    if (this.bits.length > 0) return true;
    for (const card of this.cards.values()) {
      if (card.ringUntil > this.clock) return true;
      if (card.hang > 0.003 && card.hang < 0.997) return true;
    }
    return false;
  }

  get cardIds(): string[] {
    return [...this.cards.keys()];
  }

  dispose(): void {
    this.unsubscribe();
    this.detach();
    this.bitGeometry.dispose();
    for (const m of this.bitMaterials) m.dispose();
    this.face = null;
  }
}
