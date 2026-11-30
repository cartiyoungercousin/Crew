import { clip } from '../board/boardRows';

export type PromptKind = 'needs' | 'finished';

export const PROMPT_SHOW_MS = 8000;
export const PROMPT_STALE_MS = 45000;
export const PROMPT_TITLE_CHARS = 36;

export interface PromptEvent {
  key: string;
  kind: PromptKind;
  agentId: string;
  name: string;
  text: string;
  // For a needs-you: the request, so an answered one is not announced late.
  requestId: string | null;
  at: number;
}

export function needsText(name: string): string {
  return `${name} needs your OK`;
}

export function finishedText(name: string, taskTitle: string): string {
  const title = clip(taskTitle.split('\n')[0] ?? '', PROMPT_TITLE_CHARS);
  return title === '' ? `${name} finished a task` : `${name} finished: ${title}`;
}

// what the watcher needs of an agent.
export interface PromptAgent {
  id: string;
  name: string;
  visual: string;
  requestId: string | null;
  taskTitle: string;
}

export class PromptWatcher {
  private primed = false;
  private readonly visual = new Map<string, string>();
  private readonly requests = new Set<string>();
  private finishes = new Map<string, number>();

  observe(agents: readonly PromptAgent[], now: number): PromptEvent[] {
    const out: PromptEvent[] = [];
    const present = new Set<string>();
    for (const a of agents) {
      present.add(a.id);
      const before = this.visual.get(a.id);
      this.visual.set(a.id, a.visual);
      if (a.requestId !== null && !this.requests.has(a.requestId)) {
        this.requests.add(a.requestId);
        if (this.primed)
          out.push({
            key: `needs:${a.id}:${a.requestId}`,
            kind: 'needs',
            agentId: a.id,
            name: a.name,
            text: needsText(a.name),
            requestId: a.requestId,
            at: now,
          });
      }
      if (this.primed && before !== undefined && before !== 'done' && a.visual === 'done') {
        const n = (this.finishes.get(a.id) ?? 0) + 1;
        this.finishes.set(a.id, n);
        out.push({
          key: `finished:${a.id}:${n}`,
          kind: 'finished',
          agentId: a.id,
          name: a.name,
          text: finishedText(a.name, a.taskTitle),
          requestId: null,
          at: now,
        });
      }
    }
    for (const id of [...this.visual.keys()]) if (!present.has(id)) this.visual.delete(id);
    this.primed = true;
    return out;
  }
}

/** The queue: one prompt at a time */
export class PromptQueue {
  private readonly seen = new Set<string>();
  private queue: PromptEvent[] = [];
  private shown: { event: PromptEvent; since: number } | null = null;

  /** Add an event; false when this event was announced (or queued) already */
  offer(event: PromptEvent): boolean {
    if (this.seen.has(event.key)) return false;
    this.seen.add(event.key);
    if (this.seen.size > 400) {
      const keep = [...this.seen].slice(-200);
      this.seen.clear();
      for (const k of keep) this.seen.add(k);
    }
    this.queue.push(event);
    return true;
  }

  tick(now: number, valid: (event: PromptEvent) => boolean = () => true): PromptEvent | null {
    if (this.shown && (now - this.shown.since >= PROMPT_SHOW_MS || !valid(this.shown.event)))
      this.shown = null;
    this.queue = this.queue.filter((e) => now - e.at <= PROMPT_STALE_MS && valid(e));
    const next = this.pickNext();
    if (next && (!this.shown || (this.shown.event.kind === 'finished' && next.kind === 'needs'))) {
      this.queue = this.queue.filter((e) => e !== next);
      this.shown = { event: next, since: now };
    }
    return this.shown?.event ?? null;
  }

  accept(): PromptEvent | null {
    const event = this.shown?.event ?? null;
    this.shown = null;
    return event;
  }

  dismiss(): void {
    this.shown = null;
  }

  // Drop everything waiting and showing (the chat panel opened, the house closed)
  clear(): void {
    this.queue = [];
    this.shown = null;
  }

  get current(): PromptEvent | null {
    return this.shown?.event ?? null;
  }

  get waiting(): number {
    return this.queue.length;
  }

  private pickNext(): PromptEvent | null {
    const needs = this.queue.filter((e) => e.kind === 'needs');
    const pool = needs.length > 0 ? needs : this.queue;
    return pool.reduce<PromptEvent | null>((best, e) => (!best || e.at < best.at ? e : best), null);
  }
}
