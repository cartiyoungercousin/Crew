// Regression for the black square behind the wall clock

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { CLOCK_ALPHA_CUTOFF, clockFaceMaterial } from './clockFace';

const here = dirname(fileURLToPath(import.meta.url));
const strip = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('the wall clock face', () => {
  it('cuts out the transparent corners of its picture (alphaTest), so the wall shows through', () => {
    const map = new Texture();
    const m = clockFaceMaterial(map);
    expect(CLOCK_ALPHA_CUTOFF).toBeGreaterThan(0);
    expect(CLOCK_ALPHA_CUTOFF).toBeLessThan(1);
    expect(m.alphaTest).toBe(CLOCK_ALPHA_CUTOFF);
    expect(m.map).toBe(map);
  });

  it('is its own material each time (a theme repaint of the walls never touches it, and it never touches the shared ones)', () => {
    const map = new Texture();
    expect(clockFaceMaterial(map)).not.toBe(clockFaceMaterial(map));
  });

  it('is how room.ts builds the clock: the face never goes back to a plain material', () => {
    const room = strip(readFileSync(join(here, 'room.ts'), 'utf8'));
    const build = room.slice(
      room.indexOf('private buildClock'),
      room.indexOf('private buildMailSlot'),
    );
    expect(build).toMatch(/makeClockTexture\(\)/);
    expect(build).toMatch(/clockFaceMaterial\(map\)/);
    expect(build).not.toMatch(/toonMaterial\('#FFFFFF', \{ map/);
  });

  it('is not repainted by a theme: Room.setTheme names the wall, trim, panelling, curtain, floor and rug materials only', () => {
    const room = strip(readFileSync(join(here, 'room.ts'), 'utf8'));
    const body = room.slice(
      room.indexOf('  setTheme(theme: RoomTheme)'),
      room.indexOf('  private paintWall'),
    );
    expect(body).not.toMatch(/clock|face|alphaTest|transparent/i);
  });
});
