import { cssDuration } from '../../shared/theme/theme';
import { placeBubble, type PlaceOptions, type Point, type Size } from './bubblePlacement';
import type { Rect } from './bubbleStack';

export class SceneBubble {
  /** the element in the label layer (position it with `placeAt`, never directly) */
  readonly element: HTMLDivElement;
  protected readonly card: HTMLDivElement;
  /** The pointer entered or left the card (a hovered card stays open while the pointer is on it) */
  onHover: ((hovered: boolean) => void) | null = null;

  private visible = false;
  private collapsed = false;
  private measured: Size = { w: 0, h: 0 };
  private full: Size = { w: 0, h: 0 };
  private dirty = true;
  private fullDirty = true;
  private leaveTimer: number | null = null;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastTail = Number.NaN;
  private lastTipDx = Number.NaN;
  private lastZ = Number.NaN;
  private lastFlipped: boolean | null = null;
  private lastEdge: string | null = null;

  private options: Partial<PlaceOptions>;

  constructor(
    layer: HTMLElement,
    kind: string,
    accent: string,
    options: Partial<PlaceOptions> = {},
  ) {
    this.options = { ...options };
    const el = document.createElement('div');
    el.className = `scene-bubble sb-${kind}`;
    el.style.setProperty('--accent', accent);
    el.style.display = 'none';
    this.element = el;
    this.card = document.createElement('div');
    this.card.className = 'sb-card';
    this.card.addEventListener('pointerenter', () => this.onHover?.(true));
    this.card.addEventListener('pointerleave', () => this.onHover?.(false));
    el.appendChild(this.card);
    layer.appendChild(el);
  }

  get shown(): boolean {
    return this.visible;
  }

  get isCollapsed(): boolean {
    return this.collapsed;
  }

  setAccent(accent: string): void {
    this.element.style.setProperty('--accent', accent);
  }

  // Sit this many pixels to one side of the anchor (see PlaceOptions.side); the tail still points
  // at the anchor
  setSide(side: number): void {
    if (Math.abs((this.options.side ?? 0) - side) < 0.5) return;
    this.options = { ...this.options, side };
  }

  setTop(top: number): void {
    if (this.options.top !== top) this.options = { ...this.options, top };
  }

  fitsAbove(anchor: Point, viewport: Size): boolean {
    if (!this.visible) return false; // (not on screen: nothing to measure)
    const p = placeBubble(anchor, this.fullSize(), viewport, this.options);
    return !p.flipped && p.edge === null;
  }

  protected markDirty(): void {
    this.dirty = true;
    this.fullDirty = true;
  }

  setShown(shown: boolean): void {
    if (shown === this.visible) return;
    this.visible = shown;
    if (this.leaveTimer !== null) {
      window.clearTimeout(this.leaveTimer);
      this.leaveTimer = null;
    }
    const el = this.element;
    if (shown) {
      delete el.dataset.leaving;
      el.style.display = '';
    } else {
      el.dataset.leaving = 'true';
      this.leaveTimer = window.setTimeout(
        () => {
          this.leaveTimer = null;
          el.style.display = 'none';
          delete el.dataset.leaving;
        },
        cssDuration('--dur-fast') + 20,
      );
    }
    this.dirty = true;
    this.lastX = Number.NaN;
  }

  setCollapsed(collapsed: boolean): void {
    if (collapsed === this.collapsed) return;
    this.collapsed = collapsed;
    this.element.dataset.collapsed = String(collapsed);
    this.dirty = true;
    this.lastX = Number.NaN;
  }

  // The full-size card, measured even while the bubble is collapsed (cached until content changes).
  private fullSize(): Size {
    if (this.fullDirty) {
      const wasCollapsed = this.collapsed;
      if (wasCollapsed) this.element.dataset.collapsed = 'false';
      this.full = { w: this.card.offsetWidth, h: this.card.offsetHeight };
      if (wasCollapsed) this.element.dataset.collapsed = 'true';
      this.fullDirty = false;
    }
    return this.full;
  }

  // Where the full-size card would sit for this anchor (null when hidden): used to decide who
  // collapses
  expandedRect(anchor: Point, viewport: Size): Rect | null {
    if (!this.visible) return null;
    const size = this.fullSize();
    const p = placeBubble(anchor, size, viewport, this.options);
    return { x: p.x, y: p.y, w: size.w, h: size.h };
  }

  placeAt(anchor: Point, viewport: Size): void {
    if (!this.visible) return;
    if (this.dirty) {
      // Measured only when the content changed
      this.measured = { w: this.card.offsetWidth, h: this.card.offsetHeight };
      this.dirty = false;
    }
    const p = placeBubble(anchor, this.measured, viewport, this.options);
    const el = this.element;
    // Lower on screen = nearer the camera = on top, so overlapping bubbles stack like the room
    // does.
    const z = Math.round(anchor.y) + (this.collapsed ? 0 : 10000);
    if (z !== this.lastZ) {
      this.lastZ = z;
      el.style.zIndex = String(z);
    }
    // (written as "not close" so the very first call, when last* is NaN, still applies)
    if (!(Math.abs(p.x - this.lastX) < 0.4 && Math.abs(p.y - this.lastY) < 0.4)) {
      this.lastX = p.x;
      this.lastY = p.y;
      el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    }
    if (!(Math.abs(p.tailX - this.lastTail) < 0.4)) {
      this.lastTail = p.tailX;
      el.style.setProperty('--tail-x', `${p.tailX.toFixed(1)}px`);
    }
    if (!(Math.abs(p.tipDx - this.lastTipDx) < 0.4)) {
      this.lastTipDx = p.tipDx;
      el.style.setProperty('--tip-dx', `${p.tipDx.toFixed(1)}px`);
    }
    if (p.flipped !== this.lastFlipped) {
      this.lastFlipped = p.flipped;
      el.dataset.flipped = p.flipped ? 'true' : 'false';
    }
    if (p.edge !== this.lastEdge) {
      this.lastEdge = p.edge;
      if (p.edge) el.dataset.edge = p.edge;
      else delete el.dataset.edge;
    }
  }

  dispose(): void {
    if (this.leaveTimer !== null) window.clearTimeout(this.leaveTimer);
    this.element.remove();
  }
}
