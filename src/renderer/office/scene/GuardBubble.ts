import { ShieldAlert } from 'lucide-react';
import { GUARD_BUBBLE_MS, shortReason } from '../ui/guardText';
import { createIcon } from '../../shared/theme/StateBadge';
import { SceneBubble } from './SceneBubble';

export const GUARD_BUBBLE_TITLE = 'Guard stepped in';
export const GUARD_REASON_CHARS = 90;

export class GuardBubble extends SceneBubble {
  private readonly reasonEl: HTMLSpanElement;
  private timer: number | null = null;

  constructor(layer: HTMLElement, accent: string) {
    super(layer, 'guard', accent);
    const el = this.element;
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');

    const head = document.createElement('div');
    head.className = 'gb-head';
    const title = document.createElement('span');
    title.className = 'gb-title';
    title.textContent = GUARD_BUBBLE_TITLE;
    head.append(createIcon(ShieldAlert, 16, 2.25), title);

    this.reasonEl = document.createElement('span');
    this.reasonEl.className = 'gb-reason';
    this.card.append(head, this.reasonEl);
  }

  stepIn(reason: string, ms: number = GUARD_BUBBLE_MS): void {
    this.reasonEl.textContent = shortReason(reason, GUARD_REASON_CHARS);
    this.reasonEl.hidden = this.reasonEl.textContent === '';
    if (reason.trim() !== '') this.card.setAttribute('data-tip', reason.trim());
    else this.card.removeAttribute('data-tip');
    this.markDirty();
    this.setShown(true);
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = null;
      this.setShown(false);
    }, ms);
  }

  /** What the bubble says now ('' while hidden), for automated checks */
  get text(): string {
    return this.shown ? (this.element.textContent ?? '') : '';
  }

  override dispose(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    super.dispose();
  }
}
