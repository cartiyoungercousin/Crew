import {
  GITHUB_ISSUE_LABELLED,
  MAX_ISSUE_LABELS,
  MAX_LABEL_LENGTH,
  cleanGithubText,
  cleanGithubTitle,
  cutText,
  type GithubFact,
  type GithubIssueInfo,
  type RepoSlug,
} from '@shared/github';
import { MAX_TASK_BODY, MAX_TASK_TITLE } from '@shared/tasks';

export const ISSUE_LIST_LIMIT = 50;

export interface CardMeta {
  repo: RepoSlug;
  number: number;
  labels: string[];
  author: string;
  updatedAt: string;
  closed: boolean;
  edited: boolean;
}

const asRecord = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function parseLabels(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const item of value) {
    const name = typeof item === 'string' ? item : asRecord(item)?.['name'];
    if (typeof name !== 'string') continue;
    const clean = cleanGithubTitle(name).slice(0, MAX_LABEL_LENGTH);
    if (clean !== '' && !names.includes(clean)) names.push(clean);
    if (names.length >= MAX_ISSUE_LABELS) break;
  }
  return names;
}

/** One issue from gh's JSON, or null when it is not usable. The `url` field is ignored on purpose. */
export function parseIssue(value: unknown): GithubIssueInfo | null {
  const raw = asRecord(value);
  if (!raw) return null;
  const number = raw['number'];
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1 || number > 999_999_999)
    return null;
  const title = typeof raw['title'] === 'string' ? cleanGithubTitle(raw['title']) : '';
  const bodyText = typeof raw['body'] === 'string' ? cleanGithubText(raw['body']).trim() : '';
  const login = asRecord(raw['author'])?.['login'];
  const updatedAt = raw['updatedAt'];
  return {
    number,
    title: cutText(title !== '' ? title : `Issue #${number}`, MAX_TASK_TITLE),
    body: cutText(bodyText, MAX_TASK_BODY),
    labels: parseLabels(raw['labels']),
    author:
      typeof login === 'string' && /^[A-Za-z0-9_\-[\]]{1,60}$/.test(login) ? login : 'unknown',
    updatedAt: typeof updatedAt === 'string' ? updatedAt.slice(0, 40) : '',
  };
}

export function parseIssueList(stdout: string): GithubIssueInfo[] | null {
  let data: unknown;
  try {
    data = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const seen = new Set<number>();
  const issues: GithubIssueInfo[] = [];
  for (const item of data.slice(0, ISSUE_LIST_LIMIT * 2)) {
    const issue = parseIssue(item);
    if (!issue || seen.has(issue.number)) continue;
    seen.add(issue.number);
    issues.push(issue);
  }
  return issues;
}

/** The `gh issue list` arguments for a repo. One place, so the tests can pin them. */
export function issueListArgs(repo: RepoSlug): string[] {
  return [
    'issue',
    'list',
    '--repo',
    repo,
    '--state',
    'open',
    '--limit',
    String(ISSUE_LIST_LIMIT),
    '--json',
    'number,title,body,labels,url,author,updatedAt',
  ];
}

export interface KnownCard {
  taskId: string;
  meta: CardMeta;
  task: { status: 'inbox' | 'assigned' | 'done'; title: string; body: string } | null;
}

export interface SyncInput {
  repo: RepoSlug;
  issues: readonly GithubIssueInfo[];
  known: ReadonlyMap<number, KnownCard>;
  // Issue numbers whose card the user deleted.
  dismissed: ReadonlySet<number>;
  capacity: number;
}

export interface SyncCreate {
  issue: GithubIssueInfo;
}

export interface SyncUpdate {
  taskId: string;
  text: { title: string; body: string } | null;
  meta: CardMeta;
}

export interface SyncPlan {
  creates: SyncCreate[];
  updates: SyncUpdate[];
  // Cards whose issue is no longer open.
  closes: { taskId: string; meta: CardMeta }[];
  facts: GithubFact[];
  /** Issues left out because the inbox is full */
  skippedFull: number;
}

export function metaFromIssue(repo: RepoSlug, issue: GithubIssueInfo): CardMeta {
  return {
    repo,
    number: issue.number,
    labels: issue.labels,
    author: issue.author,
    updatedAt: issue.updatedAt,
    closed: false,
    edited: false,
  };
}

const sameMeta = (a: CardMeta, b: CardMeta): boolean =>
  a.author === b.author &&
  a.updatedAt === b.updatedAt &&
  a.closed === b.closed &&
  a.edited === b.edited &&
  a.labels.length === b.labels.length &&
  a.labels.every((l, i) => l === b.labels[i]);

export function planSync(input: SyncInput): SyncPlan {
  const plan: SyncPlan = { creates: [], updates: [], closes: [], facts: [], skippedFull: 0 };
  const { repo } = input;
  let room = input.capacity;
  const fact = (number: number, label: string) =>
    plan.facts.push({ type: GITHUB_ISSUE_LABELLED, repo, number, label });

  const open = new Set<number>();
  for (const issue of input.issues) {
    open.add(issue.number);
    if (input.dismissed.has(issue.number)) continue;
    const known = input.known.get(issue.number);

    if (!known) {
      if (room <= 0) {
        plan.skippedFull += 1;
        continue;
      }
      room -= 1;
      plan.creates.push({ issue });
      for (const label of issue.labels) fact(issue.number, label);
      continue;
    }
    if (known.task === null) continue; // the card row is gone: do not bring it back

    const next: CardMeta = {
      ...known.meta,
      labels: issue.labels,
      author: issue.author,
      updatedAt: issue.updatedAt,
      closed: false,
    };
    for (const label of issue.labels) {
      if (!known.meta.labels.includes(label)) fact(issue.number, label);
    }
    const owned = known.task.status !== 'inbox' || known.meta.edited;
    const changed = issue.updatedAt !== known.meta.updatedAt;
    const textDiffers = known.task.title !== issue.title || known.task.body !== issue.body;
    const text = changed && !owned && textDiffers ? { title: issue.title, body: issue.body } : null;
    if (text !== null || !sameMeta(known.meta, next)) {
      plan.updates.push({ taskId: known.taskId, text, meta: next });
    }
  }

  if (input.issues.length < ISSUE_LIST_LIMIT) {
    for (const [number, known] of input.known) {
      if (open.has(number) || known.meta.closed || known.task === null) continue;
      plan.closes.push({ taskId: known.taskId, meta: { ...known.meta, closed: true } });
    }
  }
  return plan;
}
