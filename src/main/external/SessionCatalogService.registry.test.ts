// "Is it open?" for Continue in Crew, with Claude Code's own list of running sessions behind it

import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import { createAgentState } from '@shared/agentReducer';
import { STILL_OPEN_WARNING } from '@shared/sessionCatalog';
import type { SessionHolder } from '@shared/sessionHandoff';
import { SessionCatalogService, type ResumeHost } from './SessionCatalogService';
import { encodeProjectDir } from './transcriptPath';

const j = (o: unknown) => JSON.stringify(o);
const HOUR = 60 * 60_000;
const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);
let base: string;
let projects: string;
let shop: string;

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'crew-catreg-')));
  projects = join(base, 'claude', 'projects');
  shop = join(base, 'work', 'shop');
  mkdirSync(shop, { recursive: true });
  mkdirSync(projects, { recursive: true });
  const dir = join(projects, encodeProjectDir(shop));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 's1.jsonl');
  writeFileSync(
    file,
    [
      j({
        type: 'user',
        cwd: shop,
        entrypoint: 'claude-desktop',
        message: { role: 'user', content: 'Add a cart' },
      }),
      j({ type: 'custom-title', customTitle: 'Checkout rewrite' }),
    ].join('\n') + '\n',
  );
  const t = new Date(NOW - 5 * HOUR); // quiet for five hours
  utimesSync(file, t, t);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const host: ResumeHost = {
  findAgentBySession: () => null,
  createResumedAgent: (raw) => ({
    ok: true,
    agent: createAgentState({ ...(raw as object), id: 'new-1' } as unknown as AgentConfig),
  }),
  list: () => [],
};

function service(holder: SessionHolder | null) {
  return new SessionCatalogService({
    roots: {
      claudeProjects: projects,
      codexHome: join(base, 'codex'),
      geminiHome: join(base, 'home'),
    },
    getMode: () => 'ask',
    hooksInstalled: () => false,
    getRoomFolders: () => [],
    isOwnSession: () => false,
    exclude: () => false,
    ...(holder ? { holderOf: () => holder } : {}),
    now: () => NOW,
  });
}
const refOf = () => ({ engine: 'claude-cli', sessionId: 's1', folder: shop });
const req = () => ({ ref: refOf() });

describe('Continue in Crew with the registry', () => {
  it('refuses a session Claude holds even though its file has been quiet for hours', async () => {
    const refused = await service({ state: 'live', status: 'idle', pid: 5 }).continueSession(
      host,
      req(),
    );
    expect(refused).toEqual({
      ok: false,
      error: STILL_OPEN_WARNING,
      activeElsewhere: true,
      canFork: true,
    });
    const status = await service({ state: 'live', status: 'idle', pid: 5 }).continueStatus(
      host,
      refOf(),
    );
    expect(status).toMatchObject({ found: true, open: true, canFork: true });
  });

  it('still offers a copy, and a copy goes ahead', async () => {
    const done = await service({ state: 'live', status: 'busy', pid: 5 }).continueSession(host, {
      ...req(),
      fork: true,
    });
    expect(done.ok).toBe(true);
  });

  it('continues a session nobody holds that has been quiet', async () => {
    const done = await service({ state: 'free' }).continueSession(host, req());
    expect(done.ok).toBe(true);
  });

  it('falls back to the file time when the registry cannot be read (a quiet session is continued)', async () => {
    const done = await service({ state: 'unknown' }).continueSession(host, req());
    expect(done.ok).toBe(true);
  });

  it('works as before with no registry at all', async () => {
    expect((await service(null).continueSession(host, req())).ok).toBe(true);
  });
});
