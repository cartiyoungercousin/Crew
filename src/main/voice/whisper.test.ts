import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encodeWav, floatToPcm16 } from '@shared/wav';
import {
  Whisper,
  buildWhisperArgs,
  parseWhisperOutput,
  whisperThreads,
  type RunWhisperFn,
} from './whisper';

describe('parseWhisperOutput', () => {
  it('returns plain text, trimmed and joined', () => {
    expect(parseWhisperOutput(' Please summarize the readme file.\n')).toBe(
      'Please summarize the readme file.',
    );
  });

  it('joins several lines with single spaces and handles CRLF', () => {
    expect(parseWhisperOutput('Hello there.\r\n  How are you?\r\n\r\n')).toBe(
      'Hello there. How are you?',
    );
  });

  it('removes timestamps if whisper printed them anyway', () => {
    expect(
      parseWhisperOutput(
        '[00:00:00.000 --> 00:00:02.500]   Open the file.\n[00:00:02.500 --> 00:00:04.000]   Then close it.\n',
      ),
    ).toBe('Open the file. Then close it.');
  });

  it('drops non-speech markers', () => {
    expect(parseWhisperOutput('[BLANK_AUDIO]\n')).toBe('');
    expect(parseWhisperOutput(' [ Silence ]\n(music)\n*applause*\n')).toBe('');
    expect(parseWhisperOutput('[BLANK_AUDIO]\nHello.\n[MUSIC]')).toBe('Hello.');
  });

  it('keeps ordinary text that merely contains brackets', () => {
    expect(parseWhisperOutput('Use the array [0] item.')).toBe('Use the array [0] item.');
  });

  it('gives an empty string for empty output', () => {
    expect(parseWhisperOutput('')).toBe('');
    expect(parseWhisperOutput('\n\n   \n')).toBe('');
  });

  it('caps the length', () => {
    expect(parseWhisperOutput('word '.repeat(5000)).length).toBeLessThanOrEqual(10_000);
  });
});

describe('buildWhisperArgs / whisperThreads', () => {
  it('passes the model, the file, English, no timestamps and the thread count', () => {
    expect(buildWhisperArgs({ modelPath: 'M', wavPath: 'W', threads: 4 })).toEqual([
      '-m',
      'M',
      '-f',
      'W',
      '-l',
      'en',
      '-nt',
      '-np',
      '-t',
      '4',
    ]);
  });

  it('uses half the cores, between 2 and 8', () => {
    expect(whisperThreads(1)).toBe(2);
    expect(whisperThreads(8)).toBe(4);
    expect(whisperThreads(64)).toBe(8);
  });
});

describe('Whisper.transcribe', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'crew-whisper-test-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const wav = () => encodeWav(floatToPcm16(new Float32Array(16000).fill(0.1)), 16000);
  const paths = { cli: 'C:/x/whisper-cli.exe', model: 'C:/x/model.bin' };

  it('writes a temp WAV, runs only the whisper program with the model, parses stdout and deletes the file', async () => {
    const calls: { file: string; args: string[]; existed: boolean }[] = [];
    const run: RunWhisperFn = (file, args) => {
      const wavPath = args[args.indexOf('-f') + 1]!;
      calls.push({ file, args, existed: readdirSync(dir).includes(wavPath.split(/[\\/]/).pop()!) });
      return Promise.resolve({ stdout: ' Please summarize the readme file.\n', stderr: '' });
    };
    const whisper = new Whisper({
      getPaths: () => Promise.resolve(paths),
      run,
      tempDir: dir,
      threads: 3,
    });
    const result = await whisper.transcribe(wav());
    expect(result).toEqual({ ok: true, text: 'Please summarize the readme file.' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.file).toBe(paths.cli);
    expect(calls[0]!.args.slice(0, 2)).toEqual(['-m', paths.model]);
    expect(calls[0]!.args).toContain('-nt');
    expect(calls[0]!.args[calls[0]!.args.indexOf('-t') + 1]).toBe('3');
    expect(calls[0]!.existed).toBe(true); // the file was there while whisper ran
    expect(readdirSync(dir)).toEqual([]); // and is gone afterwards
  });

  it('deletes the temp file when whisper fails, and enforces a timeout setting', async () => {
    let timeout = 0;
    const run: RunWhisperFn = (_f, _a, options) => {
      timeout = options.timeout;
      return Promise.reject(Object.assign(new Error('killed'), { killed: true }));
    };
    const whisper = new Whisper({
      getPaths: () => Promise.resolve(paths),
      run,
      tempDir: dir,
      timeoutMs: 1234,
    });
    expect(await whisper.transcribe(wav())).toEqual({
      ok: false,
      error: 'Transcription took too long and was stopped.',
    });
    expect(timeout).toBe(1234);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('reports an ordinary failure with whisper stderr', async () => {
    const whisper = new Whisper({
      getPaths: () => Promise.resolve(paths),
      run: () => Promise.reject(new Error('model file is corrupt')),
      tempDir: dir,
    });
    const result = await whisper.transcribe(wav());
    expect(result).toMatchObject({ ok: false });
    expect(result.ok === false && result.error).toContain('model file is corrupt');
  });

  it('refuses when voice input is not installed (nothing is written or run)', async () => {
    let ran = false;
    const whisper = new Whisper({
      getPaths: () => Promise.resolve(null),
      run: () => {
        ran = true;
        return Promise.resolve({ stdout: '', stderr: '' });
      },
      tempDir: dir,
    });
    expect(await whisper.transcribe(wav())).toMatchObject({ ok: false });
    expect(ran).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('rejects bad input without running anything', async () => {
    let ran = false;
    const whisper = new Whisper({
      getPaths: () => Promise.resolve(paths),
      run: () => {
        ran = true;
        return Promise.resolve({ stdout: 'x', stderr: '' });
      },
      tempDir: dir,
    });
    expect(await whisper.transcribe('not bytes')).toMatchObject({ ok: false });
    expect(await whisper.transcribe(new Uint8Array(100))).toMatchObject({ ok: false });
    expect(await whisper.transcribe(encodeWav(new Int16Array(100), 16000))).toMatchObject({
      ok: false,
      error: 'That recording was too short.',
    });
    expect(ran).toBe(false);
  });

  it('runs one transcription at a time', async () => {
    let release: () => void = () => undefined;
    let begun: () => void = () => undefined;
    const running = new Promise<void>((resolve) => (begun = resolve));
    const run: RunWhisperFn = () =>
      new Promise((resolve) => {
        release = () => resolve({ stdout: 'ok', stderr: '' });
        begun();
      });
    const whisper = new Whisper({ getPaths: () => Promise.resolve(paths), run, tempDir: dir });
    const first = whisper.transcribe(wav());
    await running;
    expect(await whisper.transcribe(wav())).toMatchObject({ ok: false });
    release();
    expect(await first).toEqual({ ok: true, text: 'ok' });
  });

  it('an empty transcript is returned as empty text (the window never sends it)', async () => {
    const whisper = new Whisper({
      getPaths: () => Promise.resolve(paths),
      run: () => Promise.resolve({ stdout: '[BLANK_AUDIO]\n', stderr: '' }),
      tempDir: dir,
    });
    expect(await whisper.transcribe(wav())).toEqual({ ok: true, text: '' });
  });
});
