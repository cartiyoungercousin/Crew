// "Continue in Crew" carries the session's own permission mode and name

import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import { createAgentState } from '@shared/agentReducer';
import { SessionCatalogService, type ResumeHost } from './SessionCatalogService';
import { encodeProjectDir } from './transcriptPath';

const j = (o: unknown) => JSON.stringify(o);
const NOW = Date.UTC(2026, 10, 24, 12, 0, 0);
const HOUR = 3_600_000;

let base: string;
let projects: string;
let desktop: string;
let shop: string;

function transcript(id: string, ageMs: number, extra: unknown[] = []): void {
  const dir = join(projects, encodeProjectDir(shop));
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${id}.jsonl`);
  writeFileSync(
    file,
    [
      j({ type: 'user', cwd: shop, entrypoint: 'cli', message: { role: 'user', content: 'Add' } }),
      j({
        type: 'assistant',
        message: {
          role: 'assistant',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: 'ok' }],
        },
      }),
      j({ type: 'custom-title', customTitle: 'Mac crew app testing' }),
      ...extra.map((e) => j(e)),
    ].join('\n') + '\n',
  );
  const t = new Date(NOW - ageMs);
  utimesSync(file, t, t);
}

function appRecord(id: string, body: Record<string, unknown>): void {
  const dir = join(desktop, 'acct', 'org');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `local_${id}.json`), j({ cliSessionId: id, cwd: shop, ...body }));
}

function fakeHost(names: string[] = []) {
  const created: { raw: Record<string, unknown>; history: { text: string }[] }[] = [];
  const host: ResumeHost = {
    findAgentBySession: () => null,
    createResumedAgent: (raw, resume) => {
      created.push({ raw: raw as Record<string, unknown>, history: resume.history as never });
      const config = { ...(raw as object), id: 'n1', roomId: null } as unknown as AgentConfig;
      return { ok: true, agent: createAgentState(config) };
    },
    list: () =>
      names.map((name) =>
        createAgentState({ id: name, name, color: '#ffffff' } as unknown as AgentConfig),
      ),
  };
  return { host, created };
}

function service(onContinued?: (id: string) => void) {
  return new SessionCatalogService({
    roots: {
      claudeProjects: projects,
      codexHome: join(base, 'codex'),
      geminiHome: join(base, 'home'),
      desktopSessions: [desktop],
    },
    getMode: () => 'ask',
    hooksInstalled: () => false,
    getRoomFolders: () => [],
    isOwnSession: () => false,
    exclude: () => false,
    ...(onContinued ? { onContinued } : {}),
    now: () => NOW,
  });
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'crew-inherit-')));
  projects = join(base, 'claude', 'projects');
  desktop = join(base, 'claude-code-sessions');
  shop = join(base, 'work', 'shop');
  mkdirSync(shop, { recursive: true });
  mkdirSync(projects, { recursive: true });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const ref = { engine: 'claude-cli', sessionId: 's1', folder: undefined as string | undefined };
const refFor = () => ({ ...ref, folder: shop });

describe('Continue in Crew keeps what the session had', () => {
  it('a session on Auto in the Claude app stays Auto, and the chat says so', async () => {
    transcript('s1', 2 * HOUR);
    appRecord('s1', { permissionMode: 'auto' });
    const { host, created } = fakeHost();
    const done = await service().continueSession(host, { ref: refFor() });
    expect(done.ok).toBe(true);
    expect(created[0]?.raw.permissionProfile).toBe('auto');
    expect(created[0]?.history[0]?.text).toMatch(/Kept Auto from the Claude app/);
  });

  it('reads the mode from the transcript when the app has no record', async () => {
    transcript('s1', 2 * HOUR, [{ type: 'permission-mode', permissionMode: 'acceptEdits' }]);
    const { host, created } = fakeHost();
    await service().continueSession(host, { ref: refFor() });
    expect(created[0]?.raw.permissionProfile).toBe('accept_edits');
  });

  it('Bypass lands on the closest profile that is not more permissive, and says so', async () => {
    transcript('s1', 2 * HOUR);
    appRecord('s1', { permissionMode: 'bypassPermissions' });
    const { host, created } = fakeHost();
    await service().continueSession(host, { ref: refFor() });
    expect(created[0]?.raw.permissionProfile).toBe('auto');
    expect(created[0]?.history[0]?.text).toMatch(/Closest match to Bypass in the Claude app: Auto/);
  });

  it('carries the record model and effort too', async () => {
    transcript('s1', 2 * HOUR);
    appRecord('s1', { permissionMode: 'default', model: 'claude-opus-5-5', effort: 'high' });
    const { host, created } = fakeHost();
    await service().continueSession(host, { ref: refFor() });
    expect(created[0]?.raw).toMatchObject({
      permissionProfile: 'ask',
      model: 'claude-opus-5-5',
      effort: 'high',
    });
  });

  it('uses the engine default when nothing says what the mode was', async () => {
    transcript('s1', 2 * HOUR);
    const { host, created } = fakeHost();
    await service().continueSession(host, { ref: refFor() });
    expect(created[0]?.raw.permissionProfile).toBe('ask');
    expect(created[0]?.history[0]?.text).not.toMatch(/Claude app: /);
  });
});

describe('Continue in Crew names', () => {
  it('the same session keeps its title exactly, even beside an agent with that name', async () => {
    transcript('s1', 2 * HOUR);
    const { host, created } = fakeHost(['Mac crew app testing']);
    await service().continueSession(host, { ref: refFor() });
    expect(created[0]?.raw.name).toBe('Mac crew app testing');
  });

  it('a copy (the original is open) is called "<title> (Crew copy)"', async () => {
    transcript('s1', 3 * 60_000);
    const { host, created } = fakeHost(['Mac crew app testing']);
    await service().continueSession(host, { ref: refFor(), fork: true });
    expect(created[0]?.raw.name).toBe('Mac crew app testing (Crew copy)');
  });

  it('tells the outside character for the same session to go', async () => {
    transcript('s1', 2 * HOUR);
    const gone = vi.fn();
    const { host } = fakeHost();
    await service(gone).continueSession(host, { ref: refFor() });
    expect(gone).toHaveBeenCalledWith('s1');
  });
});
