import { describe, expect, it } from 'vitest';
import { COLLISION_WINDOW_MS, CollisionDetector, relativeInside } from './collisions';

const W = 'C:\\Work\\app.crew\\a'; // agent A's worktree
const X = 'C:\\Work\\app.crew\\b'; // agent B's worktree
const REPO = 'C:\\Work\\app';

const write = (
  agentId: string,
  path: string,
  ts: number,
  extra: { workspaceRoot?: string; worktreeOf?: string; worktreeRoot?: string } = {},
) => ({ agentId, workspaceRoot: extra.workspaceRoot ?? 'C:\\Work\\app', path, ts, ...extra });

describe('same absolute path', () => {
  it('reports two agents writing the same file, once', () => {
    const d = new CollisionDetector({ platform: 'win32' });
    expect(d.record(write('a', 'C:\\Work\\app\\src\\x.ts', 1000))).toEqual([]);
    const found = d.record(write('b', 'c:/work/app/src/./x.ts', 2000)); // another spelling
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      file: 'c:/work/app/src/./x.ts',
      agents: ['a', 'b'],
      firstTs: 1000,
      lastTs: 2000,
    });
    expect(d.active()).toEqual(found);
  });

  it('ignores one agent writing a file many times, and different files', () => {
    const d = new CollisionDetector();
    expect(d.record(write('a', '/w/x.ts', 1))).toEqual([]);
    expect(d.record(write('a', '/w/x.ts', 2))).toEqual([]);
    expect(d.record(write('b', '/w/y.ts', 3))).toEqual([]);
    expect(d.active()).toEqual([]);
  });

  it('is case sensitive on posix and case insensitive on Windows', () => {
    const posix = new CollisionDetector({ platform: 'posix' });
    posix.record(write('a', '/w/X.ts', 1));
    expect(posix.record(write('b', '/w/x.ts', 2))).toEqual([]);
    const win = new CollisionDetector({ platform: 'win32' });
    win.record(write('a', 'C:\\w\\X.ts', 1));
    expect(win.record(write('b', 'c:\\W\\x.TS', 2))).toHaveLength(1);
  });
});

describe('the same repo-relative path in different worktrees', () => {
  const inA = (path: string, ts: number) =>
    write('a', `${W}\\${path}`, ts, { workspaceRoot: W, worktreeOf: REPO });
  const inB = (path: string, ts: number) =>
    write('b', `${X}\\${path}`, ts, { workspaceRoot: X, worktreeOf: REPO });

  it('collides on src/x.ts even though the absolute paths differ', () => {
    const d = new CollisionDetector({ platform: 'win32' });
    expect(d.record(inA('src\\x.ts', 1000))).toEqual([]);
    const found = d.record(inB('src/x.ts', 2000));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      file: 'src/x.ts',
      agents: ['a', 'b'],
      firstTs: 1000,
      lastTs: 2000,
    });
  });

  it('does not collide on different relative paths or on different repos', () => {
    const d = new CollisionDetector({ platform: 'win32' });
    d.record(inA('src/x.ts', 1));
    expect(d.record(inB('src/y.ts', 2))).toEqual([]);
    const other = write('b', `${X}\\src\\x.ts`, 3, {
      workspaceRoot: X,
      worktreeOf: 'C:\\Work\\other-repo',
    });
    expect(d.record(other)).toEqual([]);
  });

  it('does not match a worktree against a plain folder by relative path', () => {
    const d = new CollisionDetector({ platform: 'win32' });
    d.record(inA('src/x.ts', 1));
    expect(
      d.record(write('c', 'C:\\Elsewhere\\src\\x.ts', 2, { workspaceRoot: 'C:\\Elsewhere' })),
    ).toEqual([]);
  });

  it('uses the worktree root (not the workspace) for monorepo subfolders', () => {
    const d = new CollisionDetector({ platform: 'win32' });
    // A works in <wt>/packages/web, B in <wt>/packages/api: "index.ts" in each is a different file
    d.record(
      write('a', `${W}\\packages\\web\\index.ts`, 1, {
        workspaceRoot: `${W}\\packages\\web`,
        worktreeRoot: W,
        worktreeOf: REPO,
      }),
    );
    expect(
      d.record(
        write('b', `${X}\\packages\\api\\index.ts`, 2, {
          workspaceRoot: `${X}\\packages\\api`,
          worktreeRoot: X,
          worktreeOf: REPO,
        }),
      ),
    ).toEqual([]);
    // ... but packages/web/index.ts in both is the same file
    expect(
      d.record(
        write('b', `${X}\\packages\\web\\index.ts`, 3, {
          workspaceRoot: `${X}\\packages\\api`,
          worktreeRoot: X,
          worktreeOf: REPO,
        }),
      ),
    ).toHaveLength(1);
  });

  it('a file outside the worktree falls back to its absolute path', () => {
    const d = new CollisionDetector({ platform: 'win32' });
    const shared = 'C:\\Shared\\notes.md';
    d.record(write('a', shared, 1, { workspaceRoot: W, worktreeOf: REPO }));
    const found = d.record(write('b', shared, 2, { workspaceRoot: X, worktreeOf: REPO }));
    expect(found).toHaveLength(1);
    expect(found[0]?.file).toBe('C:/Shared/notes.md');
  });

  it('one pair and one write give one collision, even when both the relative and absolute forms match', () => {
    const d = new CollisionDetector({ platform: 'win32' });
    // two agents sharing ONE worktree: relative and absolute keys both match
    const a = write('a', `${W}\\x.ts`, 1, { workspaceRoot: W, worktreeOf: REPO });
    const b = write('b', `${W}\\x.ts`, 2, { workspaceRoot: W, worktreeOf: REPO });
    d.record(a);
    expect(d.record(b)).toHaveLength(1);
    expect(d.active()).toHaveLength(1);
  });
});

describe('debouncing and resolution', () => {
  const setup = () => {
    const d = new CollisionDetector();
    d.record(write('a', '/w/x.ts', 1000));
    const [collision] = d.record(write('b', '/w/x.ts', 2000));
    return { d, collision: collision! };
  };

  it('reports a collision once, however many writes follow', () => {
    const { d, collision } = setup();
    for (let i = 0; i < 20; i++) {
      expect(d.record(write(i % 2 ? 'a' : 'b', '/w/x.ts', 3000 + i))).toEqual([]);
    }
    const [now] = d.active();
    expect(now?.id).toBe(collision.id);
    expect(now?.lastTs).toBe(3019); // still tracks how long it goes on
    expect(now?.firstTs).toBe(1000);
  });

  it('dismiss silences it, also while the agents keep writing', () => {
    const { d, collision } = setup();
    expect(d.dismiss(collision.id)).toBe(true);
    expect(d.dismiss(collision.id)).toBe(false);
    expect(d.active()).toEqual([]);
    expect(d.record(write('a', '/w/x.ts', 3000))).toEqual([]);
    expect(d.record(write('b', '/w/x.ts', 4000))).toEqual([]);
    expect(d.active()).toEqual([]);
  });

  it('a dismissed collision can be reported again after a quiet period', () => {
    const { d, collision } = setup();
    d.dismiss(collision.id);
    const later = 2000 + COLLISION_WINDOW_MS + 1;
    expect(d.record(write('a', '/w/x.ts', later))).toEqual([]);
    expect(d.record(write('b', '/w/x.ts', later + 10))).toHaveLength(1);
  });

  it('resolve forgets it AND the remembered writes: a new report needs fresh writes from both', () => {
    const { d, collision } = setup();
    expect(d.resolve(collision.id)).toBe(true);
    expect(d.active()).toEqual([]);
    expect(d.record(write('a', '/w/x.ts', 3000))).toEqual([]); // b's old write is forgotten
    expect(d.record(write('b', '/w/x.ts', 3100))).toHaveLength(1);
    expect(d.resolve('nope')).toBe(false);
  });

  it('a collision goes away when both agents have been quiet for the whole window', () => {
    const { d } = setup();
    expect(d.active(2000 + COLLISION_WINDOW_MS - 1)).toHaveLength(1);
    expect(d.active(2000 + COLLISION_WINDOW_MS + 1)).toEqual([]);
  });

  it('writes further apart than the window do not collide', () => {
    const d = new CollisionDetector({ windowMs: 1000 });
    d.record(write('a', '/w/x.ts', 0));
    expect(d.record(write('b', '/w/x.ts', 1001))).toEqual([]);
  });

  it('three agents on one file give a collision per pair', () => {
    const d = new CollisionDetector();
    d.record(write('a', '/w/x.ts', 1));
    expect(d.record(write('b', '/w/x.ts', 2))).toHaveLength(1);
    const found = d.record(write('c', '/w/x.ts', 3));
    expect(found.map((c) => c.agents.slice().sort().join('+')).sort()).toEqual(['a+c', 'b+c']);
    expect(d.active()).toHaveLength(3);
  });

  it('forgetting an agent removes its collisions and writes', () => {
    const { d } = setup();
    expect(d.forgetAgent('b')).toBe(true);
    expect(d.active()).toEqual([]);
    // b's own old writes are gone; a's write is still remembered, so a fresh write by b collides
    // again
    expect(d.record(write('b', '/w/x.ts', 5000))).toHaveLength(1);
    expect(d.forgetAgent('nobody')).toBe(false);
  });

  it('get returns only active collisions', () => {
    const { d, collision } = setup();
    expect(d.get(collision.id)).toBeDefined();
    d.dismiss(collision.id);
    expect(d.get(collision.id)).toBeUndefined();
  });
});

describe('relativeInside', () => {
  it('keeps the original spelling of the tail', () => {
    expect(relativeInside('C:\\Wt\\a', 'c:\\wt\\a\\Src\\X.ts', 'win32')).toBe('Src/X.ts');
    expect(relativeInside('/wt/a/', '/wt/a/src/x.ts', 'posix')).toBe('src/x.ts');
  });
  it('is null outside the root, for the root itself and for look-alike prefixes', () => {
    expect(relativeInside('/wt/a', '/wt/ab/x.ts', 'posix')).toBeNull();
    expect(relativeInside('/wt/a', '/wt/a', 'posix')).toBeNull();
    expect(relativeInside('/wt/a', '/other/x.ts', 'posix')).toBeNull();
    expect(relativeInside('/wt/a', '/wt/a/../b/x.ts', 'posix')).toBeNull();
  });
});
