import { describe, expect, it } from 'vitest';
import {
  MAX_ERROR,
  MAX_LABEL,
  MAX_PREVIEW,
  MAX_PROMPT,
  baseName,
  clipLine,
  exitCodeOf,
  kindOfTool,
  outputFacts,
  plainLabel,
  redactSecrets,
  safeError,
  safeInput,
  safePreview,
  safePrompt,
  safeUrl,
  shortPath,
} from './runSafe';

describe('redactSecrets', () => {
  it('masks well-known token shapes', () => {
    const cases = [
      'sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
      'sk-proj-1234567890abcdefghijkl',
      'ghp_1234567890abcdefghijklmnopqrstuvwxyz',
      'github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz',
      'xoxb-123456789012-abcdefghijkl',
      'AKIAIOSFODNN7EXAMPLE',
      'AIzaSyA-1234567890abcdefghijklmnopqrstuv',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N',
    ];
    for (const secret of cases) {
      const out = redactSecrets(`curl -H "x: ${secret}" https://example.com`);
      expect(out, secret).not.toContain(secret.slice(4, 20));
      expect(out).toContain('***');
    }
  });

  it('masks the value of anything named like a secret, in the usual spellings', () => {
    expect(redactSecrets('API_KEY=abc123 npm run build')).toBe('API_KEY=*** npm run build');
    expect(redactSecrets('npm publish --token s3cr3t-value')).toBe('npm publish --token ***');
    expect(redactSecrets('npm publish --token=s3cr3t-value')).toBe('npm publish --token=***');
    expect(redactSecrets('mysql -u root --password "hunter2"')).toBe(
      'mysql -u root --password ***',
    );
    expect(redactSecrets('curl "https://x.test/a?access_token=abc&page=2"')).toBe(
      'curl "https://x.test/a?access_token=***&page=2"',
    );
    expect(redactSecrets('{"password": "hunter2", "user": "ann"}')).toContain('"password": ***');
    expect(redactSecrets('DB_PASSWORD=p@ss DB_HOST=localhost')).toBe(
      'DB_PASSWORD=*** DB_HOST=localhost',
    );
  });

  it('masks bearer tokens, auth headers and credentials inside a URL', () => {
    expect(redactSecrets('curl -H "Authorization: Bearer abcdef123456"')).not.toContain(
      'abcdef123456',
    );
    expect(redactSecrets('curl -H "Authorization: Basic dXNlcjpwYXNz"')).not.toContain(
      'dXNlcjpwYXNz',
    );
    expect(redactSecrets('git clone https://ann:hunter2@github.com/x/y.git')).toBe(
      'git clone https://***@github.com/x/y.git',
    );
    expect(redactSecrets('Cookie: session=abcdef')).toBe('Cookie: ***');
  });

  it('masks long mixed-case runs and long hex digests, but not words, paths or short ids', () => {
    expect(redactSecrets('use aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dE3fG5')).toContain('***');
    expect(redactSecrets('sha 0123456789abcdef0123456789abcdef01234567')).toContain('***');
    expect(redactSecrets('src/components/AuthenticationProviderConfiguration.tsx')).toBe(
      'src/components/AuthenticationProviderConfiguration.tsx',
    );
    expect(redactSecrets('npm test -- --run src/auth/login.test.ts')).toBe(
      'npm test -- --run src/auth/login.test.ts',
    );
    expect(redactSecrets('git commit -m "the author line"')).toBe(
      'git commit -m "the author line"',
    );
  });

  it('leaves ordinary text alone and never throws', () => {
    expect(redactSecrets('')).toBe('');
    expect(redactSecrets('Read the README and run the tests')).toBe(
      'Read the README and run the tests',
    );
    expect(() => redactSecrets('\u0000'.repeat(5000))).not.toThrow();
  });
});

describe('small helpers', () => {
  it('clips to one line with an ellipsis', () => {
    expect(clipLine('a\n  b   c', 10)).toBe('a b c');
    expect(clipLine('abcdefghij', 6)).toBe('abcde…');
  });

  it('keeps the file name when a long path is cut', () => {
    const long =
      'packages/app/src/features/accounts/settings/notifications/NotificationPreferencesForm.tsx';
    const short = shortPath(long, 50);
    expect(short.length).toBeLessThanOrEqual(50);
    expect(short.endsWith('/NotificationPreferencesForm.tsx')).toBe(true);
    expect(shortPath('src\\a\\b.ts')).toBe('src/a/b.ts');
    expect(shortPath('./a.ts')).toBe('a.ts');
    expect(shortPath('x'.repeat(200), 40).length).toBeLessThanOrEqual(40);
  });

  it('knows a file name on either slash', () => {
    expect(baseName('C:\\work\\src\\auth.ts')).toBe('auth.ts');
    expect(baseName('src/auth.ts')).toBe('auth.ts');
  });

  it('classifies tools the way the stream parser does', () => {
    expect(kindOfTool('Read')).toBe('read');
    expect(kindOfTool('Edit')).toBe('edit');
    expect(kindOfTool('Bash')).toBe('command');
    expect(kindOfTool('WebFetch')).toBe('web');
    expect(kindOfTool('Agent')).toBe('subagent');
    expect(kindOfTool('mcp__thing')).toBe('other');
  });
});

describe('safeInput: what a tool call keeps of its input', () => {
  it('keeps a file path, never anything about its contents', () => {
    expect(safeInput('Read', 'read', 'src/auth.ts')).toBe('src/auth.ts');
    expect(safeInput('Edit', 'edit', 'C:\\work\\src\\auth.ts')).toBe('C:/work/src/auth.ts');
  });

  it('keeps only the first line of a command, with secrets masked', () => {
    const script = 'API_KEY=abcd1234 node build.js\nrm -rf dist\ncat secrets.txt';
    const out = safeInput('Bash', 'command', script);
    expect(out).toBe('API_KEY=*** node build.js …');
    expect(out).not.toContain('rm -rf');
    expect(out).not.toContain('secrets.txt');
  });

  it('cuts a very long command at the label length', () => {
    const out = safeInput('Bash', 'command', `echo ${'word '.repeat(200)}`);
    expect(out.length).toBeLessThanOrEqual(MAX_LABEL + 2);
    expect(out.endsWith('…')).toBe(true);
  });

  it('keeps a URL as host and path: no query, no fragment, no credentials', () => {
    expect(safeUrl('https://user:pw@api.example.com/v1/items?token=abc#frag')).toBe(
      'api.example.com/v1/items',
    );
    expect(safeInput('WebFetch', 'web', 'https://example.com/?key=abc')).toBe('example.com');
    expect(safeInput('WebSearch', 'web', 'vrm license terms')).toBe('vrm license terms');
  });

  it('keeps a helper description and a search pattern, clipped', () => {
    expect(safeInput('Agent', 'subagent', 'Research VRM licensing\nthen a long brief')).toBe(
      'Research VRM licensing',
    );
    expect(safeInput('Grep', 'read', 'TODO|FIXME')).toBe('TODO|FIXME');
  });

  it('keeps nothing for a tool it knows nothing about', () => {
    expect(safeInput('mcp__db__query', 'other', 'SELECT * FROM users')).toBe('');
    expect(safeInput('Read', 'read', undefined)).toBe('');
    expect(safeInput('Read', 'read', '   ')).toBe('');
  });

  it('never returns more than the label length for any input', () => {
    const huge = 'x/'.repeat(5000);
    for (const [tool, kind] of [
      ['Read', 'read'],
      ['Bash', 'command'],
      ['WebFetch', 'web'],
      ['Grep', 'read'],
      ['Agent', 'subagent'],
    ] as const) {
      expect(safeInput(tool, kind, huge).length, tool).toBeLessThanOrEqual(MAX_LABEL + 2);
    }
  });
});

describe('plainLabel: the words on a node', () => {
  it('says what the tool did to what', () => {
    expect(plainLabel('Read', 'read', 'src/auth.ts')).toBe('Read auth.ts');
    expect(plainLabel('Edit', 'edit', 'src/auth.ts')).toBe('Edit auth.ts');
    expect(plainLabel('Write', 'edit', 'docs/new.md')).toBe('Write new.md');
    expect(plainLabel('Bash', 'command', 'npm test')).toBe('Run npm test');
    expect(plainLabel('WebFetch', 'web', 'example.com/docs')).toBe('Fetch example.com/docs');
    expect(plainLabel('WebSearch', 'web', 'vrm licenses')).toBe('Search the web for vrm licenses');
    expect(plainLabel('Agent', 'subagent', 'Survey the docs')).toBe('Helper: Survey the docs');
    expect(plainLabel('TodoWrite', 'other', '')).toBe('Update the plan');
  });

  it('falls back to the tool name', () => {
    expect(plainLabel('mcp__db__query', 'other', '')).toBe('mcp__db__query');
    expect(plainLabel('Read', 'read', '')).toBe('Read');
  });
});

describe('what a result keeps', () => {
  it('counts the lines of a Read from its last line number', () => {
    const tail = ['   118→const a = 1;', '   119→const b = 2;', '   120→export {};'].join('\n');
    expect(outputFacts('Read', tail)).toEqual({ lines: 120, truncated: false });
  });

  it('counts the lines it can see for anything else, and says when it was cut', () => {
    expect(outputFacts('Bash', 'one\ntwo\n\nthree')).toEqual({ lines: 3, truncated: false });
    expect(outputFacts('Bash', 'x\n'.repeat(3000)).truncated).toBe(true);
  });

  it('reads an exit code out of an error', () => {
    expect(exitCodeOf('Exit code 1\nFAIL src/a.test.ts')).toBe(1);
    expect(exitCodeOf('Command exited with code 127')).toBe(127);
    expect(exitCodeOf('something else')).toBeUndefined();
    expect(exitCodeOf(undefined)).toBeUndefined();
  });

  it('keeps the first line of an error, skipping a bare "Exit code N", masked and clipped', () => {
    expect(safeError('Exit code 2\nError: cannot find module "x"\nat a.js:1')).toBe(
      'Error: cannot find module "x"',
    );
    expect(safeError('Exit code 2')).toBe('Exit code 2');
    expect(safeError('\u001b[31mFAIL\u001b[0m src/a.test.ts')).toBe('FAIL src/a.test.ts');
    expect(safeError('failed with token=abc123def')).toBe('failed with token=***');
    expect(safeError('x'.repeat(500))!.length).toBeLessThanOrEqual(MAX_ERROR);
    expect(safeError('')).toBeUndefined();
    expect(safeError(undefined)).toBeUndefined();
  });

  it('keeps a short preview of a reply and a masked, cut copy of the prompt', () => {
    expect(safePreview('First line\nsecond line')).toBe('First line');
    expect(safePreview('y'.repeat(1000)).length).toBeLessThanOrEqual(MAX_PREVIEW);
    const prompt = safePrompt(
      `Fix the login. My key is sk-abcdefghijklmnop123456\n${'more '.repeat(500)}`,
    );
    expect(prompt.length).toBeLessThanOrEqual(MAX_PROMPT);
    expect(prompt).not.toContain('sk-abcdefghij');
  });
});
