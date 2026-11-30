// Test helpers for the GitHub modules

import type { CommandOptions, CommandResult, CommandRunner, GithubProgram } from './ghRunner';

export const okResult = (stdout = '', stderr = ''): CommandResult => ({
  code: 0,
  stdout,
  stderr,
  timedOut: false,
  missing: false,
});

export const failResult = (stderr: string, code = 1): CommandResult => ({
  code,
  stdout: '',
  stderr,
  timedOut: false,
  missing: false,
});

export const missingResult: CommandResult = {
  code: -1,
  stdout: '',
  stderr: 'gh: not found (ENOENT)',
  timedOut: false,
  missing: true,
};

export interface RecordedCall {
  program: GithubProgram;
  args: string[];
  cwd: string;
}

type Answer = CommandResult | ((call: RecordedCall) => CommandResult | Promise<CommandResult>);

/** Answers by the first rule whose `match` fits; an unmatched call fails loudly (and is recorded) */
export class FakeRunner implements CommandRunner {
  readonly calls: RecordedCall[] = [];
  private rules: { match: (call: RecordedCall) => boolean; answer: Answer }[] = [];
  unexpected: RecordedCall[] = [];

  on(match: (call: RecordedCall) => boolean, answer: Answer): this {
    this.rules.unshift({ match, answer }); // later rules win
    return this;
  }

  onCommand(program: GithubProgram, words: readonly string[], answer: Answer): this {
    return this.on((c) => c.program === program && words.every((w, i) => c.args[i] === w), answer);
  }

  async run(
    program: GithubProgram,
    args: readonly string[],
    options: CommandOptions,
  ): Promise<CommandResult> {
    const call: RecordedCall = { program, args: [...args], cwd: options.cwd };
    this.calls.push(call);
    const rule = this.rules.find((r) => r.match(call));
    if (!rule) {
      this.unexpected.push(call);
      return failResult(`FakeRunner: unexpected ${program} ${args.join(' ')}`);
    }
    return typeof rule.answer === 'function' ? rule.answer(call) : rule.answer;
  }

  callsOf(program: GithubProgram, ...words: string[]): RecordedCall[] {
    return this.calls.filter(
      (c) => c.program === program && words.every((w, i) => c.args[i] === w),
    );
  }
}

export const issue = (
  number: number,
  over: Partial<{
    title: string;
    body: string;
    labels: string[];
    author: string;
    updatedAt: string;
  }> = {},
) => ({
  number,
  title: over.title ?? `Issue ${number}`,
  body: over.body ?? `Body of ${number}`,
  labels: (over.labels ?? []).map((name) => ({ name })),
  url: `https://github.com/acme/widgets/issues/${number}`,
  author: { login: over.author ?? 'someone' },
  updatedAt: over.updatedAt ?? '2026-11-17T10:00:00Z',
});

// A runner that looks like a machine with gh installed and signed in, and a github.com origin.
export function readyRunner(
  issues: () => unknown[] = () => [],
  remote = 'git@github.com:acme/widgets.git',
): FakeRunner {
  return new FakeRunner()
    .onCommand('gh', ['--version'], okResult('gh version 2.60.1 (2024-10-24)\n'))
    .onCommand(
      'gh',
      ['auth', 'status'],
      okResult('', 'Logged in to github.com account octo (keyring)\n'),
    )
    .onCommand('git', ['remote', 'get-url', 'origin'], okResult(`${remote}\n`))
    .onCommand('gh', ['issue', 'list'], () => okResult(JSON.stringify(issues())));
}
