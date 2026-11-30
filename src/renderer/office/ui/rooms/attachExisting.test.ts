import { describe, expect, it } from 'vitest';
import type { AgentState } from '@shared/agent';
import type { ExternalDiscoverySummary } from '@shared/external';
import { attachCard, attachHint, namesLine, transcriptOnlyIn } from './attachExisting';

const room = { id: 'r1', folder: 'C:\\Users\\me\\projects\\shop' };
const summary = (over: Partial<ExternalDiscoverySummary> = {}): ExternalDiscoverySummary => ({
  mode: 'ask',
  hooksInstalled: false,
  folders: [{ folder: room.folder, count: 3, hooked: 0, names: ['Checkout', 'Fix tests', 'Docs'] }],
  ...over,
});
const agent = (id: string, seen: 'hook' | 'transcript', cwd = room.folder): AgentState =>
  ({
    config: {
      id,
      adapter: 'external',
      roomId: null,
      workspacePath: cwd,
      external: { sessionId: id, cwd, seen },
    },
  }) as unknown as AgentState;

describe('the "sessions found" card', () => {
  it('says how many were found in the folder, names a few, and says hooks are a second step', () => {
    const card = attachCard(summary(), room, []);
    expect(card).toMatchObject({
      title: '3 Claude Code sessions found in shop',
      names: 'Checkout, Fix tests and Docs',
      needsHooks: true,
    });
    expect(card?.body).toMatch(/read-only/);
    expect(card?.body).toMatch(/exact change/);
  });

  it('is singular for one, and does not mention hooks when they are installed', () => {
    const one = attachCard(
      summary({
        hooksInstalled: true,
        folders: [{ folder: room.folder, count: 1, hooked: 0, names: ['Only one'] }],
      }),
      room,
      [],
    );
    expect(one?.title).toBe('1 Claude Code session found in shop');
    expect(one?.needsHooks).toBe(false);
    expect(one?.body).not.toMatch(/hooks/);
  });

  it('counts only the sessions that are not characters yet; nothing new = no card', () => {
    const some = attachCard(
      summary({ folders: [{ folder: room.folder, count: 3, hooked: 2, names: ['a'] }] }),
      room,
      [],
    );
    expect(some?.title).toBe('1 Claude Code session found in shop');
    expect(
      attachCard(
        summary({ folders: [{ folder: room.folder, count: 2, hooked: 2, names: [] }] }),
        room,
        [],
      ),
    ).toBeNull();
  });

  it('is not shown when the mode is on or off, with no room, for another folder, or after Not now', () => {
    expect(attachCard(summary({ mode: 'on' }), room, [])).toBeNull();
    expect(attachCard(summary({ mode: 'off' }), room, [])).toBeNull();
    expect(attachCard(summary(), null, [])).toBeNull();
    expect(attachCard(summary(), { folder: 'C:\\other' }, [])).toBeNull();
    expect(attachCard(summary(), room, ['c:/users/me/projects/shop/'])).toBeNull(); // same folder, other spelling
    expect(attachCard(summary({ folders: [] }), room, [])).toBeNull();
  });

  it('names the rest as "N more"', () => {
    expect(namesLine(['A', 'B', 'C'], 5)).toBe('A, B, C and 2 more');
    expect(namesLine(['A'], 1)).toBe('A');
    expect(namesLine(['A', 'B'], 2)).toBe('A and B');
    expect(namesLine([], 0)).toBe('');
  });
});

describe('the quiet hint', () => {
  it('appears when sessions are shown from transcripts and the hooks are not installed', () => {
    const hint = attachHint(summary({ mode: 'on' }), [agent('a', 'transcript')]);
    expect(hint?.text).toMatch(/1 session is shown from its transcript only/);
    expect(hint?.text).toMatch(/Restart this session to answer prompts from Crew/);
  });

  it('plural, and never when hooks are installed, nothing is seen only from a transcript, or the mode is not on', () => {
    expect(
      attachHint(summary({ mode: 'on' }), [agent('a', 'transcript'), agent('b', 'transcript')])
        ?.text,
    ).toMatch(/2 sessions are shown from their transcripts only/);
    expect(
      attachHint(summary({ mode: 'on', hooksInstalled: true }), [agent('a', 'transcript')]),
    ).toBeNull();
    expect(attachHint(summary({ mode: 'on' }), [])).toBeNull();
    expect(attachHint(summary({ mode: 'ask' }), [agent('a', 'transcript')])).toBeNull();
  });

  it("picks the room's transcript-only sessions out of the crew", () => {
    const rooms = [room, { id: 'r2', folder: 'C:\\Users\\me\\projects\\other' }];
    const crew = [
      agent('a', 'transcript'),
      agent('b', 'hook'),
      agent('c', 'transcript', 'C:\\Users\\me\\projects\\other'),
      agent('d', 'transcript', 'C:\\nowhere'),
    ];
    expect(transcriptOnlyIn(crew, rooms, 'r1').map((a) => a.config.id)).toEqual(['a']);
    expect(transcriptOnlyIn(crew, rooms, 'r2').map((a) => a.config.id)).toEqual(['c']);
  });
});
