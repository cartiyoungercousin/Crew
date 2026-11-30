import { describe, expect, it } from 'vitest';
import { classify, isInsideWorkspace, modeAllows } from './policy';

describe('modeAllows (Accept edits and Auto, decided by Crew)', () => {
  const allows = (profile: string, tool: string, input: Record<string, unknown>) =>
    modeAllows(profile, tool, classify(tool, input, 'C:\\ws'));

  it('Accept edits: edits inside the folder only', () => {
    expect(allows('accept_edits', 'Edit', { file_path: 'C:\\ws\\a.ts' })).toBe(true);
    expect(allows('accept_edits', 'Write', { file_path: 'b.ts', content: '' })).toBe(true);
    expect(allows('accept_edits', 'Edit', { file_path: 'C:\\other\\a.ts' })).toBe(false);
    expect(allows('accept_edits', 'Edit', { file_path: 'C:\\ws\\.git\\config' })).toBe(false);
    expect(allows('accept_edits', 'Bash', { command: 'npm test' })).toBe(false);
  });

  it('Auto: edits, everyday commands and subagents; never risky commands or the web', () => {
    expect(allows('auto', 'Bash', { command: 'npm test' })).toBe(true);
    expect(allows('auto', 'Agent', { description: 'look around' })).toBe(true);
    for (const command of ['rm -rf x', 'git push', 'npm install x', 'curl https://x.y']) {
      expect(allows('auto', 'Bash', { command }), command).toBe(false);
    }
    expect(allows('auto', 'WebFetch', { url: 'https://example.com' })).toBe(false);
    expect(allows('auto', 'WebSearch', { query: 'x' })).toBe(false);
    expect(allows('auto', 'Mystery', { x: 1 })).toBe(false);
  });

  it('every other mode allows nothing', () => {
    for (const profile of ['ask', 'read_only', 'plan', 'bypass', '']) {
      expect(allows(profile, 'Edit', { file_path: 'C:\\ws\\a.ts' })).toBe(false);
      expect(allows(profile, 'Bash', { command: 'npm test' })).toBe(false);
    }
  });
});

const WIN = 'C:\\Users\\me\\Crew Workspaces\\scout';
const NIX = '/home/me/ws';

const bash = (command: string, ws = WIN) => classify('Bash', { command }, ws);
const ps = (command: string, ws = WIN) => classify('PowerShell', { command }, ws);

describe('isInsideWorkspace', () => {
  it('accepts the folder itself, children and relative paths', () => {
    expect(isInsideWorkspace(WIN, WIN)).toBe(true);
    expect(isInsideWorkspace(`${WIN}\\src\\a.ts`, WIN)).toBe(true);
    expect(isInsideWorkspace('src/a.ts', WIN)).toBe(true);
    expect(isInsideWorkspace('.', WIN)).toBe(true);
    expect(isInsideWorkspace('a/../b.txt', WIN)).toBe(true);
  });

  it('is case-insensitive and slash-agnostic on Windows', () => {
    expect(isInsideWorkspace('c:/users/ME/crew workspaces/SCOUT/a.txt', WIN)).toBe(true);
    expect(isInsideWorkspace('C:\\USERS\\me\\Crew Workspaces\\scout\\x', WIN)).toBe(true);
  });

  it('is case-sensitive on POSIX', () => {
    expect(isInsideWorkspace('/home/me/ws/a', NIX)).toBe(true);
    expect(isInsideWorkspace('/home/me/WS/a', NIX)).toBe(false);
  });

  it('rejects .. escapes however they are written', () => {
    expect(isInsideWorkspace('..', WIN)).toBe(false);
    expect(isInsideWorkspace('..\\other\\a.txt', WIN)).toBe(false);
    expect(isInsideWorkspace('src/../../a.txt', WIN)).toBe(false);
    expect(isInsideWorkspace(`${WIN}\\..\\scout2\\a.txt`, WIN)).toBe(false);
    expect(isInsideWorkspace(`${WIN}/../../x`, WIN)).toBe(false);
    expect(isInsideWorkspace('/home/me/ws/../secret', NIX)).toBe(false);
  });

  it('rejects siblings with a shared prefix, other drives, UNC paths and home shortcuts', () => {
    expect(isInsideWorkspace(`${WIN}-evil\\a.txt`, WIN)).toBe(false);
    expect(isInsideWorkspace('/home/me/ws2/a', NIX)).toBe(false);
    expect(isInsideWorkspace('D:\\Crew Workspaces\\scout\\a.txt', WIN)).toBe(false);
    expect(isInsideWorkspace('\\\\server\\share\\a.txt', WIN)).toBe(false);
    expect(isInsideWorkspace('C:\\Windows\\System32\\drivers\\etc\\hosts', WIN)).toBe(false);
    expect(isInsideWorkspace('~/.ssh/id_rsa', NIX)).toBe(false);
    expect(isInsideWorkspace('$HOME/x', NIX)).toBe(false);
    expect(isInsideWorkspace('%USERPROFILE%\\x', WIN)).toBe(false);
    expect(isInsideWorkspace('', WIN)).toBe(false);
  });
});

describe('classify: read tools', () => {
  it('auto-allows reads inside the workspace, with no always-allow key', () => {
    for (const [tool, input] of [
      ['Read', { file_path: `${WIN}\\src\\a.ts` }],
      ['Read', { file_path: 'src/a.ts' }],
      ['Glob', { pattern: '**/*.ts' }],
      ['Glob', { pattern: '*.md', path: WIN }],
      ['Grep', { pattern: 'TODO', path: `${WIN}\\src` }],
      ['Grep', { pattern: '../not a path, a regex' }],
      ['LS', { path: WIN }],
      ['Read', {}],
    ] as const) {
      const c = classify(tool, input, WIN);
      expect(c, `${tool} ${JSON.stringify(input)}`).toMatchObject({
        decision: 'auto_allow',
        alwaysAllowKey: null,
      });
    }
  });

  it('asks for reads outside the workspace, never always-allow', () => {
    for (const [tool, input] of [
      ['Read', { file_path: 'C:\\Users\\me\\.ssh\\id_rsa' }],
      ['Read', { file_path: '..\\other.txt' }],
      ['Read', { file_path: `${WIN}\\..\\scout2\\a.txt` }],
      ['Glob', { pattern: '*.txt', path: 'C:\\Users\\me' }],
      ['Glob', { pattern: 'C:/Users/me/**/*.txt' }],
      ['Glob', { pattern: '../**/*.txt' }],
      ['Glob', { pattern: '..\\..\\*' }],
      ['Grep', { pattern: 'x', path: '..' }],
      ['Grep', { pattern: 'x', glob: '../**/*.ts' }],
      ['LS', { path: '/etc' }],
    ] as const) {
      const c = classify(tool, input, WIN);
      expect(c, `${tool} ${JSON.stringify(input)}`).toMatchObject({
        decision: 'ask',
        alwaysAllowKey: null,
        reason: expect.stringContaining('Outside'),
      });
    }
  });

  it('TodoWrite is harmless', () => {
    expect(classify('TodoWrite', { todos: [] }, WIN).decision).toBe('auto_allow');
  });
});

describe('classify: file edits', () => {
  it('asks, with the tool name as the always-allow key', () => {
    expect(classify('Write', { file_path: `${WIN}\\a.txt`, content: 'x' }, WIN)).toEqual({
      decision: 'ask',
      alwaysAllowKey: 'Write',
      kind: 'edit',
      target: `${WIN}\\a.txt`,
    });
    expect(classify('Edit', { file_path: 'src/a.ts' }, WIN)).toMatchObject({
      decision: 'ask',
      alwaysAllowKey: 'Edit',
    });
    expect(classify('NotebookEdit', { notebook_path: 'n.ipynb' }, WIN)).toMatchObject({
      decision: 'ask',
      alwaysAllowKey: 'NotebookEdit',
      target: 'n.ipynb',
    });
  });

  it('outside the workspace: asks and never offers always-allow', () => {
    for (const path of [
      'C:\\Windows\\a.txt',
      '..\\a.txt',
      `${WIN}\\..\\a.txt`,
      '\\\\host\\share\\a.txt',
      '~/a.txt',
    ]) {
      expect(classify('Write', { file_path: path }, WIN)).toMatchObject({
        decision: 'ask',
        alwaysAllowKey: null,
        reason: expect.stringContaining('Outside'),
        target: path,
      });
    }
  });

  it('repository internals (.git, .claude) are never always-allowed', () => {
    for (const path of [
      '.git/config',
      `${WIN}\\.git\\hooks\\pre-commit`,
      '.claude/settings.json',
    ]) {
      expect(classify('Edit', { file_path: path }, WIN)).toMatchObject({
        decision: 'ask',
        alwaysAllowKey: null,
        reason: expect.stringContaining('.git'),
      });
    }
    // ... but .gitignore is an ordinary file
    expect(classify('Edit', { file_path: '.gitignore' }, WIN).alwaysAllowKey).toBe('Edit');
  });

  it('a write with no path is denied outright', () => {
    expect(classify('Write', { content: 'x' }, WIN)).toMatchObject({ decision: 'auto_deny' });
    expect(classify('Edit', null, WIN)).toMatchObject({ decision: 'auto_deny' });
  });
});

describe('classify: Bash / PowerShell', () => {
  it('ordinary commands ask with the tool name as the key', () => {
    for (const command of [
      'npm test',
      'npm run build',
      'npm run format',
      'git status',
      'git commit -m "tidy"',
      'ls -la && cat a.txt | head -5',
      'node script.js; echo done',
      'dir',
      'Get-ChildItem -Recurse | Select-Object Name',
      'type a.txt',
      'git log main..feature',
      'cat src/../a.txt',
      'echo hi > out.txt',
      'python build.py --fast',
      `type "${WIN}\\a.txt"`,
      `ls ${WIN}/src`,
    ]) {
      const c = bash(command);
      expect(c, command).toMatchObject({
        decision: 'ask',
        alwaysAllowKey: 'Bash',
        target: command,
      });
      expect(c.reason, command).toBeUndefined();
    }
    expect(ps('Get-Content a.txt')).toMatchObject({
      alwaysAllowKey: 'PowerShell',
      kind: 'command',
    });
  });

  const DANGEROUS: [string, string][] = [
    // deletes
    ['rm a.txt', 'Deletes'],
    ['rm -rf node_modules', 'Deletes'],
    ['del a.txt', 'Deletes'],
    ['del /q /s *.tmp', 'Deletes'],
    ['erase a.txt', 'Deletes'],
    ['rmdir /s build', 'Deletes'],
    ['rd /s /q build', 'Deletes'],
    ['Remove-Item a.txt -Force', 'Deletes'],
    ['remove-item -recurse x', 'Deletes'],
    ['ri a.txt', 'Deletes'],
    ['git clean -fd', 'Deletes'],
    ['git rm a.txt', 'Deletes'],
    ['git -C sub rm a.txt', 'Deletes'],
    ['find . -name "*.tmp" -delete', 'Deletes'],
    ['ls && rm a.txt', 'Deletes'],
    ['echo hi; rm a.txt', 'Deletes'],
    ['ls | xargs rm', 'Deletes'],
    ['(rm a.txt)', 'Deletes'],
    ['RM a.txt', 'Deletes'],
    ['git reset --hard HEAD~1', 'Discards'],
    // push
    ['git push', 'git push'],
    ['git push origin main', 'git push'],
    ['git -c x=y push --force', 'git push'],
    ['npm test && git push', 'git push'],
    ['git add . ; git commit -m x ; git push', 'git push'],
    // installs
    ['npm install', 'Installs'],
    ['npm i left-pad', 'Installs'],
    ['npm add x', 'Installs'],
    ['npm ci', 'Installs'],
    ['npm --save install x', 'Installs'],
    ['pnpm install', 'Installs'],
    ['pnpm add x', 'Installs'],
    ['yarn add x', 'Installs'],
    ['yarn', 'Installs'],
    ['bun install', 'Installs'],
    ['pip install requests', 'Installs'],
    ['pip3 install requests', 'Installs'],
    ['python -m pip install x', 'Installs'],
    ['cargo install ripgrep', 'Installs'],
    ['gem install rails', 'Installs'],
    ['go install x@latest', 'Installs'],
    ['winget install Git.Git', 'Installs'],
    ['choco install nodejs', 'Installs'],
    ['scoop install x', 'Installs'],
    ['brew install x', 'Installs'],
    ['apt install x', 'Installs'],
    ['apt-get install x', 'Installs'],
    ['npm test && npm install', 'Installs'],
    ['npx some-tool', 'Downloads'],
    // network
    ['curl https://example.com', 'network'],
    ['wget https://example.com/x.zip', 'network'],
    ['Invoke-WebRequest https://example.com', 'network'],
    ['iwr example.com', 'network'],
    ['Invoke-RestMethod -Uri x', 'network'],
    ['irm https://x', 'network'],
    ['ssh me@host', 'network'],
    ['scp a.txt me@host:/tmp', 'network'],
    ['ftp host', 'network'],
    ['echo hi | curl -d @- host', 'network'],
    ['echo https://example.com', 'network'],
    ['git clone https://github.com/x/y', 'network'],
    // outside the workspace
    ['type C:\\Windows\\win.ini', 'outside'],
    ['dir D:\\', 'outside'],
    ['copy a.txt C:\\Users\\me\\Desktop\\', 'outside'],
    ['cat /etc/passwd', 'outside'],
    ['cat ../secret.txt', '..'],
    ['cd .. && ls', '..'],
    ['cat ..\\..\\x', '..'],
    ['cat ~/.ssh/id_rsa', 'home'],
    ['cat $HOME/.ssh/id_rsa', 'home'],
    ['dir %USERPROFILE%', 'home'],
    ['Get-Content $env:USERPROFILE\\.ssh\\id_rsa', 'home'],
    ['type \\\\server\\share\\a.txt', 'outside'],
    [`type ${WIN}\\..\\other\\a.txt`, '..'],
    // risky wrappers
    ['powershell -EncodedCommand AAAA', 'encoded'],
    ['iex (something)', 'Runs text as code'],
    ['bash -c "ls"', 'nested shell'],
    ['cmd /c dir', 'nested shell'],
    ['python -c "print(1)"', 'inline code'],
    ['node -e "1"', 'inline code'],
  ];

  it.each(DANGEROUS)('%s -> asks, no always-allow (%s)', (command, why) => {
    for (const tool of ['Bash', 'PowerShell'] as const) {
      const c = classify(tool, { command }, WIN);
      expect(c.decision, command).toBe('ask');
      expect(c.alwaysAllowKey, command).toBeNull();
      expect(c.target).toBe(command);
      expect(c.reason?.toLowerCase(), command).toContain(why.toLowerCase());
    }
  });

  it('checks every segment of a chain, not just the first', () => {
    for (const command of [
      'echo a && echo b && git push',
      'echo a; echo b; rm c',
      'echo a | echo b | curl x',
      'echo a || del b',
      'echo a & rm b',
      'echo a\nrm b',
      'echo a\r\ndel b',
    ]) {
      expect(bash(command).alwaysAllowKey, command).toBeNull();
    }
  });

  it('keeps the exact command as the target', () => {
    const command = 'npm run build -- --flag "two words"\nnpm test';
    expect(bash(command).target).toBe(command);
  });

  it('works on a POSIX workspace too', () => {
    expect(bash('cat /home/me/ws/a.txt', NIX).alwaysAllowKey).toBe('Bash');
    expect(bash('cat /home/me/ws/sub/../a.txt', NIX).alwaysAllowKey).toBe('Bash');
    expect(bash('cat /home/me/other/a.txt', NIX).alwaysAllowKey).toBeNull();
    expect(bash('cat /home/me/ws/../other/a.txt', NIX).alwaysAllowKey).toBeNull();
    expect(bash('ls 2>/dev/null', NIX).alwaysAllowKey).toBe('Bash');
    expect(bash('rm a', NIX).alwaysAllowKey).toBeNull();
  });

  it('absolute paths inside the workspace are fine, with either slash style or case', () => {
    expect(bash(`type ${WIN}\\src\\a.ts`).alwaysAllowKey).toBe('Bash');
    expect(bash(`type "${WIN}\\src\\a.ts"`).alwaysAllowKey).toBe('Bash');
    expect(bash(`type ${WIN.replace(/\\/g, '/')}/src/a.ts`).alwaysAllowKey).toBe('Bash');
    expect(bash(`type ${WIN.toUpperCase()}\\a.ts`).alwaysAllowKey).toBe('Bash');
    // a sibling folder that merely starts with the workspace path is outside
    expect(bash(`type ${WIN}-evil\\a.ts`).alwaysAllowKey).toBeNull();
  });

  it('Windows switches such as /c are not mistaken for folders', () => {
    expect(bash('dir /b').alwaysAllowKey).toBe('Bash');
  });

  it('very long commands are shown in full but never always-allowed', () => {
    const command = 'echo ' + 'a'.repeat(5000);
    const c = bash(command);
    expect(c.target).toBe(command);
    expect(c.alwaysAllowKey).toBeNull();
    expect(c.reason).toContain('long');
  });

  it('an empty command is denied outright', () => {
    expect(classify('Bash', {}, WIN)).toMatchObject({ decision: 'auto_deny' });
    expect(classify('PowerShell', { command: '' }, WIN)).toMatchObject({ decision: 'auto_deny' });
  });
});

describe('classify: web', () => {
  it('WebFetch is always-allowed per hostname', () => {
    expect(classify('WebFetch', { url: 'https://Docs.Example.com/a/b?q=1' }, WIN)).toEqual({
      decision: 'ask',
      alwaysAllowKey: 'WebFetch(docs.example.com)',
      kind: 'web',
      target: 'https://Docs.Example.com/a/b?q=1',
    });
    const a = classify('WebFetch', { url: 'https://example.com/x' }, WIN);
    const b = classify('WebFetch', { url: 'https://example.com/y' }, WIN);
    const other = classify('WebFetch', { url: 'https://example.org/x' }, WIN);
    expect(a.alwaysAllowKey).toBe(b.alwaysAllowKey);
    expect(other.alwaysAllowKey).not.toBe(a.alwaysAllowKey); // a new domain always asks
    // a different subdomain is a different domain
    expect(classify('WebFetch', { url: 'https://api.example.com' }, WIN).alwaysAllowKey).not.toBe(
      a.alwaysAllowKey,
    );
    expect(classify('WebFetch', { url: 'http://example.com:8080/x' }, WIN).alwaysAllowKey).toBe(
      'WebFetch(example.com)',
    );
  });

  it('local, private, odd and invalid addresses are never always-allowed', () => {
    for (const url of [
      'http://localhost:3000',
      'http://127.0.0.1/x',
      'http://192.168.1.1',
      'http://10.0.0.5',
      'http://172.16.0.1',
      'http://169.254.169.254/latest',
      'http://[::1]/',
      'http://0.0.0.0',
      'http://2130706433/',
      'https://printer.local/',
      'file:///C:/Windows/win.ini',
      'ftp://example.com/x',
      'https://user:pass@example.com/',
      'not a url',
    ]) {
      const c = classify('WebFetch', { url }, WIN);
      expect(c.decision, url).toBe('ask');
      expect(c.alwaysAllowKey, url).toBeNull();
      expect(c.reason, url).toBeTruthy();
    }
  });

  it('a WebFetch without a URL is denied', () => {
    expect(classify('WebFetch', {}, WIN).decision).toBe('auto_deny');
  });

  it('WebSearch asks with a fixed key', () => {
    expect(classify('WebSearch', { query: 'electron hooks' }, WIN)).toEqual({
      decision: 'ask',
      alwaysAllowKey: 'WebSearch',
      kind: 'web',
      target: 'electron hooks',
    });
  });
});

describe('classify: subagents and unknown tools', () => {
  it('Agent and Task ask, key = tool name, target = first line of the description', () => {
    expect(classify('Agent', { description: 'Research VRM\nmore', prompt: 'p' }, WIN)).toEqual({
      decision: 'ask',
      alwaysAllowKey: 'Agent',
      kind: 'subagent',
      target: 'Research VRM',
    });
    expect(classify('Task', { prompt: '\nfirst real line\nsecond' }, WIN)).toMatchObject({
      alwaysAllowKey: 'Task',
      target: 'first real line',
    });
  });

  it('unknown tools always ask and cannot be always-allowed', () => {
    for (const tool of ['SomethingNew', 'mcp__drive__delete', 'ExitPlanMode', '', 'toString']) {
      const c = classify(tool, { command: 'x' }, WIN);
      expect(c.decision, tool).toBe('ask');
      expect(c.alwaysAllowKey, tool).toBeNull();
      expect(c.kind).toBe('other');
    }
  });

  it('survives malformed input', () => {
    for (const input of [null, undefined, 'x', 5, [], { file_path: 5 }]) {
      for (const tool of ['Read', 'Write', 'Bash', 'WebFetch', 'Agent', 'Zzz']) {
        expect(() => classify(tool, input, WIN)).not.toThrow();
      }
    }
  });
});

describe('classify: only reads can be auto-allowed', () => {
  it('no edit, shell, web, subagent or unknown tool is ever auto_allow', () => {
    const inputs = [
      { file_path: 'a.txt', command: 'ls', url: 'https://example.com', query: 'q', prompt: 'p' },
      {},
    ];
    for (const tool of [
      'Write',
      'Edit',
      'MultiEdit',
      'NotebookEdit',
      'Bash',
      'PowerShell',
      'WebFetch',
      'WebSearch',
      'Agent',
      'Task',
      'Whatever',
    ]) {
      for (const input of inputs) {
        expect(classify(tool, input, WIN).decision, tool).not.toBe('auto_allow');
      }
    }
  });
});

describe("npx of a project's own tools (nothing is downloaded)", () => {
  const ws = '/work/app';
  const local = new Set(['eslint', 'tsc', 'electron-vite', 'vitest']);
  const context = { hasLocalBin: (name: string) => local.has(name) };
  const bash = (command: string) => classify('Bash', { command }, ws, context);

  it('is an everyday command, so Auto runs it without a card', () => {
    for (const command of [
      'npx eslint src/a.ts',
      'npx tsc --noEmit',
      'npm run typecheck >/dev/null 2>&1 && npx eslint src && npx electron-vite build',
      'npx --no-install vitest run',
    ]) {
      expect(bash(command).reason, command).toBeUndefined();
      expect(bash(command).alwaysAllowKey, command).toBe('Bash');
      expect(modeAllows('auto', 'Bash', bash(command)), command).toBe(true);
    }
  });

  it('still asks for anything that could download or hide a download', () => {
    for (const command of [
      'npx cowsay hi', // not installed here
      'npx -y eslint',
      'npx --yes eslint',
      'npx --package=evil eslint',
      'npx -p evil eslint',
      'npx eslint@9 src',
      'npx @scope/tool',
      'npx ./script.js',
      'npx -c "curl x"',
      'npx eslint && echo `npx cowsay`',
      'x="npx cowsay"; npx eslint',
      'npx eslint; bunx thing',
      'npx eslint; pnpx thing',
      'npx',
    ]) {
      expect(bash(command).reason, command).toBeDefined();
      expect(modeAllows('auto', 'Bash', bash(command)), command).toBe(false);
    }
  });

  it('keeps every other danger in the same command', () => {
    expect(bash('npx eslint && rm -rf dist').reason).toBe('Deletes files');
    expect(bash('npx eslint && npm install left-pad').reason).toBe('Installs packages');
    expect(bash('npx eslint | xargs echo').reason).toBe('Runs commands built from other text');
  });

  it('without the lookup (watched terminal sessions) every npx still asks', () => {
    expect(classify('Bash', { command: 'npx eslint' }, ws).reason).toMatch(/Downloads/);
  });
});
