import { attentionOf, needYouWords, type MonitorAgent } from '@shared/monitor';
import { inQuietHours } from '@shared/workflowArming';
import { NOTICE_BURST_MS, NoticeGate, type NoticeKey } from './noticeGate';

type Needy = Pick<MonitorAgent, 'visual' | 'pendingApprovals'>;
type BadgeAgent = Needy & { config: { id: string } };

export function attentionCount(agents: readonly Needy[]): number {
  let n = 0;
  for (const agent of agents) if (attentionOf(agent) !== null) n += 1;
  return n;
}

// What each agent needs the user for: one key per waiting request, or one for an error.
export function attentionKeys(agents: readonly BadgeAgent[]): NoticeKey[] {
  const keys: NoticeKey[] = [];
  for (const agent of agents) {
    const attention = attentionOf(agent);
    if (attention === null) continue;
    const agentId = agent.config.id;
    const ids = agent.pendingApprovals.map((p) => p.requestId).filter((id) => !!id);
    if (attention === 'approval' && ids.length > 0) {
      for (const ref of ids) keys.push({ agentId, state: 'approval', ref });
    } else {
      keys.push({ agentId, state: attention });
    }
  }
  return keys;
}

export class AttentionWatch {
  private readonly last = new Map<string, string>();

  changed(agent: BadgeAgent): boolean {
    const id = agent.config.id;
    const now = attentionKeys([agent]).map(keyText).join('\n');
    if ((this.last.get(id) ?? '') === now) return false;
    if (now === '') this.last.delete(id);
    else this.last.set(id, now);
    return true;
  }
}

const keyText = (k: NoticeKey): string => `${k.agentId}|${k.state}|${k.ref ?? ''}`;

const SIZE = 16;

export function dotBitmap(size: number = SIZE): Buffer {
  const buf = Buffer.alloc(size * size * 4);
  const c = (size - 1) / 2;
  const outer = size / 2 - 0.5;
  const inner = outer - 1.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c);
      const cover = Math.min(1, Math.max(0, outer + 0.5 - d)); // anti-aliased outer edge
      const rim = Math.min(1, Math.max(0, d - inner)); // 0 in the fill, 1 on the rim
      const r = Math.round(245 * (1 - rim) + 60 * rim);
      const g = Math.round(166 * (1 - rim) + 40 * rim);
      const b = Math.round(35 * (1 - rim) + 10 * rim);
      const i = (y * size + x) * 4;
      buf[i] = b;
      buf[i + 1] = g;
      buf[i + 2] = r;
      buf[i + 3] = Math.round(255 * cover);
    }
  }
  return buf;
}

export interface BadgeWindow {
  isDestroyed(): boolean;
  isFocused(): boolean;
  getTitle(): string;
  setTitle(title: string): void;
  setOverlayIcon(icon: unknown, description: string): void;
  flashFrame(flash: boolean): void;
  on(event: 'focus', listener: () => void): unknown;
}

/** The slice of Electron's app this uses */
export interface BadgeApp {
  dock?: { setBadge(text: string): void } | undefined;
  setBadgeCount(count: number): unknown;
}

export interface AttentionBadgeOptions {
  window: BadgeWindow;
  app: BadgeApp;
  platform: string;
  makeIcon: () => unknown;
  settings: () => { 'calls.dnd': boolean; 'calls.dndStart': number; 'calls.dndEnd': number };
  now?: () => number;
  throttleMs?: number;
}

export class AttentionBadge {
  private last = 0;
  private icon: unknown;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly baseTitle: string;
  private readonly now: () => number;
  /** What needed the user at the last update, to see what is new */
  private keys = new Set<string>();
  private readonly gone = new Map<string, number>();
  private readonly gate: NoticeGate;

  constructor(private readonly o: AttentionBadgeOptions) {
    this.now = o.now ?? Date.now;
    this.gate = new NoticeGate({ now: this.now, repeatMs: NOTICE_BURST_MS });
    this.baseTitle = o.window.getTitle();
    // back at the window: the flash has done its job
    o.window.on('focus', () => {
      if (!o.window.isDestroyed()) o.window.flashFrame(false);
    });
  }

  // Ask for an update; many calls within the throttle window become one, using the agents as they
  // are then
  poke(getAgents: () => readonly BadgeAgent[]): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.update(getAgents());
    }, this.o.throttleMs ?? 250);
    (this.timer as { unref?: () => void }).unref?.();
  }

  update(agents: readonly BadgeAgent[]): void {
    const w = this.o.window;
    if (w.isDestroyed()) return;
    const n = attentionCount(agents);
    const previous = this.last;
    this.last = n;
    if (n !== previous) this.show(n);
    // Only what appeared since the last update is asked about: something that stays does not flash
    // again
    const now = this.now();
    const before = this.keys;
    this.keys = new Set();
    let fresh = false;
    for (const key of attentionKeys(agents)) {
      const text = keyText(key);
      this.keys.add(text);
      if (before.has(text)) continue;
      const left = this.gone.get(text);
      this.gone.delete(text);
      if (left !== undefined && now - left < NOTICE_BURST_MS) continue;
      if (this.gate.admit(key)) fresh = true;
    }
    for (const text of before) if (!this.keys.has(text)) this.gone.set(text, now);
    for (const [text, at] of this.gone) if (now - at >= NOTICE_BURST_MS) this.gone.delete(text);
    if (fresh && !w.isFocused() && !this.quiet()) w.flashFrame(true);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private show(n: number): void {
    const { window: w, app, platform } = this.o;
    if (platform === 'win32') {
      if (n > 0) this.icon ??= this.o.makeIcon();
      w.setOverlayIcon(n > 0 ? this.icon : null, n > 0 ? `${n} ${needYouWords(n)}` : '');
    } else if (platform === 'darwin') {
      app.dock?.setBadge(n > 0 ? String(n) : '');
    } else {
      app.setBadgeCount(n);
    }
    w.setTitle(n > 0 ? `${this.baseTitle} (${n})` : this.baseTitle);
  }

  /** do not disturb: no flashing between the quiet hours */
  private quiet(): boolean {
    const s = this.o.settings();
    return (
      s['calls.dnd'] &&
      inQuietHours({ start: s['calls.dndStart'], end: s['calls.dndEnd'] }, this.now())
    );
  }
}
