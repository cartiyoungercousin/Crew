import { describe, expect, it } from 'vitest';
import { ManualScheduler } from '../agents/Scheduler';
import { DiscoveryService, type DiscoverySink } from './DiscoveryService';
import type { DiscoveredSession } from './transcriptDiscovery';

const session = (id: string, cwd: string): DiscoveredSession =>
  ({
    sessionId: id,
    transcriptPath: `T/${id}.jsonl`,
    cwd,
    mtimeMs: 1,
    meta: {},
    activity: { state: 'idle' },
    subagents: [],
    team: [],
  }) as unknown as DiscoveredSession;

const sink = (): DiscoverySink => ({
  ingestDiscovered: () => Promise.resolve(),
  dropDiscovered: () => {},
  transcriptOnlyIds: () => [],
  isHooked: () => false,
});

function make(opts: {
  found: () => DiscoveredSession[];
  rooms: string[];
  enabled: () => boolean;
  connected: string[][];
  scanDelay?: () => Promise<void>;
  onScan?: () => void;
}) {
  return new DiscoveryService({
    scheduler: new ManualScheduler(),
    sink: sink(),
    getMode: () => 'on',
    getRoomFolders: () => opts.rooms,
    root: 'R',
    configDir: 'C',
    scan: async () => {
      opts.onScan?.();
      await opts.scanDelay?.();
      return opts.found();
    },
    autoConnect: {
      enabled: opts.enabled,
      connect: (folders) => {
        opts.connected.push(folders);
        return Promise.resolve();
      },
    },
  });
}

describe('DiscoveryService auto-connect', () => {
  it('hands over folders no room holds, once each, only when the setting is on', async () => {
    let on = false;
    const connected: string[][] = [];
    const svc = make({
      found: () => [
        session('a', 'C:\\Work\\release-prep'),
        session('b', 'C:\\Work\\release-prep'),
        session('c', 'C:\\Work\\app\\api'),
      ],
      rooms: ['C:\\Work\\app'],
      enabled: () => on,
      connected,
    });
    await svc.scanNow();
    expect(connected).toEqual([]);
    on = true;
    await svc.scanNow();
    expect(connected).toEqual([['C:\\Work\\release-prep']]);
    await svc.scanNow();
    expect(connected).toHaveLength(1); // not offered again
    svc.dispose();
  });
});

describe('DiscoveryService scanNow', () => {
  it('a request during a scan is not lost: one more scan runs after it', async () => {
    let scans = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const svc = make({
      found: () => [],
      rooms: [],
      enabled: () => false,
      connected: [],
      scanDelay: () => (scans === 1 ? gate : Promise.resolve()),
      onScan: () => void scans++,
    });
    const first = svc.scanNow();
    const second = svc.scanNow(); // a new file showed up mid-scan
    release();
    await Promise.all([first, second]);
    expect(scans).toBe(2);
    svc.dispose();
  });
});
