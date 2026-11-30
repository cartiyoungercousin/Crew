// Local speech to text with whisper.cpp

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TranscribeResult } from '@shared/voice';
import { parseWav } from '@shared/wav';
import { logError } from '../log';

/** Give up on a transcription after this long (a 60 s clip takes a few seconds on a normal PC) */
export const TRANSCRIBE_TIMEOUT_MS = 90_000;
export const MAX_TRANSCRIPT_CHARS = 10_000;

export function whisperThreads(cpuCount: number): number {
  return Math.max(2, Math.min(8, Math.floor(cpuCount / 2)));
}

export function buildWhisperArgs(options: {
  modelPath: string;
  wavPath: string;
  threads: number;
}): string[] {
  return [
    '-m',
    options.modelPath,
    '-f',
    options.wavPath,
    '-l',
    'en',
    '-nt', // no timestamps
    '-np', // print only the result (no progress or system info)
    '-t',
    String(options.threads),
  ];
}

const NON_SPEECH =
  /^[[(*♪\s]*(blank[_ ]audio|silence|music|noise|inaudible|applause|laughter|[a-z ]*noise)[\])*♪\s]*$/i;

export function parseWhisperOutput(stdout: string): string {
  const lines = stdout
    .split(/\r?\n/)
    .map((raw) =>
      raw
        .replace(
          /^\s*\[\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\s*-->\s*\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\]\s*/,
          '',
        )
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((text) => text !== '' && !NON_SPEECH.test(text));
  return lines.join(' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TRANSCRIPT_CHARS);
}

export type RunWhisperFn = (
  file: string,
  args: string[],
  options: { timeout: number; windowsHide: true; maxBuffer: number },
) => Promise<{ stdout: string; stderr: string }>;

const defaultRun: RunWhisperFn = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr || '')
          .trim()
          .split(/\r?\n/)
          .slice(-2)
          .join(' ');
        reject(
          Object.assign(new Error(detail || error.message), {
            killed: (error as { killed?: boolean }).killed === true,
          }),
        );
      } else {
        resolve({ stdout: String(stdout), stderr: String(stderr) });
      }
    });
  });

export interface WhisperDeps {
  getPaths: () => Promise<{ cli: string; model: string } | null>;
  run?: RunWhisperFn;
  tempDir?: string;
  threads?: number;
  timeoutMs?: number;
}

export class Whisper {
  private working = false;

  constructor(private readonly deps: WhisperDeps) {}

  async transcribe(wav: unknown): Promise<TranscribeResult> {
    if (!(wav instanceof Uint8Array)) return { ok: false, error: 'Bad request.' };
    const header = parseWav(wav);
    if (!header.ok) return header;
    if (header.info.seconds < 0.2) return { ok: false, error: 'That recording was too short.' };
    if (this.working) return { ok: false, error: 'Still working on the last recording.' };

    const paths = await this.deps.getPaths();
    if (!paths) {
      return { ok: false, error: 'Voice input is not set up yet. Open Settings > Voice input.' };
    }

    this.working = true;
    const wavPath = join(this.deps.tempDir ?? tmpdir(), `crew-voice-${randomUUID()}.wav`);
    try {
      await fsp.writeFile(wavPath, wav);
      const { stdout } = await (this.deps.run ?? defaultRun)(
        paths.cli,
        buildWhisperArgs({
          modelPath: paths.model,
          wavPath,
          threads: this.deps.threads ?? whisperThreads(cpus().length),
        }),
        {
          timeout: this.deps.timeoutMs ?? TRANSCRIBE_TIMEOUT_MS,
          windowsHide: true,
          maxBuffer: 8 * 1024 * 1024,
        },
      );
      return { ok: true, text: parseWhisperOutput(stdout) };
    } catch (error) {
      const killed = (error as { killed?: boolean }).killed === true;
      logError('transcription failed:', error);
      return {
        ok: false,
        error: killed
          ? 'Transcription took too long and was stopped.'
          : `Transcription failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    } finally {
      this.working = false;
      await fsp.rm(wavPath, { force: true }).catch(() => undefined);
    }
  }
}
