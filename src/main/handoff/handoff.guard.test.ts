// Static guards for session continuity

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const main = resolve(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return full.endsWith('.ts') && !full.endsWith('.test.ts') ? [full] : [];
  });
}

/** Comments removed, so prose that mentions a word is not counted */
function code(path: string): string {
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const files = sources(main).map((f) => ({
  name: relative(main, f).replace(/\\/g, '/'),
  code: code(f),
}));
const named = (name: string) => files.find((f) => f.name === name)!;

describe('the session registry reader (handoff/liveRegistry.ts)', () => {
  const reader = () => named('handoff/liveRegistry.ts').code;

  it('is the only file that names the sessions folder of Claude Code', () => {
    const naming = files
      .filter(
        (f) =>
          /['"`]sessions['"`]/.test(f.code) &&
          // Codex keeps its own rollouts under <codex home>/sessions: that is another engine's
          // folder
          !/codexHome|CODEX_HOME/.test(f.code),
      )
      .map((f) => f.name);
    expect(naming).toEqual(['handoff/liveRegistry.ts']);
  });

  it('is only imported to ask questions, never to read the folder itself', () => {
    const importers = files
      .filter((f) => /from '[^']*liveRegistry'/.test(f.code))
      .map((f) => f.name)
      .sort();
    expect(importers).toEqual([
      'agents/AgentManager.ts', // types only
      'handoff/SessionGuard.ts', // types only
      'index.ts',
    ]);
  });

  it('only reads: no writes, renames, deletes or watches', () => {
    expect(reader()).not.toMatch(
      /writeFile|appendFile|unlink|rmSync|rename|mkdir|copyFile|createWriteStream|\bwatch\b|chmod|symlink/,
    );
    const fsImports = [...reader().matchAll(/import\s*\{([^}]*)\}\s*from\s*'node:fs'/g)]
      .flatMap((m) => (m[1] ?? '').split(','))
      .map((n) => n.trim())
      .filter(Boolean);
    expect(fsImports.sort()).toEqual(['lstatSync', 'readFileSync', 'readdirSync']);
  });

  it('has no network, socket, process or key-file access', () => {
    expect(reader()).not.toMatch(
      /node:net|node:http|node:https|node:dgram|node:tls|child_process|\bspawn\b|\bexec\w*\(|\bfetch\b|createConnection|\.connect\(|WebSocket|\.sock\b|messagingSocket|\.key\b|credentials|token/i,
    );
  });

  it('opens only files named <digits>.json', () => {
    expect(reader()).toMatch(/\/\^\\d\+\\\.json\$\//);
    // every file read goes through the one name filter and the plain-file, size-capped check
    expect(reader().match(/readFileSync\(/g)).toHaveLength(1);
    expect(reader()).toMatch(/FILE_NAME\.test/);
    expect(reader()).toMatch(/isFile\(\)/);
    expect(reader()).toMatch(/MAX_FILE_BYTES/);
  });
});

describe('the hand-off code', () => {
  const handoff = files.filter((f) => f.name.startsWith('handoff/'));

  it('never starts a turn, mints a ticket, builds CLI arguments or talks to a model', () => {
    for (const f of handoff) {
      expect(f.code, f.name).not.toMatch(
        /mintTicket|spendTicket|startTurn|buildArgs|ClaudeCodeCLIAdapter|\.send\(|ANTHROPIC|@anthropic-ai|\bfetch\b|node:https?|node:net\b/,
      );
    }
  });

  it('starts no program of its own: the Claude app is opened through the shared helper-program runner', () => {
    for (const f of handoff) {
      expect(f.code, f.name).not.toMatch(/child_process|\bspawn\b|\bexecFile\b|\bexecSync\b/);
    }
    const service = named('handoff/HandoffService.ts').code;
    expect(service).toMatch(/const base = \['--desktop', '--resume', ready\.sessionId\]/);
    expect(service).toMatch(/this\.options\.run\(\s*cli,/);
    // the desktop action is behind the feature switch, checked before anything else
    expect(service.indexOf('desktopEnabled')).toBeLessThan(
      service.indexOf('this.ready(agentId)', service.indexOf('openInClaudeApp')),
    );
  });

  it('keeps the guard (the single-writer rule) out of the file system', () => {
    expect(named('handoff/SessionGuard.ts').code).not.toMatch(/node:fs|readFileSync|readdirSync/);
  });
});

describe('the external hook path stays fail-open', () => {
  it("a session that belongs to one of Crew's own agents routes there and still answers only the owner's click", () => {
    const manager = named('external/ExternalSessionManager.ts').code;
    // the reply to a hook is only ever built from NONE or the user's own answer (user: true)
    expect(manager).toMatch(/ownAgentFor/);
    expect(manager).not.toMatch(/action: 'allow', owner: false|action: 'deny', owner: false/);
  });
});
