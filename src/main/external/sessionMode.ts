// What a Claude session was set to when the user left it

import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { EffortLevel } from '@shared/agent';
import { isEffortLevel } from '@shared/agent';
import { ENGINE_INFO } from '@shared/engines';
import { profileFromClaudeMode, type InheritedProfile } from '@shared/claudeModes';

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,63}$/;

const RECORD_MAX_BYTES = 512 * 1024;
const MAX_RECORD_FILES = 2000;
const TAIL_BYTES = 512 * 1024;

export interface InheritedSettings {
  /** From the session's permission mode; null = none found (the engine's default applies) */
  profile: InheritedProfile | null;
  model: string | null;
  effort: EffortLevel | null;
}

export const NO_INHERITED: InheritedSettings = { profile: null, model: null, effort: null };

const record = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;

export function parseRecordSettings(
  text: string,
  recordName: string,
): ({ sessionId: string } & InheritedSettings) | null {
  let o: Record<string, unknown> | undefined;
  try {
    o = record(JSON.parse(text));
  } catch {
    return null;
  }
  if (!o) return null;
  const id =
    typeof o.cliSessionId === 'string' && o.cliSessionId.trim() !== ''
      ? o.cliSessionId.trim()
      : recordName.replace(/^local_/i, '').replace(/\.json$/i, '');
  const model =
    typeof o.model === 'string' && MODEL_PATTERN.test(o.model.trim()) ? o.model.trim() : null;
  const effort =
    typeof o.effort === 'string' &&
    isEffortLevel(o.effort) &&
    ENGINE_INFO['claude-cli'].efforts.includes(o.effort)
      ? o.effort
      : null;
  return { sessionId: id, profile: profileFromClaudeMode(o.permissionMode), model, effort };
}

export function modeFromTranscriptText(text: string): string | null {
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? '';
    if (!line.includes('"permissionMode"')) continue;
    try {
      const o = record(JSON.parse(line));
      if (o && typeof o.permissionMode === 'string') return o.permissionMode;
    } catch {
      // a cut line at the start of the window, or not JSON: skipped
    }
  }
  return null;
}

async function transcriptMode(file: string): Promise<string | null> {
  try {
    const size = (await stat(file)).size;
    const start = Math.max(0, size - TAIL_BYTES);
    const handle = await open(file, 'r');
    try {
      const buffer = Buffer.alloc(size - start);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
      return modeFromTranscriptText(buffer.subarray(0, bytesRead).toString('utf8'));
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

async function names(dir: string): Promise<{ name: string; dir: boolean }[]> {
  try {
    return (await readdir(dir, { withFileTypes: true })).map((d) => ({
      name: d.name,
      dir: d.isDirectory(),
    }));
  } catch {
    return [];
  }
}

async function findRecordSettings(
  roots: readonly string[],
  sessionId: string,
): Promise<InheritedSettings | null> {
  let looked = 0;
  for (const root of roots) {
    for (const a of (await names(root)).filter((d) => d.dir)) {
      for (const b of (await names(join(root, a.name))).filter((d) => d.dir)) {
        const dir = join(root, a.name, b.name);
        for (const f of await names(dir)) {
          if (f.dir || !/^local_[A-Za-z0-9_.-]+\.json$/i.test(f.name)) continue;
          if (++looked > MAX_RECORD_FILES) return null;
          try {
            const path = join(dir, f.name);
            const st = await stat(path);
            if (!st.isFile() || st.size === 0 || st.size > RECORD_MAX_BYTES) continue;
            const handle = await open(path, 'r');
            let text: string;
            try {
              const buffer = Buffer.alloc(st.size);
              const { bytesRead } = await handle.read(buffer, 0, st.size, 0);
              text = buffer.subarray(0, bytesRead).toString('utf8');
            } finally {
              await handle.close();
            }
            const parsed = parseRecordSettings(text, f.name);
            if (parsed && parsed.sessionId === sessionId) return parsed;
          } catch {
            // unreadable: skipped
          }
        }
      }
    }
  }
  return null;
}

export async function readInheritedSettings(options: {
  sessionId: string;
  transcript: string | null;
  desktopSessions: readonly string[];
}): Promise<InheritedSettings> {
  const fromRecord = await findRecordSettings(options.desktopSessions, options.sessionId);
  let profile = fromRecord?.profile ?? null;
  if (profile === null && options.transcript !== null) {
    profile = profileFromClaudeMode(await transcriptMode(options.transcript));
  }
  return { profile, model: fromRecord?.model ?? null, effort: fromRecord?.effort ?? null };
}
