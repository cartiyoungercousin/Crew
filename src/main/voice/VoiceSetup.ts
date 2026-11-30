import { promises as fsp } from 'node:fs';
import { basename, join } from 'node:path';
import {
  VOICE_ASSETS,
  WHISPER_CLI_ASSET,
  WHISPER_MODEL_ASSET,
  WHISPER_RELEASE_TAG,
  type VoiceAsset,
  type VoiceDownloadProgress,
  type VoiceSetupStatus,
} from '@shared/voice';
import type { SimpleResult } from '@shared/ipc';
import { logError } from '../log';
import { downloadVerified, type DownloadResult } from './downloader';

export interface VoiceSetupDeps {
  rootDir: string;
  fetch: typeof fetch;
  extract: (zip: string, destDir: string) => Promise<void>;
  platform: NodeJS.Platform;
  unavailableReason?: string;
  onChanged: (status: VoiceSetupStatus) => void;
  download?: typeof downloadVerified;
}

// What the marker file records after a verified install.
interface InstalledMarker {
  release: string;
  modelSha1: string;
}

export const STORE_VOICE_MESSAGE =
  'Voice input is not part of the Microsoft Store edition: the Store does not allow an app to download and run an extra program. It is in the installer from the Crew website.';

const CLI_NAMES = ['whisper-cli.exe', 'main.exe']; // older releases call the program main.exe

export async function locateWhisperCli(dir: string): Promise<string | null> {
  const found: string[] = [];
  async function walk(current: string, depth: number): Promise<void> {
    if (depth > 4) return;
    let entries;
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else if (CLI_NAMES.includes(entry.name.toLowerCase())) found.push(full);
    }
  }
  await walk(dir, 0);
  for (const name of CLI_NAMES) {
    const hit = found.find((f) => basename(f).toLowerCase() === name);
    if (hit) return hit;
  }
  return null;
}

export class VoiceSetup {
  private busy: 'downloading' | 'extracting' | null = null;
  private lastError: string | null = null;
  private note: string | null = null;
  private progress: VoiceDownloadProgress[] = [];
  private installed = false;
  private abort: AbortController | null = null;
  private job: Promise<void> = Promise.resolve();
  private lastBroadcast = 0;

  constructor(private readonly deps: VoiceSetupDeps) {}

  private get binDir(): string {
    return join(this.deps.rootDir, 'bin');
  }
  private get markerPath(): string {
    return join(this.deps.rootDir, 'installed.json');
  }
  private pathOf(asset: VoiceAsset): string {
    return join(this.deps.rootDir, asset.fileName);
  }

  getStatus(): VoiceSetupStatus {
    if (this.deps.unavailableReason) {
      return { state: 'unsupported', message: this.deps.unavailableReason, ready: false };
    }
    if (this.deps.platform !== 'win32') {
      return {
        state: 'unsupported',
        message: 'Voice input setup is only available on Windows in this build.',
        ready: false,
      };
    }
    if (this.busy === 'downloading') {
      const done = this.progress.reduce((sum, p) => sum + p.received, 0);
      const total = VOICE_ASSETS.reduce((sum, a) => sum + a.bytes, 0);
      return {
        state: 'downloading',
        message: `Downloading… ${Math.min(100, Math.floor((done / total) * 100))}%`,
        progress: this.progress.map((p) => ({ ...p })),
        ready: false,
      };
    }
    if (this.busy === 'extracting') {
      return { state: 'extracting', message: 'Unpacking whisper.cpp…', ready: false };
    }
    if (this.lastError) {
      return { state: 'error', message: this.lastError, error: this.lastError, ready: false };
    }
    if (this.installed) {
      return { state: 'ready', message: 'Ready. Voice files are installed.', ready: true };
    }
    return {
      state: 'not_installed',
      message: this.note ?? 'Voice input is not set up. Nothing has been downloaded.',
      ready: false,
    };
  }

  async refresh(): Promise<VoiceSetupStatus> {
    this.installed = await this.checkInstalled();
    return this.getStatus();
  }

  private async checkInstalled(): Promise<boolean> {
    if (this.deps.unavailableReason || this.deps.platform !== 'win32') return false;
    try {
      const marker = JSON.parse(await fsp.readFile(this.markerPath, 'utf8')) as InstalledMarker;
      if (marker.release !== WHISPER_RELEASE_TAG || marker.modelSha1 !== WHISPER_MODEL_ASSET.sha1) {
        return false;
      }
      const model = await fsp.stat(this.pathOf(WHISPER_MODEL_ASSET));
      if (model.size !== WHISPER_MODEL_ASSET.bytes) return false;
      return (await locateWhisperCli(this.binDir)) !== null;
    } catch {
      return false;
    }
  }

  async getPaths(): Promise<{ cli: string; model: string } | null> {
    if (!this.installed) return null;
    const cli = await locateWhisperCli(this.binDir);
    return cli ? { cli, model: this.pathOf(WHISPER_MODEL_ASSET) } : null;
  }

  private emit(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastBroadcast < 200) return;
    this.lastBroadcast = now;
    this.deps.onChanged(this.getStatus());
  }

  startDownload(): SimpleResult {
    if (this.deps.unavailableReason || this.deps.platform !== 'win32')
      return { ok: false, error: this.getStatus().message };
    if (this.busy) return { ok: false, error: 'A download is already running.' };
    this.busy = 'downloading';
    this.lastError = null;
    this.note = null;
    this.progress = VOICE_ASSETS.map((a) => ({ assetId: a.id, received: 0, total: a.bytes }));
    this.abort = new AbortController();
    this.emit(true);
    this.job = this.run(this.abort.signal).catch((error) => {
      logError('voice setup failed unexpectedly:', error);
      this.busy = null;
      this.lastError = 'Setup failed unexpectedly. Try again.';
      this.emit(true);
    });
    return { ok: true };
  }

  // Resolves when the running job (if any) has finished. For tests.
  whenIdle(): Promise<void> {
    return this.job;
  }

  cancel(): SimpleResult {
    if (this.busy !== 'downloading' || !this.abort) return { ok: true };
    this.abort.abort();
    return { ok: true };
  }

  private async run(signal: AbortSignal): Promise<void> {
    const download = this.deps.download ?? downloadVerified;
    try {
      await fsp.mkdir(this.deps.rootDir, { recursive: true });
      for (const asset of VOICE_ASSETS) {
        const dest = this.pathOf(asset);
        if (asset.id === 'whisper-cli' && (await locateWhisperCli(this.binDir))) {
          this.setReceived(asset.id, asset.bytes);
          continue; // the program is already unpacked
        }
        if (asset.id === 'model' && (await this.hasVerifiedFile(dest, asset))) {
          this.setReceived(asset.id, asset.bytes);
          continue; // only renamed into place after its checks passed
        }
        const result: DownloadResult = await download(asset, dest, {
          fetch: this.deps.fetch,
          signal,
          onProgress: (received) => {
            this.setReceived(asset.id, received);
            this.emit();
          },
        });
        if (!result.ok) {
          this.busy = null;
          if (result.code === 'aborted') {
            this.note = 'The download was cancelled.';
          } else {
            this.lastError = `${asset.fileName}: ${result.error}`;
          }
          this.emit(true);
          return;
        }
      }

      this.busy = 'extracting';
      this.emit(true);
      if (!(await locateWhisperCli(this.binDir))) {
        const tmp = join(this.deps.rootDir, 'bin.tmp');
        await fsp.rm(tmp, { recursive: true, force: true });
        await fsp.mkdir(tmp, { recursive: true });
        await this.deps.extract(this.pathOf(WHISPER_CLI_ASSET), tmp);
        await fsp.rm(this.binDir, { recursive: true, force: true });
        await fsp.rename(tmp, this.binDir);
      }
      if (!(await locateWhisperCli(this.binDir))) {
        await fsp.rm(this.binDir, { recursive: true, force: true });
        this.busy = null;
        this.lastError = 'The whisper.cpp download did not contain whisper-cli.exe.';
        this.emit(true);
        return;
      }
      await fsp.rm(this.pathOf(WHISPER_CLI_ASSET), { force: true });
      const marker: InstalledMarker = {
        release: WHISPER_RELEASE_TAG,
        modelSha1: WHISPER_MODEL_ASSET.sha1 ?? '',
      };
      await fsp.writeFile(this.markerPath, JSON.stringify(marker));
      this.installed = true;
      this.busy = null;
      this.emit(true);
    } catch (error) {
      logError('voice setup failed:', error);
      this.busy = null;
      this.lastError = `Setup failed: ${error instanceof Error ? error.message : String(error)}`;
      this.emit(true);
    }
  }

  private setReceived(id: VoiceAsset['id'], received: number): void {
    this.progress = this.progress.map((p) => (p.assetId === id ? { ...p, received } : p));
  }

  private async hasVerifiedFile(path: string, asset: VoiceAsset): Promise<boolean> {
    try {
      return (await fsp.stat(path)).size === asset.bytes;
    } catch {
      return false;
    }
  }

  async remove(): Promise<SimpleResult> {
    if (this.busy) {
      return { ok: false, error: 'Wait for the download to finish or cancel it first.' };
    }
    if (basename(this.deps.rootDir) !== 'whisper') {
      return { ok: false, error: 'Refusing to delete an unexpected folder.' };
    }
    try {
      await fsp.rm(this.deps.rootDir, { recursive: true, force: true });
    } catch (error) {
      return {
        ok: false,
        error: `Could not remove the files: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    this.installed = false;
    this.lastError = null;
    this.note = 'Voice files removed.';
    this.emit(true);
    return { ok: true };
  }
}
