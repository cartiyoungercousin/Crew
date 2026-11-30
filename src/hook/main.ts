// Entry point of the bundled hook script (out/main/hook/crewHook.js)

import { request } from 'node:http';
import { runHook, type HttpReply } from './crewHook';

function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', reject);
  });
}

function post(url: string, headers: Record<string, string>, body: string): Promise<HttpReply> {
  return new Promise((resolve, reject) => {
    const req = request(url, { method: 'POST', headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }),
      );
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(0);
    req.end(body);
  });
}

let wrote = false;
void runHook({
  env: process.env,
  readStdin,
  post,
  write: (text) => {
    wrote = true;
    // Exit 0 always: the decision is in the JSON; onFailure:block covers crashes
    process.stdout.write(text, () => process.exit(0));
  },
}).then(() => {
  // Crew had no opinion (nothing was printed)
  if (!wrote) process.exit(0);
});
