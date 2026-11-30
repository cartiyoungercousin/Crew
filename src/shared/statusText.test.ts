import { describe, expect, it } from 'vitest';
import type { DashGroup, DashRow } from './dashboard';
import { STATUS_TEXT_MAX, statusText } from './statusText';

const row = (patch: Partial<DashRow> = {}): DashRow =>
  ({
    name: 'Mia',
    engine: 'Claude Code',
    status: 'working',
    statusText: 'Working',
    activity: 'Editing app.ts',
    steps: null,
    timing: { stateSince: null, turnStartedAt: null, turnEndedAt: null },
    preview: 'SECRET-TOKEN-abc123 in the reply',
    filesChanged: [],
    approvals: [],
    ...patch,
  }) as DashRow;

const group = (name: string, rows: DashRow[]): DashGroup =>
  ({ id: name, name, kind: 'room', folder: null, rows, counts: {} }) as unknown as DashGroup;

describe('statusText', () => {
  const now = 10_000_000;
  it('groups by room and writes one line per agent', () => {
    const text = statusText(
      {
        groups: [
          group('Web', [
            row({ steps: { done: 3, total: 5, percent: 60 }, filesChanged: ['a', 'b'] }),
            row({
              name: 'Leo',
              status: 'waiting',
              statusText: 'Waiting for you',
              activity: 'Waiting for you',
              timing: { stateSince: now - 4 * 60_000, turnStartedAt: null, turnEndedAt: null },
              filesChanged: ['x'],
            }),
          ]),
        ],
      },
      now,
    );
    expect(text).toBe(
      [
        'Web - 2 agents',
        '- Mia (Claude Code): Working. Editing app.ts. 3/5 steps. 2 files changed.',
        '- Leo (Claude Code): Waiting for you. Waiting for 4:00. 1 file changed.',
      ].join('\n'),
    );
  });
  it('never includes reply text', () => {
    expect(statusText({ groups: [group('Web', [row()])] }, now)).not.toContain('SECRET');
  });
  it('says so when there are no agents', () => {
    expect(statusText({ groups: [] }, now)).toBe('No agents right now.');
  });
  it('caps the length', () => {
    const rows = Array.from({ length: 300 }, (_, i) => row({ name: `Agent ${i}` }));
    const text = statusText({ groups: [group('Big', rows)] }, now);
    expect(text.length).toBeLessThanOrEqual(STATUS_TEXT_MAX);
    expect(text.endsWith('(shortened)')).toBe(true);
  });
});
