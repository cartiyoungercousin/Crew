import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '..', '..', '..');
const renderer = join(src, 'renderer');

const cache = new Map<string, string>();
const read = (file: string): string => {
  let text = cache.get(file);
  if (text === undefined) {
    text = readFileSync(file, 'utf8');
    cache.set(file, text);
  }
  return text;
};
const rel = (file: string): string => relative(renderer, file).replace(/\\/g, '/');

const STATIC_IMPORT =
  /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^'"\n]*?from\s*)?['"]([^'"]+)['"]/g;
const EXTS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith('@shared/')
    ? join(src, 'shared', spec.slice('@shared/'.length))
    : spec.startsWith('.')
      ? resolve(dirname(from), spec)
      : null;
  if (!base) return null;
  for (const ext of ['', ...EXTS]) {
    const candidate = base + ext;
    if (existsSync(candidate) && statSync(candidate).isFile() && /\.(ts|tsx)$/.test(candidate))
      return candidate;
  }
  return null;
}

interface Closure {
  files: Set<string>;
  external: Map<string, string>;
}

function closure(entries: string[]): Closure {
  const files = new Set<string>();
  const external = new Map<string, string>();
  const queue = entries.map((e) => join(renderer, e));
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    for (const match of read(file).matchAll(STATIC_IMPORT)) {
      const spec = match[1]!;
      const target = resolveImport(file, spec);
      if (target) queue.push(target);
      else if (!spec.startsWith('.') && !spec.startsWith('@shared/') && !external.has(spec))
        external.set(spec, rel(file));
    }
  }
  return { files, external };
}

const pro = closure(['office/pro/ProApp.tsx', 'office/main.tsx']);
const strip = closure(['strip/main.tsx']);
const proFiles = [...pro.files].map(rel);

describe('Professional mode never loads the 3D office', () => {
  it('imports no 3D library, in the console or in the status strip', () => {
    for (const graph of [pro, strip]) {
      const heavy = [...graph.external.keys()].filter((p) => /^three($|\/)|^@pixiv\//.test(p));
      expect(heavy, `3D packages reached from ${heavy.map((p) => graph.external.get(p))}`).toEqual(
        [],
      );
    }
  });

  it('reaches none of the scene, character, avatar, house or overlay code', () => {
    const forbidden = [
      /^office\/OfficeController\.ts$/,
      /^office\/scene\/(?!alarmClockDraw\.ts$|deskProps\.ts$)/,
      /^office\/character\/(?!assign\.ts$)/,
      /^office\/avatar\//,
      /^office\/gags\//,
      /^office\/remote\//,
      /^office\/handoff\//,
      /^house\//,
      /^overlay\//,
    ];
    const reached = proFiles.filter((f) => forbidden.some((re) => re.test(f)));
    expect(reached).toEqual([]);
    expect(strip.files.size).toBeGreaterThan(5);
    expect([...strip.files].map(rel).filter((f) => forbidden.some((re) => re.test(f)))).toEqual([]);
  });

  it('starts none of the playful systems: music, the audio engine, the house, reactions, the backdrop', () => {
    const forbidden = [
      /^office\/audio\/(AudioSystem|AudioEngine|MusicDirector|warm\/)/,
      /^office\/ui\/HouseHost\.tsx$/,
      /^office\/ui\/Hud\.tsx$/,
      /^office\/ui\/StatePreviewPanel\.tsx$/,
      /^office\/ui\/EmptyOffice\.tsx$/,
      /^office\/ui\/HintBar\.tsx$/,
      /^office\/ui\/Onboarding\.tsx$/,
      /^office\/ui\/CharacterPicker\.tsx$/,
      /^office\/ui\/CharactersSettings\.tsx$/,
      /^office\/ui\/OwnerAvatarSettings\.tsx$/,
      /^office\/ui\/DeskBuddiesSettings\.tsx$/,
      /^office\/ui\/wrapped\/(?!wrappedState\.ts$)/,
      /^office\/ui\/roomStyle\//,
      /^office\/ui\/audio\/(AudioOnboarding|AudioSettings|MuteButton)/,
    ];
    expect(proFiles.filter((f) => forbidden.some((re) => re.test(f)))).toEqual([]);
  });

  it('draws no Beans, wallet, shop, achievement, rank or reward component', () => {
    const components = proFiles.filter(
      (f) => /\.tsx$/.test(f) && /(^|\/)beans\//.test(f.replace('shared/beans', 'beans')),
    );
    expect(components).toEqual([]);
    const text = [...pro.files]
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => ({ f: rel(f), text: read(f) }));
    for (const { f, text: body } of text) {
      expect(body, f).not.toMatch(
        /WalletChip|WalletPanel|AchievementToasts|RankMug|RankSection|RankMoments|useRank|home\/ranks|Visit your house|hud-home|openScreen\('wallet'\)/,
      );
    }
  });
});

describe('the interface is chosen in main.tsx, by import', () => {
  const main = read(join(renderer, 'office', 'main.tsx'));

  it('imports the illustrated office and the console only dynamically, so one never loads for the other', () => {
    expect(main).toMatch(/await import\('\.\/pro\/ProApp'\)/);
    expect(main).toMatch(/await import\('\.\/App'\)/);
    const statics = [...main.matchAll(STATIC_IMPORT)].map((m) => m[1]);
    expect(statics.some((s) => /\/App$|ProApp|OfficeController/.test(s!))).toBe(false);
  });

  it('keeps the office the only importer of the controller, the Crew toolbar and the house host', () => {
    const importers = (name: RegExp): string[] =>
      [...pro.files]
        .filter((f) => [...read(f).matchAll(STATIC_IMPORT)].some((m) => name.test(m[1]!)))
        .map(rel);
    expect(importers(/OfficeController$/)).toEqual([]);
    expect(importers(/\/Hud$/)).toEqual([]);
    expect(importers(/HouseHost$/)).toEqual([]);
  });

  it('the portrait drawer is loaded only outside Professional mode', () => {
    const sticker = read(join(renderer, 'office', 'ui', 'AgentSticker.tsx'));
    expect(sticker).toMatch(/dataset\['mode'\] !== 'pro'/);
    expect(sticker).toMatch(/import\('\.\.\/character\/characterPortrait'\)/);
    expect(sticker).not.toMatch(/from '\.\.\/character\/characterPortrait'/);
  });

  it('Professional mode has a status strip window instead of overlay windows', () => {
    const windows = read(join(src, 'main', 'windows.ts'));
    expect(windows).toMatch(/getEnabled: \(\) => boolean = \(\) => true/);
    expect(windows).toMatch(/this\.getEnabled\(\)/);
    const index = read(join(src, 'main', 'index.ts'));
    expect(index).toMatch(/\(\) => uiMode !== 'pro'/);
    expect(index).toMatch(/strip\?\.setVisible\(visible && uiMode === 'pro'/);
  });
});
