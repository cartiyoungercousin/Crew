// desk mode: a tiny "+18" over the buddy that earned it, nothing else.

import {
  PopQueue,
  popFrame,
  popFrameStill,
  type GainPlan,
  type PopSpec,
} from '../../shared/beans/gains';
import { signed } from '../../shared/beans/format';

/** Px above the name label where the number starts */
const LIFT = 22;
/** Only this much of the office's drift: it is a hint, not a show */
const RISE_SCALE = 0.6;

export class OverlayGains {
  private readonly pops = new PopQueue();
  private readonly els = new Map<number, HTMLDivElement>();

  constructor(private readonly layer: HTMLElement) {}

  get active(): boolean {
    return this.pops.size > 0;
  }

  // One number per agent: the turn and its first brew of the day are added together.
  arrive(plan: GainPlan, now: number): void {
    const merged = new Map<string, number>();
    for (const pop of plan.pops)
      merged.set(pop.agentId, (merged.get(pop.agentId) ?? 0) + pop.amount);
    const specs: PopSpec[] = [...merged].map(([agentId, amount], i) => ({
      agentId,
      kind: 'work',
      amount,
      delayMs: i * 90,
    }));
    this.pops.push(specs, now);
  }

  /** `headOf` gives the top of a buddy's head in window px, or null when it is not on screen */
  update(
    now: number,
    headOf: (agentId: string) => { x: number; y: number } | null,
    reduced: boolean,
  ): void {
    const visible = this.pops.tick(now);
    const alive = new Set<number>();
    for (const pop of visible) {
      alive.add(pop.key);
      let el = this.els.get(pop.key);
      if (!el) {
        el = document.createElement('div');
        el.className = 'buddy-gain';
        el.setAttribute('aria-hidden', 'true');
        el.textContent = signed(pop.amount);
        el.style.opacity = '0';
        this.layer.append(el);
        this.els.set(pop.key, el);
      }
      const head = headOf(pop.agentId);
      if (!head) {
        el.style.visibility = 'hidden';
        continue;
      }
      const f = reduced ? popFrameStill(pop.progress) : popFrame(pop.progress);
      el.style.visibility = '';
      el.style.opacity = f.opacity.toFixed(3);
      el.style.transform = `translate3d(${head.x.toFixed(1)}px, ${(head.y - LIFT + f.dy * RISE_SCALE).toFixed(1)}px, 0) translate(-50%, -100%) scale(${f.scale.toFixed(3)})`;
    }
    for (const [key, el] of this.els) {
      if (alive.has(key)) continue;
      el.remove();
      this.els.delete(key);
    }
  }

  dispose(): void {
    this.pops.clear();
    for (const el of this.els.values()) el.remove();
    this.els.clear();
  }
}
