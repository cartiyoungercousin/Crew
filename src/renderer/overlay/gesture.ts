export const CLICK_MAX_MS = 300;
/** ...moving less than this many px.. */
export const CLICK_MAX_MOVE_PX = 6;
export const LEAVE_CLOSE_MS = 3000;

export interface PointerSample {
  x: number;
  y: number;
  // Milliseconds on any monotonic clock.
  t: number;
}

/** Pressed and released quickly, close to where it went down */
export function isDeliberateClick(down: PointerSample, up: PointerSample): boolean {
  return (
    up.t - down.t <= CLICK_MAX_MS &&
    up.t >= down.t &&
    Math.hypot(up.x - down.x, up.y - down.y) < CLICK_MAX_MOVE_PX
  );
}

export class ClickGesture {
  private pressed: { id: string; at: PointerSample } | null = null;
  private heldBeforeEntering = false;

  /** Every pointer move over the window. `buttons` is PointerEvent.buttons. */
  move(buttons: number, x: number, y: number): void {
    if (buttons === 0) {
      this.heldBeforeEntering = false;
      return;
    }
    if (this.pressed) {
      const d = Math.hypot(x - this.pressed.at.x, y - this.pressed.at.y);
      if (d >= CLICK_MAX_MOVE_PX) this.pressed = null; // it became a drag
    } else {
      this.heldBeforeEntering = true;
    }
  }

  press(id: string | null, buttons: number, at: PointerSample): void {
    this.pressed = null;
    if (id === null || buttons !== 1 || this.heldBeforeEntering) return;
    this.pressed = { id, at };
  }

  release(id: string | null, at: PointerSample): string | null {
    const pressed = this.pressed;
    this.pressed = null;
    this.heldBeforeEntering = false;
    if (!pressed || id !== pressed.id) return null;
    return isDeliberateClick(pressed.at, at) ? pressed.id : null;
  }

  cancel(): void {
    this.pressed = null;
  }
}

const WRITING = '.chat-bubble textarea, .chat-bubble input, .chat-bubble .mic-button';

export function engagesBubble(target: Pick<Element, 'closest'> | null): boolean {
  return target?.closest(WRITING) != null;
}

export class BubbleDismiss {
  private lastInside = 0;
  private engaged = false;

  constructor(private readonly leaveMs = LEAVE_CLOSE_MS) {}

  open(now: number): void {
    this.lastInside = now;
    this.engaged = false;
  }

  /** The pointer is (or is not) over the bubble at `now` */
  pointer(now: number, inside: boolean): void {
    if (inside) this.lastInside = now;
  }

  // The user typed, or clicked into the input: from now on the bubble stays until they close it.
  engage(): void {
    this.engaged = true;
  }

  get isEngaged(): boolean {
    return this.engaged;
  }

  shouldClose(now: number): boolean {
    return !this.engaged && now - this.lastInside >= this.leaveMs;
  }
}

export const DRAG_START_PX = 6;

export type PointerOutcome = { kind: 'none' } | { kind: 'click'; id: string } | { kind: 'drop' };

export class PointerGesture {
  private pressed: { id: string; at: PointerSample } | null = null;
  private dragging: string | null = null;
  private heldBeforeEntering = false;

  get dragId(): string | null {
    return this.dragging;
  }

  press(id: string | null, buttons: number, at: PointerSample): void {
    this.pressed = null;
    this.dragging = null;
    if (id === null || buttons !== 1 || this.heldBeforeEntering) return;
    this.pressed = { id, at };
  }

  move(buttons: number, x: number, y: number): { startDrag: string } | { drag: true } | null {
    if (buttons === 0) {
      this.heldBeforeEntering = false;
      return null;
    }
    if (this.dragging) return { drag: true };
    if (this.pressed) {
      if (Math.hypot(x - this.pressed.at.x, y - this.pressed.at.y) >= DRAG_START_PX) {
        this.dragging = this.pressed.id;
        this.pressed = null;
        return { startDrag: this.dragging };
      }
      return null;
    }
    this.heldBeforeEntering = true; // a drag that began in another app is theirs
    return null;
  }

  /** the button came up over `id` (or nothing) */
  release(id: string | null, at: PointerSample): PointerOutcome {
    const pressed = this.pressed;
    const dragging = this.dragging;
    this.pressed = null;
    this.dragging = null;
    this.heldBeforeEntering = false;
    if (dragging) return { kind: 'drop' };
    if (pressed && id === pressed.id && isDeliberateClick(pressed.at, at)) {
      return { kind: 'click', id: pressed.id };
    }
    return { kind: 'none' };
  }

  cancel(): PointerOutcome {
    const was = this.dragging;
    this.pressed = null;
    this.dragging = null;
    return was ? { kind: 'drop' } : { kind: 'none' };
  }
}
