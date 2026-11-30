// one absolutely positioned DOM element per character (and per subagent).

import { PhoneCall } from 'lucide-react';
import { shortStatus } from '../../shared/copy';
import { semanticState } from '../../shared/theme/tokens';
import { createIcon, createStateBadge } from '../../shared/theme/StateBadge';
import { shortTitle } from '../../shared/labelText';
import type { Size } from './bubblePlacement';
import { samePlan, type LabelPlan } from './labelPlan';

export type LabelTone = 'normal' | 'approval' | 'error';

export const LATE_WAIT_SECONDS = 120;

export function formatWait(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

const HELPER_NAME_CHARS = 20;
const LEAD_NAME_CHARS = 30;
/** A lead's name with words after it gives up some room for them: one cut is enough */
const LEAD_NAME_WITH_TEXT_CHARS = 22;

const LEADER_MIN = 8;
const LEADER_MIN_LENGTH = 6;

export class StatusLabel {
  readonly element: HTMLDivElement;
  private readonly badgeHost: HTMLSpanElement;
  private readonly nameEl: HTMLSpanElement;
  private readonly textEl: HTMLSpanElement;
  private readonly timerEl: HTMLSpanElement;
  onClick: (() => void) | null = null;
  /** The pointer entered or left the label (a collapsed approval expands while it is hovered) */
  onHover: ((hovered: boolean) => void) | null = null;
  private leader: HTMLDivElement | null = null;
  private clickable = false;
  private cardOpen = false;
  private cut = false;
  private ringEl: HTMLSpanElement | null = null;
  private offTrackEl: HTMLSpanElement | null = null;
  // A tag after the state badge (">_" for a terminal session).
  private badgeEl: HTMLSpanElement | null = null;
  private leadEl: HTMLSpanElement | null = null;
  private chipEl: HTMLSpanElement | null = null;
  /** What the office decided this label says (null: everything, the old way) */
  private plan: LabelPlan | null = null;
  private fullName: string | null = null;
  private hoverCard: string | null = null;
  private shortened = false;
  private text = '';
  private name = '';
  private tone: LabelTone = 'normal';
  private shape = '';
  private visible = true;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastLeader = '';
  private waitSince: number | null = null;
  private waitShown = '';
  private measured: Size = { w: 0, h: 0 };
  private dirty = true;

  constructor(
    private readonly layer: HTMLElement,
    accent: string,
    small = false,
  ) {
    this.element = document.createElement('div');
    this.element.className = small ? 'status-label status-label-small' : 'status-label';
    this.element.style.setProperty('--accent', accent);
    this.badgeHost = document.createElement('span');
    this.badgeHost.className = 'sl-badge';
    this.nameEl = document.createElement('span');
    this.nameEl.className = 'sl-name';
    this.nameEl.style.display = 'none';
    this.textEl = document.createElement('span');
    this.textEl.className = 'sl-text';
    this.timerEl = document.createElement('span');
    this.timerEl.className = 'sl-timer';
    this.timerEl.style.display = 'none';
    this.element.append(this.badgeHost, this.nameEl, this.textEl, this.timerEl);
    this.element.addEventListener('click', () => {
      if (this.clickable) this.onClick?.();
    });
    this.element.addEventListener('pointerenter', () => this.onHover?.(true));
    this.element.addEventListener('pointerleave', () => this.onHover?.(false));
    layer.appendChild(this.element);
    this.setVisual('idle');
  }

  /** the agent's whole status line, before the plan cut it down */
  get rawText(): string {
    return this.text;
  }

  setText(text: string): void {
    if (text === this.text) return;
    this.text = text;
    const short = shortStatus(text);
    this.shortened = short !== text.trim();
    this.paintText();
    this.refreshTip();
    this.dirty = true;
  }

  private paintText(): void {
    const shown = this.plan ? this.plan.text : shortStatus(this.text);
    this.textEl.textContent = this.cardOpen ? 'Needs you' : shown;
    this.shortened = shown !== this.text.trim();
  }

  private paintName(): void {
    const plan = this.plan;
    const full = plan?.fullName === true && this.fullName ? this.fullName : null;
    // (a helper's task is a short name
    const room = this.leadEl
      ? HELPER_NAME_CHARS
      : plan !== null && plan.text !== ''
        ? LEAD_NAME_WITH_TEXT_CHARS
        : LEAD_NAME_CHARS;
    const shown = full ?? (plan === null ? this.name : shortTitle(this.name, room));
    this.nameEl.textContent = shown;
    this.nameEl.style.display = shown === '' ? 'none' : '';
  }

  applyPlan(plan: LabelPlan): void {
    if (samePlan(this.plan, plan)) return;
    this.plan = plan;
    this.element.dataset.planned = 'true';
    this.element.dataset.calm = plan.calm ? 'true' : 'false';
    this.element.dataset.fullname = plan.fullName ? 'true' : 'false';
    this.setChip(plan.chip);
    this.setOffTrackMark(plan.offTrack);
    this.paintText();
    this.paintName();
    this.refreshTip();
    this.dirty = true;
  }

  private setOffTrackMark(on: boolean): void {
    if (on === (this.offTrackEl !== null)) return;
    if (on) {
      const el = document.createElement('span');
      el.className = 'sl-offtrack';
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', 'Looks off track');
      el.textContent = '?';
      this.element.insertBefore(el, this.element.firstChild);
      this.offTrackEl = el;
    } else {
      this.offTrackEl?.remove();
      this.offTrackEl = null;
    }
    this.element.dataset.offtrack = on ? 'true' : 'false';
  }

  private setChip(text: string): void {
    if (text === '') {
      this.chipEl?.remove();
      this.chipEl = null;
      return;
    }
    if (!this.chipEl) {
      this.chipEl = document.createElement('span');
      this.chipEl.className = 'sl-helpers';
      this.element.insertBefore(this.chipEl, this.textEl);
    }
    this.chipEl.textContent = text;
  }

  setFullName(full: string | null): void {
    if (full === this.fullName) return;
    this.fullName = full;
    if (this.plan?.fullName) {
      this.paintName();
      this.dirty = true;
    }
  }

  setFaded(faded: boolean): void {
    const now = faded ? 'true' : 'false';
    if (this.element.dataset.faded === now) return;
    this.element.dataset.faded = now;
  }

  setCardOpen(open: boolean): void {
    if (open === this.cardOpen) return;
    this.cardOpen = open;
    this.paintText();
    this.dirty = true;
  }

  setName(name: string): void {
    if (name === this.name) return;
    this.name = name;
    this.paintName();
    this.element.dataset.named = name === '' ? 'false' : 'true';
    this.refreshTip();
    this.dirty = true;
  }

  setVisual(visual: string): void {
    const shape = semanticState(visual);
    if (shape === this.shape) return;
    this.shape = shape;
    this.badgeHost.replaceChildren(createStateBadge(visual, 'sm'));
    this.element.dataset.idle = shape === 'idle' ? 'true' : 'false';
    this.dirty = true;
  }

  // A small tag between the state badge and the name (e.g. ">_" for a terminal session); null
  // removes it.
  setBadge(badge: string | null): void {
    if (badge === null) {
      if (!this.badgeEl) return;
      this.badgeEl.remove();
      this.badgeEl = null;
    } else {
      if (!this.badgeEl) {
        this.badgeEl = document.createElement('span');
        this.badgeEl.className = 'sl-tag';
        this.element.insertBefore(this.badgeEl, this.nameEl);
      }
      if (this.badgeEl.textContent === badge) return;
      this.badgeEl.textContent = badge;
    }
    this.dirty = true;
  }

  setLead(lead: { name: string; color: string } | null): void {
    if (lead === null) {
      if (!this.leadEl) return;
      this.leadEl.remove();
      this.leadEl = null;
      delete this.element.dataset['helper'];
      this.dirty = true;
      return;
    }
    if (!this.leadEl) {
      this.leadEl = document.createElement('span');
      this.leadEl.className = 'sl-lead';
      this.element.insertBefore(this.leadEl, this.textEl);
    }
    this.leadEl.style.setProperty('--lead', lead.color);
    this.leadEl.textContent = lead.name;
    this.leadEl.setAttribute('aria-label', `helper of ${lead.name}`);
    this.element.dataset['helper'] = 'true';
    this.dirty = true;
  }

  /** What a hover shows (several lines): a short note about the character. Null clears it. */
  setHoverCard(text: string | null): void {
    if (text === this.hoverCard) return;
    this.hoverCard = text;
    this.refreshHover();
  }

  setRinging(on: boolean): void {
    if (on === (this.ringEl !== null)) return;
    if (on) {
      const el = document.createElement('span');
      el.className = 'sl-ring';
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', 'Calling you');
      el.appendChild(createIcon(PhoneCall, 13, 2.5));
      this.element.insertBefore(el, this.element.firstChild);
      this.ringEl = el;
    } else {
      this.ringEl?.remove();
      this.ringEl = null;
    }
    this.element.dataset.ringing = on ? 'true' : 'false';
    this.dirty = true;
  }

  setTone(tone: LabelTone): void {
    if (tone === this.tone) return;
    this.tone = tone;
    this.element.dataset.tone = tone;
    this.dirty = true;
  }

  setAccent(accent: string): void {
    this.element.style.setProperty('--accent', accent);
  }

  setWaitSince(ts: number | null): void {
    if (ts === this.waitSince) return;
    this.waitSince = ts;
    if (ts === null) {
      this.waitShown = '';
      this.timerEl.style.display = 'none';
      delete this.timerEl.dataset.late;
      this.dirty = true;
    }
  }

  // Update the timer text (changes at most once a second). Call every frame; it is cheap.
  tickWait(nowMs: number): void {
    if (this.waitSince === null) return;
    const seconds = (nowMs - this.waitSince) / 1000;
    const shown = formatWait(seconds);
    if (shown === this.waitShown) return;
    if (this.waitShown === '') this.timerEl.style.display = '';
    this.waitShown = shown;
    this.timerEl.textContent = shown;
    if (seconds >= LATE_WAIT_SECONDS) this.timerEl.dataset.late = 'true';
    this.dirty = true;
  }

  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.element.style.display = visible ? '' : 'none';
    if (!visible) this.hideLeader();
    this.dirty = true;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  size(): Size {
    if (this.dirty && this.visible) {
      this.dirty = false;
      this.element.dataset.textdrop = 'false';
      let cut = this.textEl.scrollWidth > this.textEl.clientWidth + 1;
      if (
        this.plan !== null &&
        !this.plan.strong &&
        !this.plan.offTrack &&
        this.textEl.textContent !== ''
      ) {
        const nameCut =
          this.nameEl.scrollWidth > this.nameEl.clientWidth + 1 ||
          (this.nameEl.textContent ?? '').endsWith('…');
        const textCut = cut || (this.textEl.textContent ?? '').endsWith('…');
        if (nameCut && textCut) {
          this.element.dataset.textdrop = 'true';
          cut = true;
        }
      }
      this.measured = { w: this.element.offsetWidth, h: this.element.offsetHeight };
      // only a label whose text was cut off needs a hover (and so takes the mouse)
      this.cut = cut;
      this.refreshHover();
    }
    return this.measured;
  }

  place(x: number, y: number, anchorY: number = y): void {
    this.placeLeader(x, y, anchorY);
    if (Math.abs(x - this.lastX) < 0.4 && Math.abs(y - this.lastY) < 0.4) return;
    this.lastX = x;
    this.lastY = y;
    this.element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
  }

  setClickable(on: boolean): void {
    if (on === this.clickable) return;
    this.clickable = on;
    if (on) this.element.dataset.clickable = 'true';
    else delete this.element.dataset.clickable;
    this.refreshHover();
  }

  private refreshHover(): void {
    if (this.hoverCard !== null) {
      this.element.setAttribute('data-tip', this.hoverCard);
    } else if (this.clickable) {
      this.element.setAttribute(
        'data-tip',
        `${this.name ? `${this.name}: ${this.text}` : this.text}
Click to open`,
      );
    } else if (this.cut || this.shortened) {
      this.element.setAttribute('data-tip', this.fullText());
    } else {
      this.element.removeAttribute('data-tip');
    }
  }

  private refreshTip(): void {
    this.element.setAttribute('aria-label', this.fullText());
  }

  private fullText(): string {
    return this.name ? `${this.name}: ${this.text}` : this.text;
  }

  private placeLeader(x: number, y: number, anchorY: number): void {
    const moved = y - anchorY;
    if (Math.abs(moved) <= LEADER_MIN || !this.visible) {
      this.hideLeader();
      return;
    }
    // Label above its spot (moved < 0): the line runs from the label's bottom edge down to the
    // spot.
    const h = this.measured.h;
    const top = moved < 0 ? y : anchorY;
    const length = moved < 0 ? -moved : moved - h;
    if (length <= LEADER_MIN_LENGTH) {
      this.hideLeader();
      return;
    }
    const key = `${Math.round(x)}:${Math.round(top)}:${Math.round(length)}:${moved < 0}`;
    if (key === this.lastLeader) return;
    this.lastLeader = key;
    if (!this.leader) {
      this.leader = document.createElement('div');
      this.leader.className = 'status-leader';
      // Under the label, so the pill covers the line's end.
      this.layer.insertBefore(this.leader, this.element);
    }
    const line = this.leader;
    line.style.display = '';
    line.style.height = `${length.toFixed(1)}px`;
    line.style.transform = `translate3d(${(x - 0.75).toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
    line.dataset.end = moved < 0 ? 'bottom' : 'top';
  }

  private hideLeader(): void {
    if (this.leader && this.lastLeader !== '') {
      this.leader.style.display = 'none';
      this.lastLeader = '';
    }
  }

  dispose(): void {
    this.leader?.remove();
    this.element.remove();
  }
}
