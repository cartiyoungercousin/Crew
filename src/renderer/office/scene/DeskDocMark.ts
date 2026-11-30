import { Vector3, type Object3D } from 'three';

const _world = new Vector3();
const _at = { x: 0, y: 0, visible: true };

const PAGE_PATHS = [
  'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z',
  'M14 2v5a1 1 0 0 0 1 1h5',
  'M10 9H8',
  'M16 13H8',
  'M16 17H8',
];

const SVG_NS = 'http://www.w3.org/2000/svg';

function pageIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.25');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of PAGE_PATHS) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

export class DeskDocMark {
  readonly element: HTMLDivElement;
  private readonly label: HTMLSpanElement;
  private count = 0;
  private lastX = Number.NaN;
  private lastY = Number.NaN;

  constructor(layer: HTMLElement) {
    const el = document.createElement('div');
    el.className = 'desk-doc';
    el.style.display = 'none';
    el.setAttribute('aria-hidden', 'true');
    el.appendChild(pageIcon());
    this.label = document.createElement('span');
    el.appendChild(this.label);
    this.element = el;
    layer.appendChild(el);
  }

  setCount(count: number): void {
    const next = Math.max(0, Math.floor(count));
    if (next === this.count) return;
    this.count = next;
    this.label.textContent = next > 1 ? String(next > 9 ? '9+' : next) : '';
    this.element.title = next === 1 ? 'A new deliverable' : `${next} new deliverables`;
    this.element.style.display = next > 0 ? '' : 'none';
    this.lastX = Number.NaN;
  }

  get shown(): boolean {
    return this.count > 0;
  }

  update(
    anchor: Object3D,
    project: (world: Vector3, out: { x: number; y: number; visible: boolean }) => void,
  ): void {
    if (this.count === 0) return;
    anchor.getWorldPosition(_world);
    _world.y += 0.42;
    project(_world, _at);
    this.place(_at.x, _at.y - 22, _at.visible);
  }

  private place(x: number, y: number, onScreen: boolean): void {
    this.element.style.visibility = onScreen ? 'visible' : 'hidden';
    if (Math.abs(x - this.lastX) < 0.4 && Math.abs(y - this.lastY) < 0.4) return;
    this.lastX = x;
    this.lastY = y;
    this.element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
  }

  dispose(): void {
    this.element.remove();
  }
}
