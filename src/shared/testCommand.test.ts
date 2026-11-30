import { describe, expect, it } from 'vitest';
import { isTestCommand } from './testCommand';

describe('isTestCommand (auto-detect)', () => {
  it('recognizes the common test runners', () => {
    for (const command of [
      'npm test',
      'npm run test',
      'npm t',
      'npm test -- --watch=false',
      'cd app && npm test',
      'pnpm test',
      'yarn run test',
      'bun test',
      'npx vitest run',
      'npx --yes jest --ci',
      'vitest',
      'jest src/app.test.ts',
      'pytest -q',
      'python -m pytest tests/',
      'python3 -m unittest',
      'cargo test --release',
      'cargo nextest run',
      'go test ./...',
      'dotnet test MyApp.sln',
      'NODE_ENV=test npx jest',
    ]) {
      expect(isTestCommand(command), command).toBe(true);
    }
  });

  it('does not mistake other commands for tests', () => {
    for (const command of [
      'npm install',
      'npm run build',
      'npm run lint',
      'git status',
      'cat jest.config.js',
      'ls tests',
      'echo "run npm test later"',
      "git commit -m 'fix go test'",
      'go build ./...',
      'cargo build',
      '',
    ]) {
      expect(isTestCommand(command), command).toBe(false);
    }
  });
});

describe('isTestCommand (configured)', () => {
  it('matches commands that contain the configured one, ignoring case and spacing', () => {
    expect(isTestCommand('make check', 'make check')).toBe(true);
    expect(isTestCommand('cd app &&   MAKE   check -j4', 'make check')).toBe(true);
    expect(isTestCommand('make build', 'make check')).toBe(false);
  });

  it('replaces auto-detection', () => {
    expect(isTestCommand('npm test', 'make check')).toBe(false);
  });

  it('an empty or blank setting means auto-detect', () => {
    expect(isTestCommand('npm test', '')).toBe(true);
    expect(isTestCommand('npm test', '   ')).toBe(true);
  });
});
