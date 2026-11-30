import {
  FIRST_BREW_LABEL,
  PopQueue,
  popFrame,
  popFrameStill,
  type GainPlan,
  type VisiblePop,
} from '../../shared/beans/gains';
import { signed } from '../../shared/beans/format';
import { gainOpacity, gainScale, gainShown } from './gainView';

export interface GainsHost {
  layer: HTMLElement;
  reducedMotion(): boolean;
  eye(): { x: number; y: number; z: number; level: number } | null;
  head(
    agentId: string,
  ): { x: number; y: number; z: number; level: number; visible: boolean } | null;
  // World metres to pixels in the label layer.
  project(x: number, y: number, z: number): { x: number; y: number; visible: boolean };
  // Nothing solid between two points.
  lineOfSight(
    from: { x: number; y: number; z: number },
    to: { x: number; y: number; z: number },
  ): boolean;
}

const LIFT_PX = 54;
const BREW_EXTRA_PX = 24;

export class HouseGains {
  private readonly pops = new PopQueue();
  private readonly els = new Map<number, HTMLDivElement>();

  constructor(private readonly host: GainsHost) {}

  get active(): boolean {
    return this.pops.size > 0;
  }

  arrive(plan: GainPlan, now: number): void {
    this.pops.push(plan.pops, now);
  }

  update(now: number): void {
    const visible = this.pops.tick(now);
    const eye = this.host.eye();
    const reduced = this.host.reducedMotion();
    const alive = new Set<number>();
    for (const pop of visible) {
      alive.add(pop.key);
      let el = this.els.get(pop.key);
      if (!el) {
        el = this.make(pop);
        this.els.set(pop.key, el);
      }
      const head = eye ? this.host.head(pop.agentId) : null;
      if (!eye || !head || !head.visible) {
        el.style.visibility = 'hidden';
        continue;
      }
      const at = this.host.project(head.x, head.y + 0.35, head.z);
      const distance = Math.hypot(head.x - eye.x, head.y - eye.y, head.z - eye.z);
      const shown = gainShown({
        distance,
        sameLevel: head.level === eye.level,
        lineOfSight: this.host.lineOfSight(eye, head),
        onScreen: at.visible,
      });
      if (!shown) {
        el.style.visibility = 'hidden';
        continue;
      }
      const f = reduced ? popFrameStill(pop.progress) : popFrame(pop.progress);
      const lift = LIFT_PX + (pop.kind === 'first-brew' ? BREW_EXTRA_PX : 0);
      const near = gainScale(distance);
      el.style.visibility = '';
      el.style.opacity = (f.opacity * gainOpacity(distance)).toFixed(3);
      el.style.transform = `translate3d(${at.x.toFixed(1)}px, ${(at.y - lift + f.dy).toFixed(1)}px, 0) translate(-50%, -100%) scale(${(f.scale * near).toFixed(3)})`;
    }
    for (const [key, el] of this.els) {
      if (alive.has(key)) continue;
      el.remove();
      this.els.delete(key);
    }
  }

  private make(pop: VisiblePop): HTMLDivElement {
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
    this.host.layer.append(el);
    return el;
  }

  clear(): void {
    this.pops.clear();
    for (const el of this.els.values()) el.remove();
    this.els.clear();
  }

  dispose(): void {
    this.clear();
  }
}
