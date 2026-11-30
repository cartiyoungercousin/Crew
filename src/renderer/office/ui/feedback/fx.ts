export const COUNT_SELECTOR = [
  '.hud-count',
  '.rt-needs',
  '.ny-count',
  '.dash-count',
  '.dash-badge',
  '.dash-tab-badge',
  '.dv-switch-badge',
].join(', ');
// Cards that carry a waiting approval.
export const ARRIVE_SELECTOR = '.approval-card, .ny-chip';
// An element added this soon after a new approval reached the store counts as its arrival.
export const ARRIVE_FRESH_MS = 1500;

/** The first whole number in a text ("+3", "99+", "2 waiting"); null when there is none */
export function countOf(text: string | null | undefined): number | null {
  const m = /\d+/.exec(text ?? '');
  return m ? Number(m[0]) : null;
}

export interface ElementLike {
  matches(selector: string): boolean;
  querySelectorAll(selector: string): ArrayLike<ElementLike> | Iterable<ElementLike>;
  textContent: string | null;
}
export interface NodeLike {
  nodeType: number;
  nodeValue?: string | null;
  parentElement?: ElementLike | null;
}
export interface RecordLike {
  type: string;
  target: NodeLike;
  oldValue?: string | null;
  addedNodes: ArrayLike<NodeLike>;
  removedNodes?: ArrayLike<NodeLike>;
}

const textOf = (nodes: ArrayLike<NodeLike> | undefined): string => {
  let out = '';
  for (let i = 0; i < (nodes?.length ?? 0); i++) {
    const n = nodes![i]!;
    if (n.nodeType === TEXT_NODE) out += n.nodeValue ?? '';
  }
  return out;
};

export interface FxSink {
  pulse(el: ElementLike): void;
  arrive(el: ElementLike): void;
}

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

export interface FxWatcherOptions {
  sink: FxSink;
  reducedMotion: () => boolean;
  lastApprovalAt: () => number;
  now: () => number;
}

/** Turns DOM mutations into the effects above */
export class FxWatcher {
  constructor(private readonly o: FxWatcherOptions) {}

  handle(records: ArrayLike<RecordLike>): void {
    if (this.o.reducedMotion()) return;
    const fresh = this.o.now() - this.o.lastApprovalAt() <= ARRIVE_FRESH_MS;
    const pulsed = new Set<ElementLike>();
    const arrived = new Set<ElementLike>();
    for (let i = 0; i < records.length; i++) {
      const r = records[i]!;
      if (r.type === 'characterData') {
        // a number in a count changed: pulse when it rose
        const el = r.target.parentElement;
        if (!el || pulsed.has(el) || !el.matches(COUNT_SELECTOR)) continue;
        const before = countOf(r.oldValue);
        const after = countOf(r.target.nodeValue);
        if (before !== null && after !== null && after > before) pulsed.add(el);
      } else if (r.type === 'childList') {
        // a count whose text node was swapped rather than edited: compare the text that went with
        // the text that came
        if (r.target.nodeType === ELEMENT_NODE) {
          const host = r.target as unknown as ElementLike;
          if (!pulsed.has(host) && host.matches(COUNT_SELECTOR)) {
            const before = countOf(textOf(r.removedNodes));
            const after = countOf(textOf(r.addedNodes));
            if (before !== null && after !== null && after > before) pulsed.add(host);
          }
        }
        for (let j = 0; j < r.addedNodes.length; j++) {
          const node = r.addedNodes[j]!;
          if (node.nodeType !== ELEMENT_NODE) continue;
          const el = node as unknown as ElementLike;
          // a count that appears on its own (it was zero and hidden)
          if (el.matches(COUNT_SELECTOR) && (countOf(el.textContent) ?? 0) > 0) pulsed.add(el);
          if (!fresh) continue;
          if (el.matches(ARRIVE_SELECTOR)) arrived.add(el);
          for (const inner of Array.from(el.querySelectorAll(ARRIVE_SELECTOR))) arrived.add(inner);
        }
      }
    }
    for (const el of pulsed) this.o.sink.pulse(el);
    for (const el of arrived) this.o.sink.arrive(el);
  }
}

interface Animatable {
  animate?: (keyframes: Keyframe[], options: KeyframeAnimationOptions) => unknown;
}

export function pulseElement(el: ElementLike): void {
  const target = el as unknown as Animatable;
  if (typeof target.animate !== 'function') return;
  target.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.22)', offset: 0.35 },
      { transform: 'scale(1)' },
    ],
    { duration: 360, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' },
  );
}

export function rgba(hex: string, alpha: number): string {
  let h = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) h = 'f5a623';
  const n = Number.parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function arriveElement(el: ElementLike): void {
  const target = el as unknown as Animatable & Element;
  if (typeof target.animate !== 'function' || typeof getComputedStyle !== 'function') return;
  const style = getComputedStyle(target);
  const base = style.boxShadow && style.boxShadow !== 'none' ? `, ${style.boxShadow}` : '';
  const colour = getComputedStyle(document.documentElement).getPropertyValue('--st-waiting');
  target.animate(
    [
      { boxShadow: `0 0 0 0 ${rgba(colour, 0.55)}${base}` },
      { boxShadow: `0 0 0 4px ${rgba(colour, 0.35)}${base}`, offset: 0.3 },
      { boxShadow: `0 0 0 10px ${rgba(colour, 0)}${base}` },
    ],
    { duration: 1100, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
  );
}
