export class ContextWatch {
  private gone = false;

  constructor(
    private readonly canvas: EventTarget,
    private readonly onRestored: () => void,
  ) {
    canvas.addEventListener('webglcontextlost', this.handleLost);
    canvas.addEventListener('webglcontextrestored', this.handleRestored);
  }

  get lost(): boolean {
    return this.gone;
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleRestored);
  }

  private readonly handleLost = (event: Event): void => {
    event.preventDefault();
    this.gone = true;
  };

  private readonly handleRestored = (): void => {
    this.gone = false;
    this.onRestored();
  };
}
