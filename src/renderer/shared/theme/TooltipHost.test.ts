import { afterEach, describe, expect, it, vi } from 'vitest';
import { installTooltips } from './TooltipHost';

type Listener = (e: unknown) => void;

// Just enough of an element and a document for the tooltip host (the tests run without a DOM).
class FakeEl {
  className = '';
  textContent = '';
  isConnected = true;
  offsetWidth = 80;
  offsetHeight = 24;
  readonly dataset: Record<string, string> = {};
  readonly style = { left: '', top: '', setProperty: () => undefined };
  private readonly attrs = new Map<string, string>();
  private readonly listeners = new Map<string, Listener[]>();
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }
  getAttribute(name: string) {
    return this.attrs.get(name) ?? null;
  }
  closest(selector: string) {
    return selector === '[data-tip]' && this.attrs.has('data-tip') ? this : null;
  }
  matches() {
    return false;
  }
  getBoundingClientRect() {
    return { left: 100, top: 100, right: 140, bottom: 120, width: 40, height: 20 };
  }
  append() {}
  appendChild() {}
  remove() {}
  addEventListener(type: string, fn: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((f) => f !== fn),
    );
  }
  fire(type: string, event: unknown = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }
}

function fakeDocument() {
  const root = new FakeEl();
  Object.assign(root, { clientWidth: 1200, clientHeight: 800 });
  const doc = new FakeEl();
  const tip = { el: null as FakeEl | null };
  Object.assign(doc, {
    documentElement: root,
    body: new FakeEl(),
    createElement: () => (tip.el ??= new FakeEl()),
  });
  return { doc, root, tip };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the tooltip host', () => {
  it('hides when the pointer leaves the window (no pointerover follows to do it)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('Element', FakeEl);
    vi.stubGlobal('window', {
      setTimeout,
      clearTimeout,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
    const { doc, root, tip } = fakeDocument();
    const uninstall = installTooltips(doc as unknown as Document);
    const button = new FakeEl();
    button.setAttribute('data-tip', 'Reset the camera');

    doc.fire('pointerover', { target: button });
    vi.advanceTimersByTime(500);
    expect(tip.el?.dataset.open).toBe('true');
    expect(tip.el?.textContent).toBe('Reset the camera');

    root.fire('mouseleave');
    expect(tip.el?.dataset.open).toBe('false');

    // and it comes back when the pointer does
    doc.fire('pointerover', { target: button });
    vi.advanceTimersByTime(500);
    expect(tip.el?.dataset.open).toBe('true');
    uninstall();
  });
});
