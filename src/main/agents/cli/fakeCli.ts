import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { SpawnFn } from './ClaudeCodeCLIAdapter';

export interface FakeChild extends EventEmitter {
  pid: number;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  stdin: PassThrough;
  stdout: PassThrough;
  stderr: PassThrough;
  kill: (signal?: NodeJS.Signals) => boolean;
  stdinText: () => string;
  say: (text: string) => void;
  exit: (code: number) => void;
  killedWith: (NodeJS.Signals | undefined)[];
}

export interface SpawnCall {
  command: string;
  args: string[];
  options: SpawnOptions;
  child: FakeChild;
}

export function createFakeSpawn(): { spawn: SpawnFn; calls: SpawnCall[] } {
  const calls: SpawnCall[] = [];
  let pid = 1000;
  const spawn: SpawnFn = (command, args, options) => {
    const child = new EventEmitter() as FakeChild;
    child.pid = ++pid;
    child.exitCode = null;
    child.signalCode = null;
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.killedWith = [];
    const written: string[] = [];
    child.stdin.on('data', (d: Buffer) => written.push(d.toString('utf8')));
    child.stdinText = () => written.join('');
    child.kill = (signal) => {
      child.killedWith.push(signal);
      return true;
    };
    child.say = (text) => void child.stdout.write(text);
    child.exit = (code) => {
      child.exitCode = code;
      child.stdout.end();
      child.stderr.end();
      // Real processes emit 'close' after the stdio streams have been drained
      setImmediate(() => child.emit('close', code));
    };
    calls.push({ command, args: [...args], options, child });
    return child as unknown as ChildProcess;
  };
  return { spawn, calls };
}

/** spawn calls that run a prompt (`-p`), as opposed to helper programs */
export const promptCalls = (calls: SpawnCall[]) => calls.filter((c) => c.args.includes('-p'));
