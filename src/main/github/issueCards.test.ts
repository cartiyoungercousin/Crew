import { describe, expect, it } from 'vitest';
import type { GithubIssueInfo } from '@shared/github';
import {
  ISSUE_LIST_LIMIT,
  issueListArgs,
  metaFromIssue,
  parseIssue,
  parseIssueList,
  planSync,
  type CardMeta,
  type KnownCard,
} from './issueCards';

const info = (number: number, over: Partial<GithubIssueInfo> = {}): GithubIssueInfo => ({
  number,
  title: `Issue ${number}`,
  body: `Body ${number}`,
  labels: [],
  author: 'someone',
  updatedAt: '2026-11-17T10:00:00Z',
  ...over,
});

const REPO = 'acme/widgets';

function known(
  issue: GithubIssueInfo,
  over: {
    meta?: Partial<CardMeta>;
    status?: 'inbox' | 'assigned' | 'done';
    task?: KnownCard['task'];
  } = {},
): KnownCard {
  return {
    taskId: `t${issue.number}`,
    meta: { ...metaFromIssue(REPO, issue), ...over.meta },
    task:
      over.task === undefined
        ? { status: over.status ?? 'inbox', title: issue.title, body: issue.body }
        : over.task,
  };
}

const plan = (
  issues: GithubIssueInfo[],
  cards: KnownCard[] = [],
  extra: { dismissed?: number[]; capacity?: number } = {},
) =>
  planSync({
    repo: REPO,
    issues,
    known: new Map(cards.map((c) => [c.meta.number, c])),
    dismissed: new Set(extra.dismissed ?? []),
    capacity: extra.capacity ?? 500,
  });

describe('the gh command', () => {
  it('is exactly gh issue list for that repo, open, 50, with the json fields', () => {
    expect(issueListArgs(REPO)).toEqual([
      'issue',
      'list',
      '--repo',
      'acme/widgets',
      '--state',
      'open',
      '--limit',
      '50',
      '--json',
      'number,title,body,labels,url,author,updatedAt',
    ]);
  });
});

describe('parsing what gh printed', () => {
  it('turns gh json into clean issues and builds nothing from the url field', () => {
    const issues = parseIssueList(
      JSON.stringify([
        {
          number: 7,
          title: '  Crash\non start ‮ ',
          body: 'line one\r\nline two\u0000',
          labels: [{ name: 'bug' }, { name: 'bug' }, { name: '  ui  ' }, 'plain', 5, {}],
          url: 'https://evil.example/phish',
          author: { login: 'octo-cat' },
          updatedAt: '2026-11-17T10:00:00Z',
        },
      ]),
    );
    expect(issues).toEqual([
      {
        number: 7,
        title: 'Crash on start',
        body: 'line one\nline two',
        labels: ['bug', 'ui', 'plain'],
        author: 'octo-cat',
        updatedAt: '2026-11-17T10:00:00Z',
      },
    ]);
    expect(JSON.stringify(issues)).not.toContain('evil.example');
  });

  it('skips what is not an issue, de-duplicates numbers, survives garbage', () => {
    expect(parseIssueList('not json')).toBeNull();
    expect(parseIssueList('{"a":1}')).toBeNull();
    expect(parseIssueList('[]')).toEqual([]);
    const list = parseIssueList(
      JSON.stringify([
        { number: 1, title: 'a' },
        { number: 1, title: 'again' },
        { number: 'x' },
        { number: -3 },
        { number: 1.5 },
        null,
        'text',
        { number: 2, title: '', author: null },
      ]),
    )!;
    expect(list.map((i) => i.number)).toEqual([1, 2]);
    expect(list[1]).toMatchObject({ title: 'Issue #2', author: 'unknown', labels: [], body: '' });
  });

  it('limits the sizes of what it keeps', () => {
    const issue = parseIssue({
      number: 1,
      title: 't'.repeat(500),
      body: 'b'.repeat(50_000),
      labels: Array.from({ length: 40 }, (_, i) => ({ name: `l${i}` })),
      author: { login: 'a'.repeat(200) },
    })!;
    expect(issue.title.length).toBe(200);
    expect(issue.body.length).toBe(20_000);
    expect(issue.labels).toHaveLength(20);
    expect(issue.author).toBe('unknown');
  });
});

describe('planning a sync', () => {
  it('a new issue becomes a card, with a labelled fact per label', () => {
    const p = plan([info(1, { labels: ['bug', 'ui'] })]);
    expect(p.creates.map((c) => c.issue.number)).toEqual([1]);
    expect(p.facts).toEqual([
      { type: 'github_issue_labelled', repo: REPO, number: 1, label: 'bug' },
      { type: 'github_issue_labelled', repo: REPO, number: 1, label: 'ui' },
    ]);
    expect(p.updates).toEqual([]);
    expect(p.closes).toEqual([]);
  });

  it('the same issue again changes nothing (deduplicated by repo and number)', () => {
    const a = info(1, { labels: ['bug'] });
    const p = plan([a], [known(a)]);
    expect(p).toEqual({ creates: [], updates: [], closes: [], facts: [], skippedFull: 0 });
  });

  it('an updated issue updates the card text', () => {
    const before = info(1);
    const after = info(1, {
      title: 'New title',
      body: 'New body',
      updatedAt: '2026-11-18T08:00:00Z',
    });
    const p = plan([after], [known(before)]);
    expect(p.creates).toEqual([]);
    expect(p.updates).toHaveLength(1);
    expect(p.updates[0]!.text).toEqual({ title: 'New title', body: 'New body' });
    expect(p.updates[0]!.meta.updatedAt).toBe('2026-11-18T08:00:00Z');
  });

  it('an assigned, finished or hand-edited card keeps its text; labels still follow', () => {
    const before = info(1);
    const after = info(1, {
      title: 'New title',
      body: 'New body',
      labels: ['urgent'],
      updatedAt: '2026-11-18T08:00:00Z',
    });
    for (const card of [
      known(before, { status: 'assigned' }),
      known(before, { status: 'done' }),
      known(before, { meta: { edited: true } }),
    ]) {
      const p = plan([after], [card]);
      expect(p.updates).toHaveLength(1);
      expect(p.updates[0]!.text).toBeNull();
      expect(p.updates[0]!.meta.labels).toEqual(['urgent']);
      expect(p.updates[0]!.meta.edited).toBe(card.meta.edited);
      expect(p.facts.map((f) => f.label)).toEqual(['urgent']);
    }
  });

  it('only a label that was not there before is a fact', () => {
    const before = info(1, { labels: ['bug'] });
    const after = info(1, { labels: ['bug', 'needs-info'], updatedAt: '2026-11-18T08:00:00Z' });
    const p = plan([after], [known(before)]);
    expect(p.facts.map((f) => f.label)).toEqual(['needs-info']);
  });

  it('a card the owner deleted does not come back', () => {
    const p = plan([info(1), info(2)], [], { dismissed: [1] });
    expect(p.creates.map((c) => c.issue.number)).toEqual([2]);
    expect(p.facts).toEqual([]);
  });

  it('a card whose row is gone is not recreated either', () => {
    const a = info(1);
    const p = plan([a], [known(a, { task: null })]);
    expect(p.creates).toEqual([]);
    expect(p.updates).toEqual([]);
  });

  it('an issue that is no longer open marks its card closed, never deletes it', () => {
    const a = info(1);
    const b = info(2);
    const p = plan([b], [known(a), known(b)]);
    expect(p.closes).toEqual([{ taskId: 't1', meta: { ...metaFromIssue(REPO, a), closed: true } }]);
    expect(p.creates).toEqual([]);
    // already closed: nothing more to do
    const again = plan([b], [known(a, { meta: { closed: true } }), known(b)]);
    expect(again.closes).toEqual([]);
  });

  it('a reopened issue clears the closed mark', () => {
    const a = info(1);
    const p = plan([a], [known(a, { meta: { closed: true } })]);
    expect(p.updates).toHaveLength(1);
    expect(p.updates[0]!.meta.closed).toBe(false);
  });

  it('a full page of 50 cannot tell closed from "not on this page": nothing is closed', () => {
    const page = Array.from({ length: ISSUE_LIST_LIMIT }, (_, i) => info(i + 1));
    const old = info(999);
    const p = plan(page, [known(old)]);
    expect(p.closes).toEqual([]);
    expect(p.creates).toHaveLength(ISSUE_LIST_LIMIT);
  });

  it('stops creating when the inbox is full and says how many were left out', () => {
    const p = plan([info(1), info(2), info(3)], [], { capacity: 2 });
    expect(p.creates.map((c) => c.issue.number)).toEqual([1, 2]);
    expect(p.skippedFull).toBe(1);
  });
});
