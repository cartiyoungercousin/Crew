import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emitFeedback, onFeedback } from './feedbackBus';
import {
  ARRIVE_FRESH_MS,
  FxWatcher,
  countOf,
  rgba,
  type ElementLike,
  type NodeLike,
  type RecordLike,
} from './fx';
import { msSinceGesture, noteGesture, resetGesture } from './gesture';
import { NUDGE_AFTER_GESTURE_MS, NUDGE_GAP_MS, resetNudge, takeNudge } from './useErrorNudge';

class El implements ElementLike {
  readonly nodeType = 1;
  readonly children: El[] = [];
  constructor(
    readonly cls: string,
    public textContent: string | null = null,
  ) {}
  matches(selector: string): boolean {
    return selector.split(',').some((s) => s.trim() === `.${this.cls}`);
  }
  querySelectorAll(selector: string): El[] {
    const out: El[] = [];
    const walk = (e: El) => {
      for (const c of e.children) {
        if (c.matches(selector)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  add(child: El): this {
    this.children.push(child);
    return this;
  }
}

const text = (value: string, parent: El | null): NodeLike => ({
  nodeType: 3,
  nodeValue: value,
  parentElement: parent,
});
const edited = (node: NodeLike, oldValue: string): RecordLike => ({
  type: 'characterData',
  target: node,
  oldValue,
  addedNodes: [],
});
const added = (target: El, ...nodes: (El | NodeLike)[]): RecordLike => ({
  type: 'childList',
  target: target as unknown as NodeLike,
  addedNodes: nodes as unknown as NodeLike[],
  removedNodes: [],
});

function setup(options: { reduced?: boolean; approvalAgoMs?: number } = {}) {
  const pulsed: ElementLike[] = [];
  const arrived: ElementLike[] = [];
  const now = 10_000;
  const watcher = new FxWatcher({
    sink: { pulse: (e) => pulsed.push(e), arrive: (e) => arrived.push(e) },
    reducedMotion: () => options.reduced ?? false,
    lastApprovalAt: () =>
      options.approvalAgoMs === undefined ? Number.NEGATIVE_INFINITY : now - options.approvalAgoMs,
    now: () => now,
  });
  return { watcher, pulsed, arrived };
}

describe('count pulses', () => {
  it('reads the number in a count', () => {
    expect(countOf('3')).toBe(3);
    expect(countOf('+2')).toBe(2);
    expect(countOf('99+')).toBe(99);
    expect(countOf('4 waiting')).toBe(4);
    expect(countOf('none')).toBeNull();
    expect(countOf(null)).toBeNull();
  });

  it('pulses a waiting count when it goes up, not when it goes down or stays', () => {
    const { watcher, pulsed } = setup();
    const badge = new El('hud-count', '3');
    watcher.handle([edited(text('3', badge), '2')]);
    expect(pulsed).toEqual([badge]);
    watcher.handle([edited(text('1', badge), '2')]);
    watcher.handle([edited(text('1', badge), '1')]);
    expect(pulsed).toHaveLength(1);
  });

  it('pulses a count once per batch, and only the counts worth a pulse', () => {
    const { watcher, pulsed } = setup();
    const badge = new El('ny-count', '+3');
    const timer = new El('ny-timer', '0:12');
    watcher.handle([
      edited(text('3', badge), '2'),
      edited(text('3', badge), '1'),
      edited(text('0:12', timer), '0:11'),
    ]);
    expect(pulsed).toEqual([badge]);
  });

  it('pulses a count that appears by itself (it was zero), not the counts of a whole panel that opens', () => {
    const { watcher, pulsed } = setup();
    const host = new El('hud-menu');
    const badge = new El('hud-count', '1');
    watcher.handle([added(host, badge)]);
    expect(pulsed).toEqual([badge]);
    const panel = new El('dash').add(new El('dash-count', '4'));
    watcher.handle([added(new El('stage'), panel)]);
    expect(pulsed).toHaveLength(1);
  });

  it('compares a swapped text node with the one it replaced', () => {
    const { watcher, pulsed } = setup();
    const badge = new El('dash-badge', '5');
    watcher.handle([
      {
        type: 'childList',
        target: badge as unknown as NodeLike,
        addedNodes: [text('5', badge)],
        removedNodes: [text('4', badge)],
      },
    ]);
    expect(pulsed).toEqual([badge]);
  });
});

describe('arrival glows', () => {
  it('glows an approval card or a Needs-you chip that comes with a new approval', () => {
    const { watcher, arrived } = setup({ approvalAgoMs: 200 });
    const card = new El('approval-card');
    const strip = new El('ny-strip').add(new El('ny-chip'));
    watcher.handle([added(new El('msgs'), card), added(new El('hud'), strip)]);
    expect(arrived).toEqual([card, strip.children[0]]);
  });

  it('does not glow a card that was already waiting when its panel opened', () => {
    const { watcher, arrived } = setup({ approvalAgoMs: ARRIVE_FRESH_MS + 1 });
    watcher.handle([added(new El('chat'), new El('chat-body').add(new El('approval-card')))]);
    const never = setup();
    never.watcher.handle([added(new El('chat'), new El('approval-card'))]);
    expect(arrived).toEqual([]);
    expect(never.arrived).toEqual([]);
  });
});

describe('reduced motion', () => {
  it('moves nothing at all', () => {
    const { watcher, pulsed, arrived } = setup({ reduced: true, approvalAgoMs: 0 });
    const badge = new El('hud-count', '3');
    watcher.handle([edited(text('3', badge), '1'), added(new El('x'), new El('approval-card'))]);
    expect(pulsed).toEqual([]);
    expect(arrived).toEqual([]);
  });
});

describe('the arrival colour', () => {
  it('turns a hex token into a see-through colour, with a safe fallback', () => {
    expect(rgba('#f5a623', 0.5)).toBe('rgba(245, 166, 35, 0.5)');
    expect(rgba(' #fff ', 1)).toBe('rgba(255, 255, 255, 1)');
    expect(rgba('', 0)).toBe('rgba(245, 166, 35, 0)');
  });
});

describe('the error nudge', () => {
  beforeEach(() => {
    resetNudge();
    resetGesture();
  });

  it('answers an error that shows up right after a click or key, never one that was already there', () => {
    expect(takeNudge(1000, NUDGE_AFTER_GESTURE_MS + 1)).toBe(false);
    expect(takeNudge(1000, 300)).toBe(true);
  });

  it('plays once for a burst of error lines', () => {
    expect(takeNudge(1000, 100)).toBe(true);
    expect(takeNudge(1000 + NUDGE_GAP_MS - 1, 100)).toBe(false);
    expect(takeNudge(1000 + NUDGE_GAP_MS, 100)).toBe(true);
  });

  it('knows when the owner last pressed or typed', () => {
    expect(msSinceGesture(5000)).toBe(Number.POSITIVE_INFINITY);
    noteGesture(4000);
    expect(msSinceGesture(5000)).toBe(1000);
  });
});

describe('the feedback bus', () => {
  it('hands each moment to every listener until they leave, and survives a listener that throws', () => {
    const seen: string[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const offBad = onFeedback(() => {
      throw new Error('boom');
    });
    const off = onFeedback((k) => seen.push(k));
    emitFeedback('purchase');
    emitFeedback('roomSwitch');
    off();
    offBad();
    emitFeedback('levelUp');
    expect(seen).toEqual(['purchase', 'roomSwitch']);
    warn.mockRestore();
  });
});
