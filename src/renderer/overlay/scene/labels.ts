import { PhoneCall } from 'lucide-react';
import type { VisualState } from '@shared/agent';
import { createIcon } from '../../shared/theme/StateBadge';
import { semanticState } from '../../shared/theme/tokens';
import { stateText } from '../../shared/copy';
import {
  helperCountText,
  labelStatus,
  shortTitle,
  withoutHelperClause,
} from '../../shared/labelText';
import type { PxRect } from './projection';

export const LABEL_GAP = 5;
// Idle labels fade out this long (s) after the buddy became idle.
export const IDLE_FADE_AFTER = 10;
const IDLE_ALPHA = 0.6;

export function statusText(visual: VisualState, label: string, needsApproval: boolean): string {
  let text = (label || stateText(visual)).replace(/^waiting:\s*/i, '').trim();
  if (text === '') text = stateText(visual);
  const words = text.split(/\s+/);
  if (words.length > 3) text = `${words.slice(0, 3).join(' ')}…`;
  if (text.length > 28) text = `${text.slice(0, 27)}…`;
  if (needsApproval && !text.endsWith('?')) text += '?';
  return text;
}

/** m:ss for a number of seconds */
export function formatWait(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// How visible the label is: 0..1.
export function labelOpacity(opts: {
  visual: VisualState;
  needsApproval: boolean;
  idleFor: number;
  hovered: boolean;
  selected: boolean;
  offTrack?: boolean;
}): number {
  if (opts.needsApproval || opts.visual === 'error' || opts.visual === 'blocked') return 1;
  if (opts.offTrack === true) return 1;
  if (opts.hovered || opts.selected) return 1;
  if (opts.visual === 'idle') {
    if (opts.idleFor >= IDLE_FADE_AFTER + 1.5) return 0;
    if (opts.idleFor <= IDLE_FADE_AFTER) return IDLE_ALPHA;
    return IDLE_ALPHA * (1 - (opts.idleFor - IDLE_FADE_AFTER) / 1.5);
  }
  return 1;
}

const NAME_ALONE = 30;
const NAME_WITH_STATUS = 22;

export interface BuddyFacts {
  helper: boolean;
  name: string;
  visual: VisualState;
  /** the agent's own status line */
  label: string;
  needsApproval: boolean;
  ringing: boolean;
  peeked: boolean;
  // A lead: how many helpers it has out.
  helpers: number;
  offTrack?: string | null;
}

export interface BuddyPlan {
  name: string;
  chip: string;
  // The words after the name ('' = none).
  status: string;
  strong: boolean;
  dotOnly: boolean;
  offTrack: boolean;
}

export function planBuddyLabel(f: BuddyFacts): BuddyPlan {
  const strong = f.needsApproval || f.visual === 'error' || f.ringing;
  const off = !strong && f.offTrack ? f.offTrack : null;
  if (f.helper) {
    if (!strong && !f.peeked) {
      return {
        name: '',
        chip: '',
        status: '',
        strong: false,
        dotOnly: true,
        offTrack: off !== null,
      };
    }
    return {
      name: shortTitle(f.name, 22),
      chip: '',
      status: strong ? statusText(f.visual, f.label, false) : (off ?? labelStatus(f.label)),
      strong,
      dotOnly: false,
      offTrack: off !== null,
    };
  }
  const said = f.helpers > 0 ? withoutHelperClause(f.label) : f.label;
  // the amber words only while the cursor rests on it; otherwise the dot alone says it
  const status = strong
    ? statusText(f.visual, said, f.needsApproval)
    : off !== null && f.peeked
      ? off
      : labelStatus(said);
  return {
    // a name that has words after it gives up some room for them: one cut is enough
    name: shortTitle(f.name, status === '' ? NAME_ALONE : NAME_WITH_STATUS),
    chip: f.helpers > 0 ? helperCountText(f.helpers) : '',
    status,
    strong,
    dotOnly: false,
    offTrack: off !== null,
  };
}

export function declutter(rects: PxRect[], gap = 2): PxRect[] {
  const out = rects.map((r) => ({ ...r }));
  for (let i = 0; i < out.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = out[i]!;
      const b = out[j]!;
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
        const h = a.bottom - a.top;
        a.top = b.top - gap - h;
        a.bottom = a.top + h;
        j = -1; // re-check against everything above
      }
    }
  }
  return out;
}

export class BuddyLabel {
  readonly label: HTMLDivElement;
  readonly caption: HTMLDivElement;
  readonly tray: HTMLDivElement;
  private readonly dot: HTMLSpanElement;
  private readonly nameEl: HTMLSpanElement;
  private readonly chipEl: HTMLSpanElement;
  private readonly statusEl: HTMLSpanElement;
  private readonly timerEl: HTMLSpanElement;
  private readonly trayCount: HTMLSpanElement;
  private ringEl: HTMLSpanElement | null = null;
  private name = '';
  private status = '';
  private chip = '';
  private strong = false;
  private state = '';
  private opacity = -1;
  private width = 0;
  private height = 16;
  private measured = false;
  private captionWidth = 0;
  private shownCaption: string | null = null;
  private captionDirty = false;
  private trayShown = 0;
  private lastTimer = '';
  private lastTransform = '';

  constructor(layer: HTMLElement, color: string, small = false) {
    this.label = document.createElement('div');
    this.label.className = small ? 'buddy-label buddy-small' : 'buddy-label';
    this.label.style.setProperty('--accent', color);
    this.dot = document.createElement('span');
    this.dot.className = 'dot';
    this.nameEl = document.createElement('span');
    this.nameEl.className = 'name';
    this.chipEl = document.createElement('span');
    this.chipEl.className = 'chip';
    this.chipEl.style.display = 'none';
    this.statusEl = document.createElement('span');
    this.statusEl.className = 'status';
    this.timerEl = document.createElement('span');
    this.timerEl.className = 'timer';
    this.label.append(this.dot, this.nameEl, this.chipEl, this.statusEl, this.timerEl);

    // (not on screen until it has a place and an opacity
    this.label.style.visibility = 'hidden';
    this.caption = document.createElement('div');
    this.caption.className = 'buddy-caption';
    this.caption.style.setProperty('--accent', color);
    this.caption.style.display = 'none';
    this.caption.setAttribute('role', 'status');

    this.tray = document.createElement('div');
    this.tray.className = 'buddy-tray';
    this.tray.style.setProperty('--accent', color);
    this.tray.style.display = 'none';
    this.trayCount = document.createElement('span');
    this.tray.append(document.createElement('i'), this.trayCount);

    layer.append(this.label, this.caption, this.tray);
  }

  setRinging(on: boolean): void {
    if (on === (this.ringEl !== null)) return;
    if (on) {
      const el = document.createElement('span');
      el.className = 'ring';
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', 'Calling you');
      el.appendChild(createIcon(PhoneCall, 12, 2.5));
      this.label.insertBefore(el, this.label.firstChild);
      this.ringEl = el;
    } else {
      this.ringEl?.remove();
      this.ringEl = null;
    }
    this.label.dataset['ringing'] = on ? 'true' : 'false';
    this.measured = false;
  }

  setAccent(color: string): void {
    for (const el of [this.label, this.caption, this.tray]) el.style.setProperty('--accent', color);
  }

  setIdentity(name: string): void {
    if (name === this.name) return;
    this.name = name;
    this.nameEl.textContent = name;
    this.nameEl.style.display = name === '' ? 'none' : '';
    this.measured = false;
  }

  setChip(text: string): void {
    if (text === this.chip) return;
    this.chip = text;
    this.chipEl.textContent = text;
    this.chipEl.style.display = text === '' ? 'none' : '';
    this.measured = false;
  }

  // Only the dot (a helper that is fine): no text, and the label is not stacked with the text
  // labels.
  setDotOnly(on: boolean): void {
    const now = on ? 'true' : 'false';
    if (this.label.dataset['dotonly'] === now) return;
    this.label.dataset['dotonly'] = now;
    this.measured = false;
  }

  get isDotOnly(): boolean {
    return this.label.dataset['dotonly'] === 'true';
  }

  setOffTrack(on: boolean): void {
    const now = on ? 'true' : 'false';
    if (this.label.dataset['offtrack'] === now) return;
    this.label.dataset['offtrack'] = now;
    this.dot.style.display = on ? '' : this.dot.style.display;
    this.measured = false;
  }

  setStrong(on: boolean): void {
    if (on === this.strong) return;
    this.strong = on;
    this.measured = false;
  }

  setStatus(visual: VisualState, status: string): void {
    const state = semanticState(visual);
    if (state !== this.state) {
      this.state = state;
      this.label.dataset['state'] = state;
      this.label.dataset['visual'] = visual;
    }
    if (status !== this.status) {
      this.status = status;
      this.statusEl.textContent = status;
      this.measured = false;
    }
    this.statusEl.style.display = visual === 'idle' || status === '' ? 'none' : '';
    this.dot.style.display =
      visual === 'idle' && this.label.dataset['offtrack'] !== 'true' ? 'none' : '';
  }

  /** Waiting buddies show how long (mono, m:ss). `seconds` null hides it. */
  setTimer(seconds: number | null): void {
    const text = seconds === null ? '' : formatWait(seconds);
    if (text === this.lastTimer) return;
    this.lastTimer = text;
    this.timerEl.textContent = text;
    this.timerEl.style.display = text ? '' : 'none';
    this.measured = false;
  }

  setOpacity(value: number): void {
    const v = Math.round(value * 100) / 100;
    if (v === this.opacity) return;
    this.opacity = v;
    this.label.style.opacity = String(v);
    this.label.style.visibility = v <= 0.01 ? 'hidden' : 'visible';
  }

  setSelected(selected: boolean): void {
    this.label.dataset['selected'] = selected ? 'true' : 'false';
  }

  setCaption(text: string | null): void {
    if (text === this.shownCaption) return;
    this.shownCaption = text;
    this.caption.style.display = text ? '' : 'none';
    if (text) this.caption.textContent = text;
    this.captionDirty = text !== null;
  }

  get captionText(): string | null {
    return this.shownCaption;
  }

  setTray(count: number): void {
    if (count === this.trayShown) return;
    this.trayShown = count;
    this.tray.style.display = count > 0 ? '' : 'none';
    this.trayCount.textContent = String(count);
    this.tray.title = `${count} handoff${count === 1 ? '' : 's'} waiting in this tray`;
  }

  get trayCountShown(): number {
    return this.trayShown;
  }

  setVisible(visible: boolean): void {
    const v = visible ? '' : 'none';
    if (this.label.style.display !== v) this.label.style.display = v;
    if (!visible) this.caption.style.display = 'none';
    else if (this.shownCaption) this.caption.style.display = '';
  }

  /** Measure when the text changed (the only layout read) */
  measure(): { width: number; height: number } {
    if (!this.measured) {
      // A name AND a status that are both cut off say it twice over ("Visual design… Waiting in
      // the…")
      this.label.dataset['textdrop'] = 'false';
      if (!this.strong && this.status !== '' && this.statusEl.style.display !== 'none') {
        const nameCut =
          this.nameEl.scrollWidth > this.nameEl.clientWidth + 1 || this.name.endsWith('…');
        if (nameCut && this.status.endsWith('…')) this.label.dataset['textdrop'] = 'true';
      }
      this.width = this.label.offsetWidth;
      this.height = this.label.offsetHeight || 16;
      this.measured = true;
    }
    return { width: this.width, height: this.height };
  }

  place(left: number, top: number): void {
    const next = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
    if (next !== this.lastTransform) {
      this.lastTransform = next;
      this.label.style.transform = next;
    }
  }

  placeCaption(x: number, bottom: number, windowWidth: number): void {
    if (!this.shownCaption) return;
    if (this.captionDirty) {
      this.captionWidth = this.caption.offsetWidth;
      this.captionDirty = false;
    }
    const w = this.captionWidth || 160;
    const left = Math.max(4, Math.min(windowWidth - 4 - w, x - w / 2));
    this.caption.style.transform = `translate(${left.toFixed(1)}px, ${(bottom - (this.caption.offsetHeight || 30)).toFixed(1)}px)`;
  }

  placeTray(x: number, y: number): void {
    if (this.trayShown > 0)
      this.tray.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  dispose(): void {
    this.label.remove();
    this.caption.remove();
    this.tray.remove();
  }
}
