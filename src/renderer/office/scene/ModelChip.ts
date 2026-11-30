export class ModelChip {
  readonly element: HTMLDivElement;
  private text = '';
  private hovered = false;
  private lastX = Number.NaN;
  private lastY = Number.NaN;

  constructor(layer: HTMLElement) {
    const el = document.createElement('div') as HTMLDivElement;
    el.className = 'model-chip';
    el.dataset.shown = 'false';
    el.setAttribute('aria-hidden', 'true'); // the model is also in the chat panel and the hover card
    this.element = el;
    layer.appendChild(el);
  }

  // The short model name, or null when the model is unknown (the chip stays hidden).
  setText(text: string | null): void {
    const next = text ?? '';
    if (next !== this.text) {
      this.text = next;
      this.element.textContent = next;
    }
    this.refresh();
  }

  setHovered(hovered: boolean): void {
    this.hovered = hovered;
    this.refresh();
  }

  get shown(): boolean {
    return this.hovered && this.text !== '';
  }

  get content(): string {
    return this.text;
  }

  private refresh(): void {
    const shown = this.shown ? 'true' : 'false';
    if (this.element.dataset.shown !== shown) this.element.dataset.shown = shown;
  }

  setOnScreen(onScreen: boolean): void {
    this.element.style.visibility = onScreen ? '' : 'hidden';
  }

  place(x: number, y: number): void {
    if (Math.abs(x - this.lastX) < 0.4 && Math.abs(y - this.lastY) < 0.4) return;
    this.lastX = x;
    this.lastY = y;
    this.element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
  }

  dispose(): void {
    this.element.remove();
  }
}
