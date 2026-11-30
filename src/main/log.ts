// Tiny logger so every main-process line is easy to grep for.

import { format } from 'node:util';

export type LogSink = (level: 'info' | 'error', text: string) => void;

let sink: LogSink | null = null;

/** Called once by logging/index.ts. Pass null to detach (tests). */
export function setLogSink(next: LogSink | null): void {
  sink = next;
}

function toSink(level: 'info' | 'error', args: unknown[]): void {
  if (!sink) return;
  try {
    sink(level, format(...args));
  } catch {
    // logging must never throw
  }
}

export const log = (...args: unknown[]): void => {
  console.log('[crew]', ...args);
  toSink('info', args);
};

export const logError = (...args: unknown[]): void => {
  console.error('[crew]', ...args);
  toSink('error', args);
};
