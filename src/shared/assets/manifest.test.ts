import { describe, expect, it } from 'vitest';
import {
  LICENSES,
  buildCredits,
  idForPath,
  isRejectedLicense,
  renderAssetsMd,
  validateEntry,
  validateManifest,
  type Manifest,
  type ManifestEntry,
} from './manifest';

const base: ManifestEntry = {
  id: 'audio/sfx/hover/tick_001',
  path: 'audio/sfx/hover/tick_001.ogg',
  kind: 'sfx',
  title: 'Tick',
  sourceUrl: 'https://kenney.nl/assets/interface-sounds',
  author: 'Kenney',
  license: 'CC0-1.0',
  shippable: true,
  status: 'ok',
};

describe('license policy', () => {
  it('rejects non-commercial and no-derivatives licenses', () => {
    for (const bad of [
      'CC-BY-NC-4.0',
      'CC-BY-ND-4.0',
      'CC-BY-NC-SA-4.0',
      'cc-by-nc',
      'Non-Commercial',
      'NonCommercial',
      'No-Derivatives',
    ]) {
      expect(isRejectedLicense(bad), bad).toBe(true);
    }
    for (const ok of Object.keys(LICENSES)) expect(isRejectedLicense(ok), ok).toBe(false);
  });

  it('accepts a good entry', () => {
    expect(validateEntry(base)).toEqual([]);
  });

  it('reports NC separately from "not on the allowlist"', () => {
    expect(validateEntry({ ...base, license: 'CC-BY-NC-4.0' }).join()).toMatch(/rejected/);
    expect(validateEntry({ ...base, license: 'WTFPL' }).join()).toMatch(/allowlist/);
  });

  it('requires a credit for CC-BY', () => {
    expect(validateEntry({ ...base, license: 'CC-BY-4.0' }).join()).toMatch(/credit/);
    expect(validateEntry({ ...base, license: 'CC-BY-4.0', credit: 'Tick by Someone' })).toEqual([]);
  });

  it('accepts Crew-Original (the own work of the project) but only when it ships', () => {
    expect(Object.keys(LICENSES)).toContain('Crew-Original');
    expect(LICENSES['Crew-Original']!.name).toBe('MIT, © Crew contributors');
    expect(validateEntry({ ...base, license: 'Crew-Original', author: 'Crew' })).toEqual([]);
    expect(
      validateEntry({ ...base, license: 'Crew-Original', author: 'Crew', shippable: false }).join(),
    ).toMatch(/shippable: true/);
    expect(isRejectedLicense('Crew-Original')).toBe(false);
  });

  it('forces Mixamo entries to be non-shippable', () => {
    expect(validateEntry({ ...base, license: 'Mixamo' }).join()).toMatch(/shippable: false/);
    expect(validateEntry({ ...base, license: 'Mixamo', shippable: false })).toEqual([]);
  });

  it('rejects incoming/, traversal and bad fields', () => {
    expect(validateEntry({ ...base, path: 'incoming/x.ogg' }).join()).toMatch(/incoming/);
    expect(validateEntry({ ...base, path: '../x.ogg' }).join()).toMatch(/bad path/);
    expect(validateEntry({ ...base, path: 'a\\b.ogg' }).join()).toMatch(/bad path/);
    expect(validateEntry({ ...base, id: '../x' }).join()).toMatch(/bad id/);
    expect(validateEntry({ ...base, kind: 'video' as never }).join()).toMatch(/kind/);
    expect(validateEntry({ ...base, sourceUrl: 'nope' }).join()).toMatch(/sourceUrl/);
    expect(validateEntry({ ...base, author: ' ' }).join()).toMatch(/author/);
  });
});

describe('validateManifest', () => {
  it('flags duplicate ids and paths', () => {
    const manifest: Manifest = { version: 1, entries: [base, { ...base }] };
    const errors = validateManifest(manifest).join('\n');
    expect(errors).toMatch(/duplicate id/);
    expect(errors).toMatch(/duplicate path/);
  });

  it('checks planned assets too', () => {
    const manifest: Manifest = {
      version: 1,
      entries: [],
      planned: [
        {
          title: 'X',
          sourceUrl: 'https://x.test',
          author: 'A',
          license: 'CC-BY-ND-4.0',
          shippable: true,
        },
      ],
    };
    expect(validateManifest(manifest).join()).toMatch(/not allowed/);
  });
});

describe('generators', () => {
  const manifest: Manifest = {
    version: 1,
    entries: [
      base,
      {
        ...base,
        id: 'audio/sfx/hover/tick_002',
        path: 'audio/sfx/hover/tick_002.ogg',
        pack: 'Kenney Interface Sounds',
      },
      {
        ...base,
        id: 'audio/sfx/hover/tick_004',
        path: 'audio/sfx/hover/tick_004.ogg',
        pack: 'Kenney Interface Sounds',
      },
      {
        ...base,
        id: 'textures/x',
        path: 'textures/x.jpg',
        kind: 'texture',
        license: 'CC-BY-4.0',
        credit: 'X by Y',
        title: 'X | tex',
      },
      { ...base, id: 'models/m', path: 'models/m.glb', kind: 'model', status: 'needed' },
      {
        ...base,
        id: 'mixamo/walk',
        path: 'mixamo/walk.fbx',
        kind: 'animation',
        license: 'Mixamo',
        shippable: false,
      },
    ],
  };

  it('credits collapse by pack, required first, and skip non-shippable and needed', () => {
    const { credits } = buildCredits(manifest);
    expect(credits[0]).toMatchObject({ license: 'CC-BY-4.0', required: true, credit: 'X by Y' });
    const pack = credits.find((c) => c.name === 'Kenney Interface Sounds');
    expect(pack?.count).toBe(2);
    expect(credits.some((c) => c.license === 'Mixamo')).toBe(false);
    expect(credits.some((c) => c.name === 'Tick' && c.count === 1)).toBe(true);
    expect(credits.length).toBe(3);
  });

  it('ASSETS.md is deterministic, lists needed assets and escapes table pipes', () => {
    const md = renderAssetsMd(manifest);
    expect(md).toBe(renderAssetsMd(manifest));
    expect(md).toMatch(/## Assets needed/);
    expect(md).toMatch(/`models\/m` \(model\)/);
    expect(md).toContain('X \\| tex');
    expect(md).not.toContain('\r');
  });

  it('ASSETS.md separates Crew-original work (not CC0) from derived works that credit their CC0 parts', () => {
    const own: Manifest = {
      version: 1,
      entries: [
        {
          ...base,
          id: 'environment/poolTable/poolTable',
          path: 'environment/poolTable/poolTable.glb',
          kind: 'model',
          title: 'Kit-bash poolTable: original geometry',
          author: 'Crew (original geometry)',
          license: 'Crew-Original',
          note: 'Original Crew geometry, built from primitives. All rights reserved.',
        },
        {
          ...base,
          id: 'environment/gameNook/gameNook',
          path: 'environment/gameNook/gameNook.glb',
          kind: 'model',
          title: 'Kit-bash gameNook: Kenney Furniture Kit parts + original geometry',
          author: 'Kenney + Crew',
          license: 'CC0-1.0',
          note: 'Derived work: kit-bashed from CC0 parts. The arrangement is Crew-original.',
        },
        {
          ...base,
          id: 'ui/catalog/poolTable',
          path: 'ui/catalog/poolTable.webp',
          kind: 'ui',
          title: 'Catalog thumbnail: Pool Table',
          author: 'Crew (rendered with Blender)',
          license: 'Crew-Original',
        },
      ],
    };
    const md = renderAssetsMd(own);
    expect(md).toContain('| Crew-Original | [MIT, © Crew contributors]');
    expect(md).toContain('## Crew-original (2 assets)');
    expect(md).toContain('(1 model, no third-party parts)');
    const [crew, derived] = [md.indexOf('## Crew-original'), md.indexOf('## Derived works')];
    expect(derived).toBeGreaterThan(-1);
    expect(md.slice(derived, crew)).toContain('gameNook');
    expect(md.slice(derived, crew)).not.toContain('poolTable');
    expect(md.slice(crew)).toContain('poolTable');
    expect(md.slice(crew)).not.toContain('gameNook');
    expect(buildCredits(own).credits.some((c) => c.license === 'Crew-Original')).toBe(true);
  });

  it('lists procedural (code-made) art as a logged exception and validates it', () => {
    const procedural = [
      { title: 'Toy props', source: 'src/props.ts', note: 'primitives, no file' },
    ];
    const md = renderAssetsMd({ ...manifest, procedural });
    expect(md).toMatch(/## Procedural assets/);
    expect(md).toContain('**Toy props** (`src/props.ts`): primitives, no file');
    expect(renderAssetsMd(manifest)).not.toMatch(/Procedural assets/);
    expect(validateManifest({ ...manifest, procedural })).toEqual([]);
    const bad = [{ title: 'Toy', source: '', note: 'x' }];
    expect(validateManifest({ ...manifest, procedural: bad }).join('\n')).toMatch(
      /procedural "Toy"/,
    );
  });

  it('idForPath drops the extension only', () => {
    expect(idForPath('audio/music/a.b.mp3')).toBe('audio/music/a.b');
    expect(idForPath('audio/x')).toBe('audio/x');
  });
});
