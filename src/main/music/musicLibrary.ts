import { EMPTY_LIBRARY, isMusicTrackId, type MusicLibraryView } from '@shared/music/types';
import { scanMusicFolder, type ScanResult } from './musicScan';

export class MusicLibrary {
  private scanned: ScanResult | null = null;
  private scanning: Promise<ScanResult> | null = null;

  constructor(private readonly folder: () => string) {}

  async view(): Promise<MusicLibraryView> {
    const wanted = this.folder();
    if (this.scanned && this.scanned.view.folder === wanted) return this.scanned.view;
    return (await this.rescan()).view;
  }

  async rescan(): Promise<ScanResult> {
    const folder = this.folder();
    const inFlight = this.scanning;
    if (inFlight && this.scanningFolder === folder) return inFlight;
    const run = (inFlight ? inFlight.catch(() => null) : Promise.resolve(null))
      .then(() => scanMusicFolder(folder))
      .then((result) => {
        // the folder was changed or cleared while this ran: keep what is there (a newer scan or
        // nothing)
        if (this.folder() === folder) this.scanned = result;
        return result;
      })
      .finally(() => {
        if (this.scanning === run) {
          this.scanning = null;
          this.scanningFolder = null;
        }
      });
    this.scanning = run;
    this.scanningFolder = folder;
    return run;
  }

  clear(): MusicLibraryView {
    this.scanned = null;
    return EMPTY_LIBRARY;
  }

  private scanningFolder: string | null = null;

  lookup(id: string): { file: string; root: string } | null {
    const scan = this.scanned;
    if (!scan || !isMusicTrackId(id)) return null;
    const entry = scan.files.get(id);
    return entry ? { file: entry.file, root: scan.root } : null;
  }
}
