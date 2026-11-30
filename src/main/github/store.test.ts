import { describe, expect, it } from 'vitest';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { getSetting, setSetting } from '../storage/agents';
import { metaFromIssue } from './issueCards';
import { GITHUB_STATE_KEY, GithubStore } from './store';

const meta = (n: number) =>
  metaFromIssue('acme/widgets', {
    number: n,
    title: 't',
    body: 'b',
    labels: ['bug'],
    author: 'a',
    updatedAt: '2026-11-17T10:00:00Z',
  });

function db() {
  const d = openBetterSqlite(':memory:');
  runMigrations(d);
  return d;
}

describe('GithubStore', () => {
  it('keeps intake switches, cards, dismissals and pull requests in one settings row', () => {
    const d = db();
    const a = new GithubStore(d);
    expect(a.intakeOn('r1')).toBe(false); // off by default
    a.setIntake('r1', true);
    a.putCard('t1', meta(1));
    a.putCard('t2', meta(2));
    a.dismiss('t2');
    a.setPr('rev1', 'https://github.com/acme/widgets/pull/9');
    a.markEdited('t1');

    const b = new GithubStore(d);
    expect(b.intakeOn('r1')).toBe(true);
    expect(b.card('t1')).toMatchObject({ number: 1, edited: true, closed: false });
    expect(b.cardFor('acme/widgets', 1)?.taskId).toBe('t1');
    expect(b.card('t2')).toBeUndefined();
    expect(b.isDismissed('acme/widgets', 2)).toBe(true);
    expect([...b.dismissedNumbers('acme/widgets')]).toEqual([2]);
    expect(b.prFor('rev1')).toBe('https://github.com/acme/widgets/pull/9');
    expect(b.view('t1')).toMatchObject({
      url: 'https://github.com/acme/widgets/issues/1',
      labels: ['bug'],
      closed: false,
    });
  });

  it('writes once for a batch', () => {
    const d = db();
    const s = new GithubStore(d);
    s.batch(() => {
      for (let i = 1; i <= 20; i++) s.putCard(`t${i}`, meta(i));
    });
    expect(Object.keys(JSON.parse(getSetting(d, GITHUB_STATE_KEY)!).cards)).toHaveLength(20);
  });

  it('a damaged or hostile row gives defaults, never an error', () => {
    const d = db();
    for (const raw of [
      'not json',
      '[]',
      '{"cards":{"t":{"repo":"../evil","number":1}},"prs":{"r":"https://evil.com/x"},"intake":{"r1":"yes"}}',
    ]) {
      setSetting(d, GITHUB_STATE_KEY, raw);
      const s = new GithubStore(d);
      expect(s.intakeOn('r1')).toBe(false);
      expect(s.card('t')).toBeUndefined();
      expect(s.prFor('r')).toBeNull();
    }
  });

  it('works without a database, in memory', () => {
    const s = new GithubStore(null);
    s.setIntake('r', true);
    expect(s.intakeOn('r')).toBe(true);
  });

  it('does not touch the real settings keys', () => {
    expect(GITHUB_STATE_KEY).toBe('github.state');
  });
});
