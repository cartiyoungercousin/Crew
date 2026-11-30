import { Group, Sprite, SpriteMaterial, type CanvasTexture } from 'three';
import type { VisualState } from '@shared/agent';
import { buttonPress, pageFlipAmount } from './clips';
import { STATE_SPECS, type PropId } from './stateMap';
import type { DeskHandle } from '../scene/furniture';
import { DoneSparkles } from '../scene/effects';
import { makeMarkTexture } from '../scene/textures';

const PROP_IDS: readonly PropId[] = [
  'thoughtBubble',
  'approvalMark',
  'errorMark',
  'papers',
  'bigButton',
  'confetti',
];
const PROP_Z = 2.52;

export class ActorProps {
  readonly group = new Group();

  private readonly amounts: Record<PropId, number> = {
    thoughtBubble: 0,
    approvalMark: 0,
    errorMark: 0,
    papers: 0,
    bigButton: 0,
    confetti: 0,
  };
  private active: readonly PropId[] = [];

  private readonly approval: Sprite;
  private readonly error: Sprite;
  private readonly markTextures: CanvasTexture[] = [];

  /** The done celebration: gold and accent stars plus a green check badge */
  private readonly sparkles = new DoneSparkles();
  /** Set by the controller from the OS / settings: stars stay still instead of bursting outward */
  reducedMotion = false;

  constructor(private readonly desk: DeskHandle | null) {
    const yellow = makeMarkTexture('#F5A623', '#4A3B32', 'diamond', '!');
    const red = makeMarkTexture('#E5484D', '#FFFFFF', 'octagon', 'x');
    this.markTextures.push(yellow, red);
    this.approval = new Sprite(new SpriteMaterial({ map: yellow, transparent: true }));
    this.error = new Sprite(new SpriteMaterial({ map: red, transparent: true }));
    for (const s of [this.approval, this.error]) {
      s.visible = false;
      this.group.add(s);
    }

    this.group.add(this.sparkles.group);

    if (desk) {
      desk.papers.visible = false;
      desk.button.visible = false;
      desk.papers.position.z = PROP_Z;
      desk.button.position.z = PROP_Z;
    }
  }

  // Switch which props are on for a pose. Entering a state with confetti starts a burst.
  setPose(pose: VisualState): void {
    const next = STATE_SPECS[pose].props;
    if (next.includes('confetti') && !this.active.includes('confetti')) this.sparkles.burst();
    this.active = next;
    this.desk?.monitor.setMode(STATE_SPECS[pose].monitor);
  }

  update(dt: number, t: number, clipTime: number): void {
    const k = Math.min(1, dt * 10);
    for (const id of PROP_IDS) {
      const target = this.active.includes(id) ? 1 : 0;
      this.amounts[id] += (target - this.amounts[id]) * k;
      if (Math.abs(target - this.amounts[id]) < 0.003) this.amounts[id] = target;
    }

    const a = this.amounts;
    this.mark(this.approval, a.approvalMark, t, 0);
    this.mark(this.error, a.errorMark, t, 1.3);

    const desk = this.desk;
    if (desk) {
      desk.papers.visible = a.papers > 0.01;
      desk.papers.scale.setScalar(Math.max(0.001, a.papers));
      desk.pageFlip.rotation.x = -Math.PI * pageFlipAmount(clipTime);
      desk.button.visible = a.bigButton > 0.01;
      desk.button.scale.setScalar(Math.max(0.001, a.bigButton));
      desk.plunger.position.y = 0.035 - 0.022 * buttonPress(clipTime);
      desk.monitor.update(dt, t);
    }
    this.sparkles.update(dt, this.reducedMotion);
  }

  // The agent's accent colour (half of the sparkles).
  setAccent(color: string): void {
    this.sparkles.setAccent(color);
  }

  /** True while the sparkle burst is playing (the office must not go calm) */
  get celebrating(): boolean {
    return this.sparkles.playing;
  }

  /** 0..1: how much the thought bubble is "on" (the DOM bubble shows once this is high enough) */
  get thoughtAmount(): number {
    return this.amounts.thoughtBubble;
  }

  private mark(sprite: Sprite, amount: number, t: number, phase: number): void {
    sprite.visible = amount > 0.01;
    if (!sprite.visible) return;
    const pop = amount * (1 + 0.08 * Math.sin(t * 7 + phase));
    sprite.scale.set(0.42 * pop, 0.42 * pop, 1);
    sprite.position.set(0, 0.12 + Math.abs(Math.sin(t * 5 + phase)) * 0.05, 0);
  }

  dispose(): void {
    for (const t of this.markTextures) t.dispose();
    for (const s of [this.approval, this.error]) s.material.dispose();
    this.sparkles.dispose();
    this.group.removeFromParent();
    if (this.desk) {
      this.desk.papers.visible = false;
      this.desk.button.visible = false;
      this.desk.monitor.setMode('idle');
    }
  }
}
