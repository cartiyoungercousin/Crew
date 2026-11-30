// Just enough of a DOM for the tests of the bubbles (they build their elements by hand, without
// React)

export class FakeElement {
  className = '';
  disabled = false;
  style: Record<string, unknown> = { setProperty: () => undefined };
  dataset: Record<string, string> = {};
  children: (FakeElement | FakeText | string)[] = [];
  private attributes = new Map<string, string>();
  private listeners = new Map<string, ((event: { stopPropagation: () => void }) => void)[]>();

  constructor(readonly tag: string) {}

  get textContent(): string {
    return this.children
      .map((c) => (typeof c === 'string' ? c : c instanceof FakeText ? c.data : c.textContent))
      .join('');
  }
  set textContent(value: string) {
    this.children = [value];
  }
  get content() {
    return { firstElementChild: new FakeElement('svg') };
  }
  set innerHTML(_value: string) {}

  append(...nodes: (FakeElement | FakeText | string)[]) {
    this.children.push(...nodes);
  }
  appendChild(node: FakeElement) {
    this.children.push(node);
    return node;
  }
  remove() {}
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  addEventListener(type: string, listener: (event: { stopPropagation: () => void }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  click() {
    if (this.disabled) return;
    for (const run of this.listeners.get('click') ?? []) run({ stopPropagation: () => undefined });
  }

  find(name: string): FakeElement | null {
    if (this.className.split(' ').includes(name)) return this;
    for (const child of this.children) {
      if (child instanceof FakeElement) {
        const found = child.find(name);
        if (found) return found;
      }
    }
    return null;
  }
}

export class FakeText {
  constructor(public data: string) {}
}

// The globals the bubbles touch.
export const fakeDomGlobals = () => ({
  document: {
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    documentElement: new FakeElement('html'),
  },
  window: {
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
  },
  getComputedStyle: () => ({ getPropertyValue: () => '120ms' }),
});
