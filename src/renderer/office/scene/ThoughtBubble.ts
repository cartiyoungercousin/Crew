// the floating "…" while an agent thinks, as a DOM bubble (it used to be a 3D sprite)

import { SceneBubble } from './SceneBubble';

export const THOUGHT_TAIL = 22;

export class ThoughtBubble extends SceneBubble {
  constructor(layer: HTMLElement, accent: string) {
    super(layer, 'thought', accent, { tail: THOUGHT_TAIL, cornerRadius: 14, tailWidth: 10 });
    this.element.setAttribute('aria-hidden', 'true');
    const dots = document.createElement('div');
    dots.className = 'sb-dots';
    for (let i = 0; i < 3; i++) dots.appendChild(document.createElement('span'));
    this.card.appendChild(dots);
    // the bigger circle is next to the cloud, the smaller one next to the head
    for (const size of ['a', 'b']) {
      const puff = document.createElement('span');
      puff.className = `sb-puff sb-puff-${size}`;
      this.card.appendChild(puff);
    }
  }
}
