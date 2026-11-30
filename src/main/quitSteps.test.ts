import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The quit steps in index.ts (will-quit)

const index = readFileSync(join(__dirname, 'index.ts'), 'utf8');
const quit = index.slice(index.indexOf("app.on('will-quit'"));

describe('will-quit', () => {
  it.each([
    'discovery',
    'deliverableRequests',
    'engineMonitor',
    'transcriptWatcher',
    'engineWatchers',
    'externalSessions',
    'transcriptTailer',
    'offTrack',
    'queue',
    'manager',
  ])('disposes %s before the database closes', (name) => {
    const at = quit.indexOf(`() => ${name}?.dispose()`);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(quit.indexOf('() => db?.close()'));
  });
});
