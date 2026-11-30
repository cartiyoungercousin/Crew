// The speech caption that floats above a character's head while it talks (narration).

export class CaptionBubble {
  readonly element: HTMLDivElement;
  private visible = false;
  private placed = false;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private tailX = Number.NaN;
  private tailLen = Number.NaN;

  constructor(layer: HTMLElement, accent: string) {
    const el = document.createElement('div') as HTMLDivElement;
    el.className = 'caption-bubble';
    el.style.setProperty('--accent', accent);
    el.style.display = 'none';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    this.element = el;
    layer.appendChild(el);
  }

  setAccent(accent: string): void {
    this.element.style.setProperty('--accent', accent);
  }

  setCaption(text: string | null): void {
    const shown = text !== null && text !== '';
    if (shown) this.element.textContent = text;
    if (shown !== this.visible) {
      this.visible = shown;
      this.element.style.display = shown ? '' : 'none';
      this.placed = false;
    }
  }

  get shown(): boolean {
    return this.visible;
  }

  get text(): string {
    return this.visible ? (this.element.textContent ?? '') : '';
  }

  setTail(dx: number, length: number): void {
    if (Math.abs(dx - this.tailX) < 0.5 && Math.abs(length - this.tailLen) < 0.5) return;
    this.tailX = dx;
    this.tailLen = length;
    this.element.style.setProperty('--tail-x', `${dx.toFixed(1)}px`);
    this.element.style.setProperty('--tail-h', `${length.toFixed(1)}px`);
  }

  setOnScreen(onScreen: boolean): void {
    this.element.style.visibility = onScreen ? '' : 'hidden';
  }

  place(x: number, y: number): void {
    if (this.placed && Math.abs(x - this.lastX) < 0.4 && Math.abs(y - this.lastY) < 0.4) return;
    this.placed = true;
    this.lastX = x;
    this.lastY = y;
    this.element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
  }

  dispose(): void {
    this.element.remove();
  }
}
