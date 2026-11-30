// Entry point of the bundled InstructionsLoaded hook (out/main/hook/instructionsHook.js).

import { request } from 'node:http';
import { runInstructionsHook } from './instructionsHook';

const GIVE_UP_MS = 4000;

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

function post(url: string, headers: Record<string, string>, body: string): Promise<void> {
  return new Promise((resolve) => {
    const req = request(url, { method: 'POST', headers }, (res) => {
      res.resume();
      res.on('end', () => resolve());
      res.on('error', () => resolve());
    });
    req.on('error', () => resolve());
    req.setTimeout(GIVE_UP_MS, () => {
      req.destroy();
      resolve();
    });
    req.end(body);
  });
}

void runInstructionsHook({ env: process.env, readStdin, post }).finally(() => process.exit(0));
