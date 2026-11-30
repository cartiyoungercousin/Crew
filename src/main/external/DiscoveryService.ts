import { DEFAULT_DISCOVERY_MODE, DISCOVERY_RECENT_MS, MAX_DERIVED_NAME } from '@shared/external';
import type { DiscoveryFolder, DiscoveryMode, ExternalDiscoverySummary } from '@shared/external';
import { comparablePath } from '@shared/paths';
import type { Scheduler } from '../agents/Scheduler';
import {
  folderContains,
  refreshSession,
  scanTranscripts,
  type DiscoveredSession,
  type ScanOptions,
} from './transcriptDiscovery';
import { pickSessionName } from './sessionName';
import type { LiveHint } from './transcriptDiscovery';

export const FULL_SCAN_MS = 30_000;
export const QUICK_REFRESH_MS = 3_000;
const SCAN_CAP = 16;
const CARD_NAMES = 3;

export interface DiscoverySink {
  ingestDiscovered(found: readonly DiscoveredSession[]): Promise<void>;
  dropDiscovered(): void;
  transcriptOnlyIds(): string[];
  followedIds?(): string[];
  isHooked(sessionId: string): boolean;
}

export interface DiscoveryAutoConnect {
  enabled(): boolean;
  connect(folders: string[]): Promise<void>;
}

export interface DiscoveryServiceOptions {
  scheduler: Scheduler;
  sink: DiscoverySink;
  getMode: () => DiscoveryMode;
  getRoomFolders: () => string[];
  root: string;
  configDir: string;
  now?: () => number;
  /** Crew's own agents' CLI session ids: never shown as terminal sessions */
  isOwnSession?: (sessionId: string) => boolean;
  /** Running Claude sessions by id, from Claude Code's own list (read-only) */
  liveSessions?: () => ReadonlyMap<string, LiveHint>;
  scan?: (options: ScanOptions) => Promise<DiscoveredSession[]>;
  refresh?: typeof refreshSession;
  isHooksInstalled?: () => boolean;
  autoConnect?: DiscoveryAutoConnect;
  log?: (line: string) => void;
}

export class DiscoveryService {
  private timer: unknown = null;
  private quickTimer: unknown = null;
  private disposed = false;
  private inflight: Promise<void> | null = null;
  private rescan = false;
  private readonly offered = new Set<string>();
  private last: DiscoveredSession[] = [];
  private lastMode: DiscoveryMode = DEFAULT_DISCOVERY_MODE;
  private lastNote = '';
  private readonly now: () => number;

  constructor(private readonly options: DiscoveryServiceOptions) {
    this.now = options.now ?? Date.now;
  }

  start(): void {
    if (this.timer !== null || this.disposed) return;
    void this.scanNow();
    this.armFull();
    this.armQuick();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) this.options.scheduler.clearTimeout(this.timer);
    if (this.quickTimer !== null) this.options.scheduler.clearTimeout(this.quickTimer);
    this.timer = null;
    this.quickTimer = null;
  }

  private armFull(): void {
    this.timer = this.options.scheduler.setTimeout(() => {
      void this.scanNow().finally(() => {
        if (!this.disposed) this.armFull();
      });
    }, FULL_SCAN_MS);
  }

  private armQuick(): void {
    this.quickTimer = this.options.scheduler.setTimeout(() => {
      void this.refreshShown().finally(() => {
        if (!this.disposed) this.armQuick();
      });
    }, QUICK_REFRESH_MS);
  }

  scanNow(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.inflight) {
      this.rescan = true;
      return this.inflight;
    }
    const run = async (): Promise<void> => {
      do {
        this.rescan = false;
        await this.scanOnce();
      } while (this.rescan && !this.disposed);
    };
    this.inflight = run().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /** One line for the log, only when it differs from the last one (the scan runs every 30 s) */
  private note(line: string): void {
    if (line === this.lastNote) return;
    this.lastNote = line;
    this.options.log?.(line);
  }

  private async scanOnce(): Promise<void> {
    try {
      const mode = this.options.getMode();
      this.lastMode = mode;
      if (mode === 'off') {
        this.last = [];
        this.options.sink.dropDiscovered();
        this.note('running sessions: not looked for (reading session files is switched off)');
        return;
      }
      const folders = mode === 'on' ? null : this.options.getRoomFolders();
      if (folders !== null && folders.length === 0) {
        this.last = [];
        this.options.sink.dropDiscovered();
        this.note(
          'running sessions: not looked for (the setting is "ask" and there is no room yet, so there is no folder to look in)',
        );
        return;
      }
      const scan = this.options.scan ?? scanTranscripts;
      const live = this.options.liveSessions?.();
      const found = await scan({
        root: this.options.root,
        configDir: this.options.configDir,
        now: this.now(),
        folders,
        cap: SCAN_CAP,
        ...(this.options.isOwnSession ? { isOwnSession: this.options.isOwnSession } : {}),
        ...(live ? { live } : {}),
      });
      if (this.disposed) return;
      this.last = found;
      this.note(
        `running sessions: ${found.length} found in ${this.options.root} ` +
          (mode === 'on'
            ? '(any folder; each is shown as a character)'
            : `(only the ${folders?.length ?? 0} room folders; the setting is "ask", so they are counted, not shown)`),
      );
      if (mode === 'on') {
        await this.options.sink.ingestDiscovered(found);
        await this.offerAutoConnect(found);
      } else {
        this.options.sink.dropDiscovered();
        // 'ask' makes no new characters
        const hooked = found.filter((s) => this.options.sink.isHooked(s.sessionId));
        if (hooked.length > 0) await this.options.sink.ingestDiscovered(hooked);
      }
    } catch {
      // a scan that fails is tried again in 30 s
    }
  }

  private async offerAutoConnect(found: readonly DiscoveredSession[]): Promise<void> {
    const auto = this.options.autoConnect;
    if (!auto || !auto.enabled()) return;
    const rooms = this.options.getRoomFolders();
    const folders: string[] = [];
    for (const s of found) {
      if (!s.cwd || rooms.some((r) => folderContains(r, s.cwd))) continue;
      const key = comparablePath(s.cwd);
      if (this.offered.has(key) || folders.some((f) => comparablePath(f) === key)) continue;
      folders.push(s.cwd);
    }
    if (folders.length === 0) return;
    for (const f of folders) this.offered.add(comparablePath(f));
    try {
      await auto.connect(folders);
    } catch {
      // nothing to do: the chips still offer the folder
    }
  }

  private async refreshShown(): Promise<void> {
    const mode = this.options.getMode();
    if (this.disposed || mode === 'off') return;
    const followed = this.options.sink.followedIds?.() ?? this.options.sink.transcriptOnlyIds();
    // in 'ask' only the hook sessions are characters, so only they are re-read
    const ids = new Set(
      mode === 'on' ? followed : followed.filter((id) => this.options.sink.isHooked(id)),
    );
    if (ids.size === 0) return;
    const refresh = this.options.refresh ?? refreshSession;
    const updated: DiscoveredSession[] = [];
    for (const session of this.last) {
      if (!ids.has(session.sessionId)) continue;
      const next = await refresh(
        {
          root: this.options.root,
          configDir: this.options.configDir,
          now: this.now(),
          ...(this.options.liveSessions ? { live: this.options.liveSessions() } : {}),
        },
        session,
      );
      if (next) updated.push(next);
    }
    if (this.disposed || updated.length === 0) return;
    const byId = new Map(updated.map((s) => [s.sessionId, s]));
    this.last = this.last.map((s) => byId.get(s.sessionId) ?? s);
    await this.options.sink.ingestDiscovered(updated);
  }

  // What the card and the hint need: per room folder, how many sessions were found and what they
  // are called
  summary(): ExternalDiscoverySummary {
    const folders = this.options.getRoomFolders();
    const out: DiscoveryFolder[] = [];
    for (const folder of folders) {
      // A session belongs to the DEEPEST room folder that holds it, so nested rooms do not count it
      // twice
      const inside = this.last.filter(
        (s) =>
          folderContains(folder, s.cwd) &&
          !folders.some(
            (other) =>
              comparablePath(other).length > comparablePath(folder).length &&
              folderContains(other, s.cwd),
          ),
      );
      if (inside.length === 0) continue;
      out.push({
        folder,
        count: inside.length,
        hooked: inside.filter((s) => this.options.sink.isHooked(s.sessionId)).length,
        names: inside.slice(0, CARD_NAMES).map((s) => displayName(s)),
      });
    }
    return {
      mode: this.options.getMode(),
      hooksInstalled: this.options.isHooksInstalled?.() ?? false,
      folders: out,
    };
  }

  // For tests: the mode of the latest scan.
  get latestMode(): DiscoveryMode {
    return this.lastMode;
  }
}

function displayName(s: DiscoveredSession): string {
  return pickSessionName({
    customTitle: s.meta.customTitle,
    aiTitle: s.meta.aiTitle,
    firstPrompt: s.meta.firstPrompt,
    cwd: s.cwd,
  }).base.slice(0, Math.max(MAX_DERIVED_NAME, 40));
}

export const RECENT_MS = DISCOVERY_RECENT_MS;
