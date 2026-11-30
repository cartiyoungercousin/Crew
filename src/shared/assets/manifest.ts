export const ASSET_KINDS = [
  'music',
  'sfx',
  'texture',
  'model',
  'character',
  'animation',
  'ui',
  'font',
] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export type AssetStatus = 'ok' | 'needed';

export interface ManifestEntry {
  /** Stable id: the path under assets/ without its extension, e.g. "audio/sfx/hover/tick_001" */
  id: string;
  path: string;
  kind: AssetKind;
  title: string;
  sourceUrl: string;
  author: string;
  license: string;
  shippable: boolean;
  // Credit line for the About screen (required for licenses that demand attribution).
  credit?: string;
  // Group name (a pack or a source): the credits list collapses by it.
  pack?: string;
  note?: string;
  status: AssetStatus;
}

/** An asset the project intends to use but has not imported yet (license info is manifest-ready) */
export interface PlannedAsset {
  title: string;
  sourceUrl: string;
  author: string;
  license: string;
  shippable: boolean;
  note?: string;
}

export interface ProceduralAsset {
  title: string;
  source: string;
  note: string;
}

export interface Manifest {
  version: 1;
  planned?: PlannedAsset[];
  procedural?: ProceduralAsset[];
  entries: ManifestEntry[];
}

export interface LicenseInfo {
  name: string;
  url: string;
  /** Attribution is a condition of the license (a credit line must be shown) */
  requiresCredit: boolean;
  forceShippable?: boolean;
}

export const LICENSES: Readonly<Record<string, LicenseInfo>> = {
  'CC0-1.0': {
    name: 'CC0 1.0 Universal',
    url: 'https://creativecommons.org/publicdomain/zero/1.0/',
    requiresCredit: false,
  },
  'CC-BY-4.0': {
    name: 'CC BY 4.0',
    url: 'https://creativecommons.org/licenses/by/4.0/',
    requiresCredit: true,
  },
  'OFL-1.1': {
    name: 'SIL Open Font License 1.1',
    url: 'https://openfontlicense.org/open-font-license-official-text/',
    requiresCredit: false,
  },
  'Crew-Original': {
    name: 'MIT, © Crew contributors',
    url: 'https://github.com/cartiyoungercousin/Crew',
    requiresCredit: false,
    forceShippable: true,
  },
  // Mixamo animations may be used in projects but the raw files must not be redistributed
  Mixamo: {
    name: 'Mixamo (Adobe) terms',
    url: 'https://www.mixamo.com/#/faq',
    requiresCredit: false,
    forceShippable: false,
  },
};

const REJECTED_LICENSE = /(^|[-_ ])(nc|nd)([-_ ]|$)|non-?commercial|no-?deriv/i;

export function isRejectedLicense(license: string): boolean {
  return REJECTED_LICENSE.test(license);
}

const ID_PATTERN = /^[a-z0-9][A-Za-z0-9_./-]*$/;

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Problems with one entry (an empty list means it is fine) */
export function validateEntry(entry: ManifestEntry): string[] {
  const where = `entry "${String(entry.id)}"`;
  const errors: string[] = [];
  if (!nonEmpty(entry.id) || !ID_PATTERN.test(entry.id) || entry.id.includes('..')) {
    errors.push(`${where}: bad id`);
  }
  if (
    !nonEmpty(entry.path) ||
    entry.path.includes('\\') ||
    entry.path.startsWith('/') ||
    entry.path.split('/').some((s) => s === '' || s === '.' || s === '..')
  ) {
    errors.push(`${where}: bad path "${String(entry.path)}"`);
  } else if (entry.path.split('/')[0] === 'incoming') {
    errors.push(`${where}: assets/incoming must never be listed (it never ships)`);
  }
  if (!ASSET_KINDS.includes(entry.kind)) errors.push(`${where}: unknown kind "${entry.kind}"`);
  if (!nonEmpty(entry.title)) errors.push(`${where}: missing title`);
  if (!nonEmpty(entry.author)) errors.push(`${where}: missing author`);
  if (!nonEmpty(entry.sourceUrl) || !/^https?:\/\//.test(entry.sourceUrl)) {
    errors.push(`${where}: sourceUrl must be an http(s) URL`);
  }
  if (typeof entry.shippable !== 'boolean') errors.push(`${where}: shippable must be true/false`);
  if (entry.status !== 'ok' && entry.status !== 'needed') {
    errors.push(`${where}: status must be "ok" or "needed"`);
  }

  const license = LICENSES[entry.license];
  if (isRejectedLicense(String(entry.license))) {
    errors.push(
      `${where}: license "${entry.license}" is non-commercial / no-derivatives, rejected`,
    );
  } else if (!license) {
    errors.push(
      `${where}: license "${String(entry.license)}" is not on the allowlist (${Object.keys(LICENSES).join(', ')})`,
    );
  } else {
    if (license.requiresCredit && !nonEmpty(entry.credit)) {
      errors.push(`${where}: license ${entry.license} requires a credit line`);
    }
    if (license.forceShippable !== undefined && entry.shippable !== license.forceShippable) {
      errors.push(
        `${where}: license ${entry.license} requires shippable: ${license.forceShippable}`,
      );
    }
  }
  return errors;
}

export function validateManifest(manifest: Manifest): string[] {
  const errors: string[] = [];
  if (manifest.version !== 1) errors.push('manifest version must be 1');
  if (!Array.isArray(manifest.entries)) return [...errors, 'manifest.entries must be a list'];
  const ids = new Set<string>();
  const paths = new Set<string>();
  for (const entry of manifest.entries) {
    errors.push(...validateEntry(entry));
    if (ids.has(entry.id)) errors.push(`duplicate id "${entry.id}"`);
    if (paths.has(entry.path)) errors.push(`duplicate path "${entry.path}"`);
    ids.add(entry.id);
    paths.add(entry.path);
  }
  for (const planned of manifest.planned ?? []) {
    const where = `planned "${planned.title}"`;
    if (isRejectedLicense(planned.license) || !LICENSES[planned.license]) {
      errors.push(`${where}: license "${planned.license}" is not allowed`);
    }
    if (!nonEmpty(planned.author) || !nonEmpty(planned.sourceUrl)) {
      errors.push(`${where}: needs author and sourceUrl`);
    }
  }
  for (const item of manifest.procedural ?? []) {
    if (!nonEmpty(item.title) || !nonEmpty(item.source) || !nonEmpty(item.note)) {
      errors.push(`procedural "${String(item.title)}": needs title, source and note`);
    }
  }
  return errors;
}

export function idForPath(path: string): string {
  return path.replace(/\.[^./]+$/, '');
}

const KIND_TITLES: Record<AssetKind, string> = {
  music: 'Music',
  sfx: 'Sound effects',
  texture: 'Textures',
  model: 'Models',
  character: 'Characters',
  animation: 'Animations',
  ui: 'UI',
  font: 'Fonts',
};

function licenseName(id: string): string {
  return LICENSES[id]?.name ?? id;
}

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function link(label: string, url: string): string {
  return `[${cell(label)}](${url})`;
}

function host(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Generate ASSETS.md (LF line endings, deterministic: same manifest, same text) */
export function renderAssetsMd(manifest: Manifest): string {
  const out: string[] = [];
  out.push('# Assets');
  out.push('');
  out.push(
    '<!-- Generated by `npm run assets:docs` from assets/manifest.json. Do not edit by hand. -->',
  );
  out.push('');
  out.push(
    'Every asset in `assets/` (except the git-ignored `assets/incoming/` drop zone, which never ships) ' +
      'is listed here with its source, author and license. The About screen reads the same data from ' +
      '`src/renderer/shared/credits.json`. To add an asset: put the file under `assets/`, add an ' +
      'entry to `assets/manifest.json`, then run `npm run assets:docs`. NC (non-commercial) and ' +
      'ND (no-derivatives) licenses are rejected.',
  );
  out.push('');
  out.push('## Allowed licenses');
  out.push('');
  out.push('| Id | License | Credit required |');
  out.push('| --- | --- | --- |');
  for (const [id, info] of Object.entries(LICENSES)) {
    out.push(`| ${id} | ${link(info.name, info.url)} | ${info.requiresCredit ? 'yes' : 'no'} |`);
  }
  out.push('');

  const planned = manifest.planned ?? [];
  if (planned.length > 0) {
    out.push('## Planned, not imported yet');
    out.push('');
    out.push(
      'These are intended for a later chunk. The license info below is ready to copy into manifest entries.',
    );
    out.push('');
    for (const p of planned) {
      out.push(
        `- **${p.title}** by ${p.author}, ${link(licenseName(p.license), LICENSES[p.license]?.url ?? p.sourceUrl)}` +
          ` (\`${p.license}\`), ships: ${p.shippable ? 'yes' : 'no'}. Source: ${p.sourceUrl}` +
          (p.note ? `. ${p.note}` : ''),
      );
    }
    out.push('');
  }

  const procedural = manifest.procedural ?? [];
  if (procedural.length > 0) {
    out.push('## Procedural assets (built in code, accepted exceptions)');
    out.push('');
    out.push(
      'These are made from primitives or canvas drawing in the code, so there is no file, author or license ' +
        'to list. Each one is an accepted exception to "use a licensed asset where one fits".',
    );
    out.push('');
    for (const p of procedural) {
      out.push(`- **${p.title}** (\`${p.source}\`): ${p.note}`);
    }
    out.push('');
  }

  const needed = manifest.entries.filter((e) => e.status === 'needed');
  if (needed.length > 0) {
    out.push('## Assets needed');
    out.push('');
    for (const e of needed) out.push(`- \`${e.id}\` (${e.kind}): ${e.title}`);
    out.push('');
  }

  out.push('## Drawn in code (accepted exception)');
  out.push('');
  out.push(
    'A few things are art made by the app itself, not files, so they have no manifest entry: the ' +
      'illustrated night backdrop (sky gradient, moon, twinkling stars, hill silhouettes with lit windows, ' +
      'fireflies, sparks and falling leaves, all drawn as shapes into a small texture atlas at start-up by ' +
      '`src/renderer/office/scene/backdrop/`), the road, runway and pond ribbons, and the built-in toon ' +
      'primitives (duck, snowman, paper plane, bird). They are original to this project (no third-party ' +
      'artwork), listed here so the inventory is complete. The UI font is Figtree (SIL OFL 1.1), bundled ' +
      'from the npm package `@fontsource-variable/figtree`.',
  );
  out.push('');

  const have = manifest.entries.filter((e) => e.status === 'ok');
  out.push(`## Inventory (${have.length} asset${have.length === 1 ? '' : 's'})`);
  out.push('');
  for (const kind of ASSET_KINDS) {
    const rows = have.filter((e) => e.kind === kind);
    if (rows.length === 0) continue;
    out.push(`### ${KIND_TITLES[kind]} (${rows.length})`);
    out.push('');
    out.push('| Id | Title | Author | License | Source | Ships |');
    out.push('| --- | --- | --- | --- | --- | --- |');
    for (const e of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
      out.push(
        `| \`${e.id}\` | ${cell(e.title)} | ${cell(e.author)} | ${e.license} | ${link(host(e.sourceUrl), e.sourceUrl)} | ${e.shippable ? 'yes' : 'no'} |`,
      );
    }
    out.push('');
  }

  // Kit-bashes and other derived works (entries whose note starts with "Derived work") get a log of
  // their own.
  const derived = have.filter(
    (e) => e.note?.startsWith('Derived work') && !/\[LOD\d\]$/.test(e.title),
  );
  if (derived.length > 0) {
    out.push(`## Derived works (${derived.length})`);
    out.push('');
    out.push(
      'Models assembled by us from CC0 kit parts and original geometry. The CC0 parts keep their license ' +
        'and are credited in the tables above; the arrangement and everything we added is Crew-original. The ' +
        'recipe is in `tools/blender/stations/` for the procedural stations.',
    );
    out.push('');
    for (const e of [...derived].sort((a, b) => a.id.localeCompare(b.id))) {
      out.push(`- \`${e.id}\`: ${e.title}. ${e.note}`);
    }
    out.push('');
  }

  // The project's own work is not CC0: say so once, and count it
  const own = have.filter((e) => e.license === 'Crew-Original');
  if (own.length > 0) {
    const models = own.filter((e) => e.kind === 'model' && !/\[LOD\d\]$/.test(e.title));
    out.push(`## Crew-original (${own.length} assets)`);
    out.push('');
    out.push(
      `Geometry the Crew project built itself from primitives and procedural modelling (${models.length} model${models.length === 1 ? '' : 's'}, ` +
        'no third-party parts) and the catalog thumbnails it renders are © Crew contributors, MIT licensed ' +
        '(license id `Crew-Original`). They ship with the app but are not CC0 and may not be reused elsewhere.',
    );
    out.push('');
    for (const e of [...models].sort((a, b) => a.id.localeCompare(b.id))) {
      out.push(`- \`${e.id}\`: ${e.title}`);
    }
    out.push('');
  }
  // Assets that cannot ship (yet) say why, so nobody has to open the manifest to find out.
  const unshippable = manifest.entries.filter((e) => e.status === 'ok' && !e.shippable && e.note);
  if (unshippable.length > 0) {
    out.push('## Not cleared for a public release');
    out.push('');
    out.push(
      'These are used during development but stay `shippable: false` until the note is resolved.',
    );
    out.push('');
    for (const e of [...unshippable].sort((x, y) => x.id.localeCompare(y.id))) {
      out.push(`- \`${e.id}\` (${e.title}): ${e.note}`);
    }
    out.push('');
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

export interface CreditItem {
  name: string;
  author: string;
  license: string;
  licenseName: string;
  licenseUrl: string;
  sourceUrl: string;
  count: number;
  required: boolean;
  /** Credit line to display (falls back to "name by author") */
  credit: string;
}

export interface CreditsFile {
  credits: CreditItem[];
}

export function buildCredits(manifest: Manifest): CreditsFile {
  const groups = new Map<string, CreditItem>();
  for (const e of manifest.entries) {
    if (e.status !== 'ok' || !e.shippable) continue;
    const name = e.pack ?? e.title;
    const key = `${name}\u0000${e.author}\u0000${e.license}`;
    const info = LICENSES[e.license];
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
      continue;
    }
    groups.set(key, {
      name,
      author: e.author,
      license: e.license,
      licenseName: info?.name ?? e.license,
      licenseUrl: info?.url ?? '',
      sourceUrl: e.sourceUrl,
      count: 1,
      required: info?.requiresCredit ?? false,
      credit: e.credit ?? `${name} by ${e.author}`,
    });
  }
  const credits = [...groups.values()].sort(
    (a, b) =>
      Number(b.required) - Number(a.required) ||
      a.name.localeCompare(b.name) ||
      a.author.localeCompare(b.author),
  );
  return { credits };
}

export function renderCreditsJson(manifest: Manifest): string {
  return JSON.stringify(buildCredits(manifest), null, 2) + '\n';
}

export const ASSETS_MD_PATH = 'ASSETS.md';
export const CREDITS_JSON_PATH = 'src/renderer/shared/credits.json';
export const MANIFEST_PATH = 'assets/manifest.json';

export function isConfigFile(relPath: string): boolean {
  return relPath.endsWith('.json') || relPath === 'README.md';
}
