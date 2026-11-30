import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  VOICE_ASSETS,
  WHISPER_CLI_ASSET,
  WHISPER_MODEL_ASSET,
  type VoiceSetupStatus,
} from '@shared/voice';
import type { downloadVerified } from './downloader';
import { STORE_VOICE_MESSAGE, VoiceSetup, locateWhisperCli } from './VoiceSetup';

describe('VoiceSetup', () => {
  let base: string;
  let root: string;
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'crew-voice-test-'));
    root = join(base, 'whisper');
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  type Download = typeof downloadVerified;

  function harness(
    options: {
      failOn?: string;
      code?: 'hash' | 'aborted';
      emptyZip?: boolean;
      platform?: NodeJS.Platform;
      unavailableReason?: string;
    } = {},
  ) {
    const statuses: VoiceSetupStatus[] = [];
    const downloads: string[] = [];
    const extracted: string[] = [];
    const download: Download = (asset, dest, opts) => {
      downloads.push(asset.url);
      if (options.failOn && asset.url.includes(options.failOn)) {
        return Promise.resolve({
          ok: false,
          code: options.code ?? 'hash',
          error: 'did not match its checksum',
        });
      }
      opts.onProgress?.(asset.bytes / 2, asset.bytes);
      opts.onProgress?.(asset.bytes, asset.bytes);
      writeFileSync(dest, 'x'.repeat(Math.min(asset.bytes, 10)));
      // The model's size is checked later against the pinned size, so write the right size.
      if (asset.url.endsWith('.bin')) truncateSync(dest, asset.bytes);
      return Promise.resolve({ ok: true, bytes: asset.bytes });
    };
    const setup = new VoiceSetup({
      rootDir: root,
      fetch: (() => Promise.reject(new Error('the network must not be used here'))) as typeof fetch,
      extract: (zip, dest) => {
        extracted.push(zip);
        if (!options.emptyZip) {
          mkdirSync(join(dest, 'Release'), { recursive: true });
          writeFileSync(join(dest, 'Release', 'whisper-cli.exe'), 'exe');
        }
        return Promise.resolve();
      },
      platform: options.platform ?? 'win32',
      ...(options.unavailableReason ? { unavailableReason: options.unavailableReason } : {}),
      onChanged: (s) => statuses.push(s),
      download,
    });
    return { setup, statuses, downloads, extracted };
  }

  it('starts out not installed and downloads nothing by itself', async () => {
    const { setup, downloads } = harness();
    const status = await setup.refresh();
    expect(status).toMatchObject({ state: 'not_installed', ready: false });
    expect(downloads).toEqual([]);
    expect(await setup.getPaths()).toBeNull();
    expect(existsSync(root)).toBe(false);
  });

  it('downloads the two pinned files only after startDownload, then extracts and is ready', async () => {
    const { setup, downloads, extracted, statuses } = harness();
    expect(setup.startDownload()).toEqual({ ok: true });
    expect(setup.getStatus().state).toBe('downloading');
    await setup.whenIdle();
    expect(downloads).toEqual(VOICE_ASSETS.map((a) => a.url));
    expect(extracted).toHaveLength(1);
    expect(setup.getStatus()).toMatchObject({ state: 'ready', ready: true });
    const paths = await setup.getPaths();
    expect(paths?.cli.endsWith('whisper-cli.exe')).toBe(true);
    expect(paths?.model).toBe(join(root, WHISPER_MODEL_ASSET.fileName));
    // the zip was removed after unpacking; the model, bin and marker stay
    expect(readdirSync(root).sort()).toEqual(['bin', 'ggml-base.en.bin', 'installed.json']);
    // progress was reported while downloading
    expect(statuses.some((s) => s.state === 'downloading' && (s.progress?.length ?? 0) === 2)).toBe(
      true,
    );
    expect(statuses.some((s) => s.state === 'extracting')).toBe(true);
    expect(statuses.at(-1)?.state).toBe('ready');
  });

  it('a second launch finds the verified install on disk', async () => {
    const first = harness();
    first.setup.startDownload();
    await first.setup.whenIdle();
    const second = harness();
    expect(await second.setup.refresh()).toMatchObject({ state: 'ready', ready: true });
    expect(second.downloads).toEqual([]);
  });

  it('a checksum failure shows an error, keeps nothing and downloads nothing more', async () => {
    const { setup, downloads } = harness({ failOn: 'ggml-base.en.bin' });
    setup.startDownload();
    await setup.whenIdle();
    const status = setup.getStatus();
    expect(status).toMatchObject({ state: 'error', ready: false });
    expect(status.error).toContain('ggml-base.en.bin');
    expect(downloads).toHaveLength(2);
    expect(await setup.getPaths()).toBeNull();
  });

  it('after an error the owner can click Download again (nothing retries by itself)', async () => {
    const bad = harness({ failOn: 'whisper-bin-x64.zip' });
    bad.setup.startDownload();
    await bad.setup.whenIdle();
    expect(bad.setup.getStatus().state).toBe('error');
    expect(bad.downloads).toHaveLength(1);
    expect(bad.setup.startDownload()).toEqual({ ok: true });
    await bad.setup.whenIdle();
    expect(bad.downloads).toHaveLength(2);
  });

  it('refuses a second download while one runs', async () => {
    const { setup } = harness();
    expect(setup.startDownload()).toEqual({ ok: true });
    expect(setup.startDownload()).toMatchObject({ ok: false });
    await setup.whenIdle();
  });

  it('a cancelled download is not an error', async () => {
    const { setup } = harness({ failOn: 'whisper-bin-x64.zip', code: 'aborted' });
    setup.startDownload();
    await setup.whenIdle();
    expect(setup.getStatus()).toMatchObject({ state: 'not_installed', ready: false });
    expect(setup.getStatus().message).toContain('cancelled');
  });

  it('fails clearly when the zip has no whisper-cli.exe', async () => {
    const { setup } = harness({ emptyZip: true });
    setup.startDownload();
    await setup.whenIdle();
    expect(setup.getStatus()).toMatchObject({ state: 'error' });
    expect(setup.getStatus().error).toContain('whisper-cli.exe');
  });

  it('Remove deletes everything under <userData>/whisper and goes back to not installed', async () => {
    const { setup } = harness();
    setup.startDownload();
    await setup.whenIdle();
    expect(await setup.remove()).toEqual({ ok: true });
    expect(existsSync(root)).toBe(false);
    expect(setup.getStatus()).toMatchObject({ state: 'not_installed', ready: false });
    expect(await setup.getPaths()).toBeNull();
  });

  it('Remove refuses a folder that is not called whisper', async () => {
    const other = join(base, 'important');
    mkdirSync(other);
    writeFileSync(join(other, 'keep.txt'), 'keep');
    const setup = new VoiceSetup({
      rootDir: other,
      fetch: fetch,
      extract: () => Promise.resolve(),
      platform: 'win32',
      onChanged: () => undefined,
    });
    expect(await setup.remove()).toMatchObject({ ok: false });
    expect(existsSync(join(other, 'keep.txt'))).toBe(true);
  });

  it('is unsupported (and downloads nothing) on other platforms', async () => {
    const { setup, downloads } = harness({ platform: 'linux' });
    expect(setup.getStatus().state).toBe('unsupported');
    expect(setup.startDownload()).toMatchObject({ ok: false });
    expect(downloads).toEqual([]);
  });

  it('is switched off with a reason (the Store edition): unsupported, no download, nothing on the network', async () => {
    const { setup, downloads } = harness({ unavailableReason: STORE_VOICE_MESSAGE });
    expect(setup.getStatus()).toEqual({
      state: 'unsupported',
      message: STORE_VOICE_MESSAGE,
      ready: false,
    });
    expect(setup.startDownload()).toEqual({ ok: false, error: STORE_VOICE_MESSAGE });
    expect((await setup.refresh()).ready).toBe(false);
    expect(downloads).toEqual([]);
  });

  it('locateWhisperCli prefers whisper-cli.exe, falls back to main.exe, and finds nested files', async () => {
    const dir = join(base, 'bin');
    mkdirSync(join(dir, 'a', 'b'), { recursive: true });
    expect(await locateWhisperCli(dir)).toBeNull();
    writeFileSync(join(dir, 'a', 'main.exe'), 'x');
    expect(await locateWhisperCli(dir)).toBe(join(dir, 'a', 'main.exe'));
    writeFileSync(join(dir, 'a', 'b', 'whisper-cli.exe'), 'x');
    expect(await locateWhisperCli(dir)).toBe(join(dir, 'a', 'b', 'whisper-cli.exe'));
  });
});

describe('the pinned download list', () => {
  it('lists the official whisper.cpp release zip and the ggerganov model, over https, with hashes', () => {
    expect(WHISPER_CLI_ASSET.url).toMatch(
      /^https:\/\/github\.com\/ggml-org\/whisper\.cpp\/releases\/download\/[^/]+\/whisper-bin-x64\.zip$/,
    );
    expect(WHISPER_MODEL_ASSET.url).toBe(
      'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin',
    );
    expect(WHISPER_MODEL_ASSET.sha1).toBe('137c40403d78fd54d454da0f9bd998f78703390c');
    expect(WHISPER_CLI_ASSET.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(WHISPER_MODEL_ASSET.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(VOICE_ASSETS.every((a) => a.bytes > 1_000_000)).toBe(true);
    expect(VOICE_ASSETS.map((a) => a.fileName)).toEqual([
      'whisper-bin-x64.zip',
      'ggml-base.en.bin',
    ]);
  });
});
