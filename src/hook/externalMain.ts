// Entry point of the bundled terminal-session hook (out/main/hook/externalHook.js).

import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { STATUS_TIMEOUT_MS, runExternalHook, type HttpReply } from './externalHook';

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'; // exists, just not ours to signal
  }
}

function post(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
): Promise<HttpReply> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      req.destroy();
      reject(new Error('timeout'));
    }, timeoutMs);
    const req = request(url, { method: 'POST', headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') });
      });
      res.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    if (timeoutMs <= STATUS_TIMEOUT_MS) {
      req.on('finish', () => {
        clearTimeout(timer);
        setImmediate(() => resolve({ status: 204, body: '' }));
      });
    }
    req.end(body);
  });
}

// A PermissionRequest waits for the user for minutes.
const parentPid = process.ppid;
if (parentPid > 1) {
  setInterval(() => {
    if (!pidAlive(parentPid)) process.exit(0);
  }, 1000).unref();
}

let wrote = false;
void runExternalHook({
  env: process.env,
  readStdin,
  readFile: (path) => readFileSync(path, 'utf8'),
  pidAlive,
  post,
  write: (text) => {
    wrote = true;
    process.stdout.write(text, () => process.exit(0));
  },
}).then(() => {
  // Nothing was written (the usual fail-open case): leave straight away, exit code 0
  if (!wrote) process.exit(0);
});
