// Writes main-process logs to <userData>/logs/crew-YYYY-MM-DD.log (local time, one file per day).

import { appendFileSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sanitizeForLog } from './redact';

export type LogLevel = 'info' | 'warn' | 'error';

export interface FileLoggerOptions {
  dir: string;
  now?: () => Date;
  maxBytes?: number;
  keepDays?: number;
}

export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
export const DEFAULT_KEEP_DAYS = 7;

const NAME = /^crew-(\d{4})-(\d{2})-(\d{2})(?:\.\d+)?\.log$/;
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

// Local date as YYYY-MM-DD.
export function dayStamp(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local time as "YYYY-MM-DD HH:MM:SS.mmm" */
export function timeStamp(date: Date): string {
  return (
    `${dayStamp(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `.${pad(date.getMilliseconds(), 3)}`
  );
}

export function logFileName(date: Date, rolled = false): string {
  return `crew-${dayStamp(date)}${rolled ? '.1' : ''}.log`;
}

export class FileLogger {
  readonly dir: string;
  private readonly now: () => Date;
  private readonly maxBytes: number;
  private readonly keepDays: number;
  private day = '';
  private size = 0;
  private broken = false;

  constructor(options: FileLoggerOptions) {
    this.dir = options.dir;
    this.now = options.now ?? (() => new Date());
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    this.keepDays = options.keepDays ?? DEFAULT_KEEP_DAYS;
    try {
      mkdirSync(this.dir, { recursive: true });
    } catch {
      this.broken = true;
    }
    this.prune();
  }

  currentFile(): string {
    return join(this.dir, logFileName(this.now()));
  }

  write(level: LogLevel, message: string): void {
    if (this.broken) return;
    try {
      const date = this.now();
      const day = dayStamp(date);
      const file = join(this.dir, logFileName(date));
      if (day !== this.day) {
        // first line of a new day (or of this run): learn the file's size, and clear old files.
        this.day = day;
        this.size = fileSize(file);
        this.prune();
      }
      const line = `${timeStamp(date)} ${level.toUpperCase().padEnd(5)} ${sanitizeForLog(message)}\n`;
      const bytes = Buffer.byteLength(line);
      if (this.size > 0 && this.size + bytes > this.maxBytes) {
        renameSync(file, join(this.dir, logFileName(date, true)));
        this.size = 0;
      }
      appendFileSync(file, line, 'utf8');
      this.size += bytes;
    } catch {
      // Disk full, folder removed, file locked: stay quiet. The next write tries again.
    }
  }

  /** Delete log files older than `keepDays`. Returns how many were removed. */
  prune(): number {
    let removed = 0;
    try {
      const today = this.now();
      // The first day to keep: today and the (keepDays - 1) days before it.
      const oldest = dayStamp(
        new Date(today.getFullYear(), today.getMonth(), today.getDate() - (this.keepDays - 1)),
      );
      for (const name of readdirSync(this.dir)) {
        const match = NAME.exec(name);
        if (!match) continue;
        if (`${match[1]}-${match[2]}-${match[3]}` < oldest) {
          rmSync(join(this.dir, name), { force: true });
          removed++;
        }
      }
    } catch {
      // unreadable folder: nothing to prune
    }
    return removed;
  }
}

function fileSize(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}
