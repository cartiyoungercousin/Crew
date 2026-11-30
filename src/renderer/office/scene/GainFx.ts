// The floating gains in the office

import {
  FIRST_BREW_LABEL,
  POP_RISE_PX,
  PopQueue,
  arcAt,
  arcShape,
  popFrame,
  popFrameStill,
  spriteFrame,
  type GainPlan,
  type Point,
  type SpriteSpec,
  type VisiblePop,
} from '../../shared/beans/gains';
import { signed } from '../../shared/beans/format';

export interface GainFxHost {
  layer: HTMLElement;
  agentPoint(agentId: string): Point | null;
  jarPoint(): Point | null;
  // A bean reached the jar.
  onLand(): void;
  reducedMotion(): boolean;
}

interface Flying {
  spec: SpriteSpec;
  startAt: number;
  el: HTMLDivElement | null;
}

const POP_BASE_LIFT = 30;
const BREW_EXTRA_LIFT = 26;
const MIN_Y = 104;
// Room a stack of numbers needs above the label: both lanes, the drift and the text itself.
const STACK_PX = POP_BASE_LIFT + BREW_EXTRA_LIFT + POP_RISE_PX + 30;
const MAX_SHIFT_PX = 40;
const SIDE_STEP_PX = 84;
// Beans with no agent (a workflow, an achievement) drop into the jar from this far above.
const DROP_FROM_PX = 150;

export class GainFx {
  private readonly pops = new PopQueue();
  private readonly popEls = new Map<number, HTMLDivElement>();
  private flying: Flying[] = [];

  constructor(private readonly host: GainFxHost) {}

  get active(): boolean {
    return this.pops.size > 0 || this.flying.length > 0;
  }

  get popCount(): number {
    return this.popEls.size;
  }

  get beanCount(): number {
    return this.flying.filter((f) => f.el !== null).length;
  }

  arrive(plan: GainPlan, now: number): void {
    this.pops.push(plan.pops, now);
    if (this.host.reducedMotion()) {
      // No arcs: the jar just notes that beans arrived
      if (plan.sprites.length > 0) this.host.onLand();
      return;
    }
    for (const spec of plan.sprites) {
      this.flying.push({ spec, startAt: now + spec.delayMs, el: null });
    }
  }

  /** draw this frame */
  update(now: number): void {
    this.updatePops(now);
    this.updateBeans(now);
  }

  private updatePops(now: number): void {
    const reduced = this.host.reducedMotion();
    const visible = this.pops.tick(now);
    const alive = new Set<number>();
    for (const pop of visible) {
      alive.add(pop.key);
      const at = this.host.agentPoint(pop.agentId);
      let el = this.popEls.get(pop.key);
      if (!el) {
        el = this.makePop(pop);
        this.popEls.set(pop.key, el);
      }
      if (!at) {
        el.style.visibility = 'hidden';
        continue;
      }
      const f = reduced ? popFrameStill(pop.progress) : popFrame(pop.progress);
      const lift = POP_BASE_LIFT + (pop.kind === 'first-brew' ? BREW_EXTRA_LIFT : 0);
      // An agent near the top of the view: the whole stack of numbers moves down together (the
      // toolbar is there)
      const needed = Math.max(0, MIN_Y - (at.y - STACK_PX));
      const shift = Math.min(needed, MAX_SHIFT_PX);
      const side = needed > 0 ? SIDE_STEP_PX : 0;
      el.style.visibility = '';
      el.style.opacity = f.opacity.toFixed(3);
      el.style.transform = `translate3d(${(at.x + side).toFixed(1)}px, ${(at.y - lift + f.dy + shift).toFixed(1)}px, 0) translate(-50%, -100%) scale(${f.scale.toFixed(3)})`;
    }
    for (const [key, el] of this.popEls) {
      if (alive.has(key)) continue;
      el.remove();
      this.popEls.delete(key);
    }
  }

  private makePop(pop: VisiblePop): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'gain-pop';
    el.dataset['kind'] = pop.kind;
    el.setAttribute('aria-hidden', 'true');
    const amount = document.createElement('span');
    amount.className = 'gain-amount';
    amount.textContent = signed(pop.amount);
    el.append(amount);
    if (pop.kind === 'first-brew') {
      const caption = document.createElement('span');
      caption.className = 'gain-caption';
      caption.textContent = FIRST_BREW_LABEL;
      el.append(caption);
    }
    el.style.opacity = '0';
    this.host.layer.append(el);
    return el;
  }

  private updateBeans(now: number): void {
    if (this.flying.length === 0) return;
    const jar = this.host.jarPoint();
    const keep: Flying[] = [];
    for (const f of this.flying) {
      if (now < f.startAt) {
        keep.push(f);
        continue;
      }
      const progress = (now - f.startAt) / f.spec.flightMs;
      if (progress >= 1 || !jar) {
        f.el?.remove();
        if (jar || progress >= 1) this.host.onLand();
        continue;
      }
      const from = this.start(f.spec, jar);
      const { lift, bow } = arcShape(Math.hypot(jar.x - from.x, jar.y - from.y), f.spec.seed);
      const frame = spriteFrame(progress);
      const p = arcAt(from, jar, frame.t, lift, bow);
      if (!f.el) {
        f.el = document.createElement('div');
        f.el.className = 'gain-bean';
        f.el.setAttribute('aria-hidden', 'true');
        this.host.layer.append(f.el);
      }
      f.el.style.opacity = frame.opacity.toFixed(3);
      f.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${(frame.t * 300 + f.spec.seed * 90).toFixed(0)}deg) scale(${frame.scale.toFixed(3)})`;
      keep.push(f);
    }
    this.flying = keep;
  }

  private start(spec: SpriteSpec, jar: Point): Point {
    const agent = spec.origin ? this.host.agentPoint(spec.origin) : null;
    if (agent) return { x: agent.x + (spec.seed - 0.5) * 24, y: agent.y - 8 };
    return { x: jar.x + (spec.seed - 0.5) * 90, y: jar.y - DROP_FROM_PX };
  }

  /** Forget everything on screen (the window was hidden or the house took over) */
  clear(): void {
    this.pops.clear();
    for (const el of this.popEls.values()) el.remove();
    this.popEls.clear();
    for (const f of this.flying) f.el?.remove();
    this.flying = [];
  }

  dispose(): void {
    this.clear();
  }
}
