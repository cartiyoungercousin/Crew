// Static guards for the Crew House freezes (the user's report: the house froze again and again on
// an 8 GB M1).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const rendererRoot = join(here, '..');

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}
const read = (...parts: string[]): string =>
  strip(readFileSync(join(rendererRoot, ...parts), 'utf8'));

function method(text: string, name: string): string {
  const start = text.search(new RegExp(`\\n\\s+(?:private |public )?${name}\\(`));
  expect(start, `${name} is declared`).toBeGreaterThanOrEqual(0);
  const open = text.indexOf('{', text.indexOf(')', start));
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error(`${name} is not closed`);
}

describe('Crew House does not freeze on what it does all the time', () => {
  const scene = read('house', 'HouseScene.ts');

  it('the house draws through a composer that keeps a lean "off" (no step down recompiles the scene)', () => {
    expect(scene).toMatch(/new PostFx\([^)]*\{\s*leanOff:\s*true\s*\}\)/);
    expect(scene).toMatch(/antialias:\s*false/);
  });

  it('hidden, the house suspends its composer; the office paused behind it suspends its own', () => {
    expect(method(scene, 'setHidden')).toMatch(/this\.post\.setSuspended\(hidden\)/);
    const office = read('office', 'scene', 'OfficeScene.ts');
    const setPaused = method(office, 'setPaused');
    expect(setPaused).toMatch(/this\.paused = paused;/);
    expect(setPaused).toMatch(/this\.post\.setSuspended\(paused\)/);
  });

  it('a quality change resizes only when the size or pixel ratio really changed', () => {
    const apply = method(scene, 'applyQuality');
    expect(apply).toMatch(
      /if \(ratio !== this\.renderer\.getPixelRatio\(\)\) this\.renderer\.setPixelRatio\(ratio\)/,
    );
    expect(method(scene, 'resize')).toMatch(
      /if \(s\.w !== w \|\| s\.h !== h \|\| s\.ratio !== ratio\)/,
    );
  });

  it('the shadows are faded, never switched off, at graphics off', () => {
    const lighting = method(read('house', 'lighting', 'HouseLighting.ts'), 'setQuality');
    expect(lighting).toMatch(/renderer\.shadowMap\.enabled = true;/);
    expect(lighting).toMatch(/this\.key\.castShadow = true;/);
    expect(lighting).toMatch(/this\.key\.shadow\.intensity = on \? 1 : 0;/);
  });

  it('a camera switch never builds the post chain again', () => {
    const post = read('office', 'scene', 'style', 'postFx.ts');
    const setCamera = method(post, 'setCamera');
    expect(setCamera).not.toMatch(/build|dispose|sync/);
    expect(setCamera).toMatch(/p\.render\.camera = camera/);
  });

  it('a doorway or a stair never dresses the rooms again (it cost a hitch, and the TV went off)', () => {
    const controller = read('house', 'HouseController.ts');
    expect(controller).toMatch(
      /this\.world\.onChange = \(\) => this\.scene\.lighting\.invalidateShadows\(\);/,
    );
    expect(controller).toMatch(/this\.world\.onFurniture = \(\) => \{/);
  });

  it('the street’s shader programs are linked ahead of time when the house is built', () => {
    expect(read('house', 'HouseController.ts')).toMatch(/void this\.scene\.warm\(\);/);
    expect(method(scene, 'warm')).toMatch(/compileAsync\(/);
  });
});
