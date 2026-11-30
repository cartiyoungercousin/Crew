import { promises as fsp } from 'node:fs';
import { join } from 'node:path';
import { readRateLimits, type LimitReport } from './codexLimits';
import { asRecord, parseJsonLine } from './normalize';

const TAIL = 256 * 1024;
const DAY_MS = 24 * 60 * 60_000;
const two = (n: number): string => String(n).padStart(2, '0');

export function sessionDayFolders(sessionId: string): string[] {
  const hex = sessionId.replace(/-/g, '');
  if (!/^[0-9a-f]{12}7[0-9a-f]{19}$/i.test(hex)) return [];
  const made = parseInt(hex.slice(0, 12), 16);
  return [0, -DAY_MS, DAY_MS].map((shift) => {
    const d = new Date(made + shift);
    return join(String(d.getFullYear()), two(d.getMonth() + 1), two(d.getDate()));
  });
}

export function lastLimits(text: string): LimitReport | null {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] as string;
    if (!line.includes('"rate_limits"')) continue;
    const payload = asRecord(parseJsonLine(line)?.payload);
    if (payload?.type !== 'token_count') continue;
    const limits = readRateLimits(payload.rate_limits);
    if (limits) return limits.warning;
  }
  return null;
}

export async function readOwnLimits(
  codexHome: string,
  sessionId: string,
): Promise<LimitReport | null> {
  for (const day of sessionDayFolders(sessionId)) {
    const dir = join(codexHome, 'sessions', day);
    try {
      const name = (await fsp.readdir(dir)).find((n) => n.endsWith(`-${sessionId}.jsonl`));
      if (!name) continue;
      const file = await fsp.open(join(dir, name), 'r');
      try {
        const { size } = await file.stat();
        const buffer = Buffer.alloc(Math.min(TAIL, size));
        const { bytesRead } = await file.read(buffer, 0, buffer.length, size - buffer.length);
        return lastLimits(buffer.subarray(0, bytesRead).toString('utf8'));
      } finally {
        await file.close();
      }
    } catch {
      // no such day folder, or the file went away: the next place
    }
  }
  return null;
}
