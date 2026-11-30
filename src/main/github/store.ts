import { isOpenableGithubUrl, isRepoSlug, issueUrl, type TaskGithub } from '@shared/github';
import { logError } from '../log';
import type { Db } from '../storage';
import { getSetting, setSetting } from '../storage/agents';
import type { CardMeta } from './issueCards';

export const GITHUB_STATE_KEY = 'github.state';
const MAX_CARDS = 600;
const MAX_GONE = 1000;
const MAX_PRS = 200;

interface Persisted {
  v: 1;
  intake: Record<string, true>;
  cards: Record<string, CardMeta>;
  gone: string[];
  prs: Record<string, string>;
}

const issueKey = (repo: string, number: number): string => `${repo}#${number}`;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function readMeta(value: unknown): CardMeta | null {
  if (!isRecord(value)) return null;
  const { repo, number, labels, author, updatedAt, closed, edited } = value;
  if (!isRepoSlug(repo) || typeof number !== 'number' || !Number.isInteger(number)) return null;
  if (!Array.isArray(labels) || !labels.every((l) => typeof l === 'string')) return null;
  if (typeof author !== 'string' || typeof updatedAt !== 'string') return null;
  return {
    repo,
    number,
    labels: labels as string[],
    author,
    updatedAt,
    closed: closed === true,
    edited: edited === true,
  };
}

function parse(raw: string | null): Persisted {
  const empty: Persisted = { v: 1, intake: {}, cards: {}, gone: [], prs: {} };
  if (!raw) return empty;
  try {
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data)) return empty;
    const out = empty;
    if (isRecord(data['intake'])) {
      for (const [id, on] of Object.entries(data['intake'])) if (on === true) out.intake[id] = true;
    }
    if (isRecord(data['cards'])) {
      for (const [id, value] of Object.entries(data['cards']).slice(0, MAX_CARDS)) {
        const meta = readMeta(value);
        if (meta) out.cards[id] = meta;
      }
    }
    if (Array.isArray(data['gone'])) {
      out.gone = data['gone'].filter((k): k is string => typeof k === 'string').slice(-MAX_GONE);
    }
    if (isRecord(data['prs'])) {
      for (const [id, url] of Object.entries(data['prs']).slice(0, MAX_PRS)) {
        if (isOpenableGithubUrl(url)) out.prs[id] = url;
      }
    }
    return out;
  } catch {
    return empty;
  }
}

export class GithubStore {
  private data: Persisted;
  private byIssue = new Map<string, string>();
  private depth = 0;
  private dirty = false;

  // `db` may be null (the database did not open): the store then lives in memory only.
  constructor(private readonly db: Db | null) {
    let raw: string | null = null;
    try {
      raw = db ? getSetting(db, GITHUB_STATE_KEY) : null;
    } catch (error) {
      logError('could not read the GitHub state:', error);
    }
    this.data = parse(raw);
    this.reindex();
  }

  private reindex(): void {
    this.byIssue = new Map(
      Object.entries(this.data.cards).map(([taskId, m]) => [issueKey(m.repo, m.number), taskId]),
    );
  }

  /** Several changes, one write */
  batch(work: () => void): void {
    this.depth += 1;
    try {
      work();
    } finally {
      this.depth -= 1;
      if (this.depth === 0 && this.dirty) this.save();
    }
  }

  private changed(): void {
    this.dirty = true;
    if (this.depth === 0) this.save();
  }

  private save(): void {
    this.dirty = false;
    if (!this.db) return;
    try {
      setSetting(this.db, GITHUB_STATE_KEY, JSON.stringify(this.data));
    } catch (error) {
      logError('could not save the GitHub state:', error);
    }
  }

  intakeOn(roomId: string): boolean {
    return this.data.intake[roomId] === true;
  }

  setIntake(roomId: string, on: boolean): void {
    if (this.intakeOn(roomId) === on) return;
    if (on) this.data.intake[roomId] = true;
    else delete this.data.intake[roomId];
    this.changed();
  }

  card(taskId: string): CardMeta | undefined {
    return this.data.cards[taskId];
  }

  view(taskId: string): TaskGithub | undefined {
    const m = this.data.cards[taskId];
    return m
      ? {
          repo: m.repo,
          number: m.number,
          url: issueUrl(m.repo, m.number),
          labels: m.labels,
          author: m.author,
          closed: m.closed,
        }
      : undefined;
  }

  markEdited(taskId: string): void {
    const m = this.data.cards[taskId];
    if (!m || m.edited) return;
    this.data.cards[taskId] = { ...m, edited: true };
    this.changed();
  }

  cardFor(repo: string, number: number): { taskId: string; meta: CardMeta } | undefined {
    const taskId = this.byIssue.get(issueKey(repo, number));
    const meta = taskId ? this.data.cards[taskId] : undefined;
    return taskId && meta ? { taskId, meta } : undefined;
  }

  cardsOf(repo: string): { taskId: string; meta: CardMeta }[] {
    return Object.entries(this.data.cards)
      .filter(([, m]) => m.repo === repo)
      .map(([taskId, meta]) => ({ taskId, meta }));
  }

  putCard(taskId: string, meta: CardMeta): void {
    this.data.cards[taskId] = meta;
    this.byIssue.set(issueKey(meta.repo, meta.number), taskId);
    this.changed();
  }

  dismiss(taskId: string): void {
    const meta = this.data.cards[taskId];
    if (!meta) return;
    delete this.data.cards[taskId];
    this.byIssue.delete(issueKey(meta.repo, meta.number));
    const key = issueKey(meta.repo, meta.number);
    if (!this.data.gone.includes(key)) this.data.gone.push(key);
    if (this.data.gone.length > MAX_GONE) this.data.gone = this.data.gone.slice(-MAX_GONE);
    this.changed();
  }

  isDismissed(repo: string, number: number): boolean {
    return this.data.gone.includes(issueKey(repo, number));
  }

  dismissedNumbers(repo: string): Set<number> {
    const out = new Set<number>();
    const prefix = `${repo}#`;
    for (const key of this.data.gone) {
      if (key.startsWith(prefix)) out.add(Number(key.slice(prefix.length)));
    }
    return out;
  }

  prFor(reviewId: string): string | null {
    return this.data.prs[reviewId] ?? null;
  }

  setPr(reviewId: string, url: string): void {
    this.data.prs[reviewId] = url;
    const ids = Object.keys(this.data.prs);
    for (const id of ids.slice(0, Math.max(0, ids.length - MAX_PRS))) delete this.data.prs[id];
    this.changed();
  }
}
