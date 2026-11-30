import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const FILES = ['stateCues.ts', 'stateScreenDraw.ts', 'StateScreen.ts', 'DeskCues.ts'];

describe('state cues stay read-only and local', () => {
  for (const name of FILES) {
    const source = readFileSync(join(here, name), 'utf8');
    it(`${name} makes no window.crew call and no request`, () => {
      expect(source).not.toMatch(/window\.crew/);
      expect(source).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|navigator\.sendBeacon/);
    });
    it(`${name} never starts a turn or reads a folder`, () => {
      expect(source).not.toMatch(/mintTicket|startTurn|sendMessage|startHandoff|broadcastMessage/);
      expect(source).not.toMatch(/node:fs|\.claude|APPDATA/);
    });
  }

  it('the pure rules import no three.js and no DOM', () => {
    const source = readFileSync(join(here, 'stateCues.ts'), 'utf8');
    expect(source).not.toMatch(/from 'three'/);
    expect(source).not.toMatch(/\bdocument\b|\bwindow\b/);
  });

  it('the controller hands the cues only the alert kind the label already wears', () => {
    const controller = readFileSync(join(here, '..', 'OfficeController.ts'), 'utf8');
    expect(controller).toContain('actor.setOffTrack(alert ? alert.kind : null)');
  });
});
