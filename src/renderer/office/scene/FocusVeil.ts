// Focus mode in the office

import { veilMask, type Spot } from '@shared/focusSpots';

export class FocusVeil {
  readonly element: HTMLDivElement;
  private mask = '';
  private on = false;

  constructor(layer: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'focus-veil';
    this.element.dataset.on = 'false';
    this.element.style.maskComposite = 'intersect';
    layer.appendChild(this.element);
  }

  get active(): boolean {
    return this.on;
  }

  setActive(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.element.dataset.on = on ? 'true' : 'false';
    if (!on) {
      this.mask = '';
      this.element.style.maskImage = '';
    }
  }

  setSpots(spots: readonly Spot[]): void {
    if (!this.on) return;
    const next = veilMask(spots);
    if (next === this.mask) return;
    this.mask = next;
    this.element.style.maskImage = next;
  }

  dispose(): void {
    this.element.remove();
  }
}
