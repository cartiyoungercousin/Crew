import { describe, expect, it } from 'vitest';
import { buildWrapped } from './build';
import { cardModel, type CardModel } from './card';
import {
  MAX_SHARE_TEXT,
  SHARE_SITE,
  SHARE_TARGETS,
  cleanShareText,
  isAllowedShareUrl,
  isShareTarget,
  shareText,
  shareUrl,
} from './share';
import type { WrappedTurnRow } from './types';

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
const NOW = at(25, 15);

let n = 0;
const row = (patch: Partial<WrappedTurnRow> = {}): WrappedTurnRow => {
  n += 1;
  return {
    agentId: 'scout',
    agentName: 'Scout',
    roomId: 'room-a',
    terminal: false,
    startedAt: at(24, 9),
    endedAt: at(24, 10),
    outcome: 'done',
    durationMs: 3_600_000,
    usage: { input: 1_000_000, output: 2_400_000, cacheRead: 9_000_000, cacheWrite: 0 },
    files: [`f${n}.ts`],
    approvals: 0,
    testRuns: 0,
    failedTestRuns: 0,
    ...patch,
  };
};

const model = (
  turns: WrappedTurnRow[],
  period: 'week' | 'month' | 'all' = 'week',
  options: { roomName?: string | null; hideNames?: boolean } = {},
): CardModel =>
  cardModel(
    buildWrapped(
      { turns, beansByDay: {}, achievementTimes: [], roomLevels: {}, historyFull: false },
      period,
      { now: NOW },
    ),
    { now: NOW, ...options },
  )!;

describe('the line that goes with the picture', () => {
  it('says the period, the tokens and the turns, then where Crew is', () => {
    const turns = Array.from({ length: 3 }, () => row());
    expect(shareText(model(turns))).toBe(
      `My week with my AI crew: 37.2M tokens, 3 turns. Made with Crew ${SHARE_SITE}`,
    );
  });

  it('follows the period', () => {
    expect(shareText(model([row()], 'month'))).toMatch(/^My month with my AI crew: /);
    expect(shareText(model([row()], 'all'))).toMatch(/^My time with my AI crew so far: /);
  });

  it('says "1 turn" for one turn, and leads with the turns when no token figures exist', () => {
    expect(shareText(model([row()]))).toContain('12.4M tokens, 1 turn.');
    const noTokens = model([row({ usage: undefined }), row({ usage: undefined })]);
    expect(shareText(noTokens)).toBe(
      `My week with my AI crew: 2 turns. Made with Crew ${SHARE_SITE}`,
    );
  });

  it('carries no agent name, project name, folder, path, email or user name', () => {
    const secretRoom = 'C:\\Users\\maria\\billing-secret';
    const m = model(
      [row({ agentName: 'maria@example.com', files: ['C:\\Users\\maria\\billing-secret\\a.ts'] })],
      'week',
      { roomName: secretRoom },
    );
    const text = shareText(m);
    for (const needle of ['maria', 'billing', 'secret', 'example.com', 'Users', 'C:', '\\', '@']) {
      expect(text, needle).not.toContain(needle);
    }
    // the only link-like thing in it is Crew's own address
    expect(text.match(/[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+/gi)).toEqual([SHARE_SITE]);
  });

  it('is short enough for X (280, a link counted as 23) and for the cap', () => {
    const huge = model([
      row({ usage: { input: 0, output: 400_000_000, cacheRead: 12_000_000_000, cacheWrite: 0 } }),
    ]);
    for (const m of [model([row()]), model([row()], 'all'), huge]) {
      const text = shareText(m);
      expect(text.length).toBeLessThanOrEqual(MAX_SHARE_TEXT);
      expect(text.length - SHARE_SITE.length + 23).toBeLessThanOrEqual(280);
      expect(text).not.toMatch(/[\r\n\t]/);
    }
  });
});

describe('cleaning text', () => {
  it('drops anything that is not a string, control characters and runs of spaces', () => {
    expect(cleanShareText(42)).toBe('');
    expect(cleanShareText(undefined)).toBe('');
    expect(cleanShareText('  a\n\nb\tc\u0000  d ')).toBe('a b c d');
  });

  it('cuts to the cap with three dots', () => {
    const cut = cleanShareText('x'.repeat(500));
    expect(cut).toHaveLength(MAX_SHARE_TEXT);
    expect(cut.endsWith('...')).toBe(true);
  });
});

describe('the addresses that may be opened', () => {
  it('X: the new-post page with the text, encoded', () => {
    const url = shareUrl('x', 'My week: 12.4M tokens & 86 turns. getcrew.pages.dev');
    expect(url).toBe(
      'https://x.com/intent/post?text=My%20week%3A%2012.4M%20tokens%20%26%2086%20turns.%20getcrew.pages.dev',
    );
    expect(new URL(url).searchParams.get('text')).toBe(
      'My week: 12.4M tokens & 86 turns. getcrew.pages.dev',
    );
    expect(isAllowedShareUrl(url)).toBe(true);
  });

  it('X: with no text it is the bare page', () => {
    expect(shareUrl('x', '')).toBe('https://x.com/intent/post');
    expect(isAllowedShareUrl('https://x.com/intent/post')).toBe(true);
  });

  it('LinkedIn: only the feed, never text (no supported address takes text alone)', () => {
    expect(shareUrl('linkedin', 'anything at all')).toBe('https://www.linkedin.com/feed/');
    expect(isAllowedShareUrl('https://www.linkedin.com/feed/')).toBe(true);
  });

  it('knows the two targets and nothing else', () => {
    expect([...SHARE_TARGETS]).toEqual(['x', 'linkedin']);
    expect(isShareTarget('x')).toBe(true);
    expect(isShareTarget('facebook')).toBe(false);
    expect(isShareTarget(undefined)).toBe(false);
  });

  it('every address the builder makes passes the check, whatever the text is', () => {
    for (const target of SHARE_TARGETS)
      for (const text of ['', 'plain', '&text=evil', '#frag', '../../x', 'a'.repeat(900), '%00\n'])
        expect(isAllowedShareUrl(shareUrl(target, text)), `${target}: ${text.slice(0, 12)}`).toBe(
          true,
        );
  });

  it('refuses every other address', () => {
    const refused = [
      'http://x.com/intent/post', // not https
      'https://x.com/intent/tweet',
      'https://twitter.com/intent/post',
      'https://x.com.evil.example/intent/post',
      'https://evil.example/https://x.com/intent/post',
      'https://user:pw@x.com/intent/post',
      'https://x.com:8443/intent/post',
      'https://x.com/intent/post?text=a&via=someone',
      'https://x.com/intent/post?url=https://evil.example',
      'https://x.com/intent/post#frag',
      'https://linkedin.com/feed/',
      'https://www.linkedin.com/feed/?shareActive=true&text=a',
      'https://www.linkedin.com/in/someone',
      'file:///C:/Windows/System32/calc.exe',
      'javascript:alert(1)',
      'mailto:a@example.com',
      'spotify:track:abc',
      'x.com/intent/post',
      '',
      'https://x.com/intent/post?text=' + 'a'.repeat(2000),
    ];
    for (const url of refused) expect(isAllowedShareUrl(url), url.slice(0, 60)).toBe(false);
    for (const nonsense of [null, undefined, 7, {}, ['https://x.com/intent/post']])
      expect(isAllowedShareUrl(nonsense)).toBe(false);
  });
});

describe('hiding project names', () => {
  it('shows the project on the card unless it is hidden', () => {
    const shown = model([row()], 'week', { roomName: 'Billing' });
    expect(shown.scope).toBe('Billing');
    expect(shown.summary).toContain('in Billing');
    const hidden = model([row()], 'week', { roomName: 'Billing', hideNames: true });
    expect(hidden.scope).toBeNull();
    expect(hidden.summary).not.toContain('Billing');
  });

  it('renames a terminal session (its name can be a folder) and keeps an agent the owner named', () => {
    const terminal = model([row({ terminal: true, agentName: 'my-secret-folder' })], 'week', {
      hideNames: true,
    });
    expect(terminal.topAgent?.name).toBe('Terminal session');
    expect(terminal.topAgent?.initial).toBe('T');
    expect(JSON.stringify(terminal)).not.toContain('my-secret-folder');
    const agent = model([row()], 'week', { hideNames: true });
    expect(agent.topAgent?.name).toBe('Scout');
    const visible = model([row({ terminal: true, agentName: 'my-folder' })]);
    expect(visible.topAgent?.name).toBe('my-folder');
  });
});
