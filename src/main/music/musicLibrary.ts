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

  // Scan again now. Two calls at once share one scan.
  async rescan(): Promise<ScanResult> {
    const folder = this.folder();
    if (this.scanning) return this.scanning;
    const run = scanMusicFolder(folder)
      .then((result) => {
        this.scanned = result;
        return result;
      })
      .finally(() => {
        this.scanning = null;
      });
    this.scanning = run;
    return run;
  }

  clear(): MusicLibraryView {
    this.scanned = null;
    return EMPTY_LIBRARY;
  }

  lookup(id: string): { file: string; root: string } | null {
    const scan = this.scanned;
    if (!scan || !isMusicTrackId(id)) return null;
    const entry = scan.files.get(id);
    return entry ? { file: entry.file, root: scan.root } : null;
  }
}
