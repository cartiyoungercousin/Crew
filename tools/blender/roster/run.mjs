import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { quantize, reorder, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const only = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--work');
const work = resolve(opt('--work', join(tmpdir(), 'crew-roster')));
const BLENDER =
  process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 4.5/blender.exe';
const CREW_URL = 'https://github.com/cartiyoungercousin/Crew';

const SCRIPTS = ['build_humans.py', 'build_cast3.py', 'build_animals.py', 'build_props.py'];

const PACKS = {
  'Quaternius Universal Base Characters': [
    'Quaternius',
    'https://quaternius.com/packs/universalbasecharacters.html',
  ],
  'Quaternius Farm Animals': ['Quaternius', 'https://quaternius.com/packs/farmanimal.html'],
  'Quaternius Animal Pack Vol.2 (Animated Animales Low Poly)': [
    'Quaternius',
    'https://opengameart.org/content/animated-animales-low-poly',
  ],
};

const TARGETS = {
  maya: { dir: 'characters/maya', kind: 'character', title: 'Maya (roster v2 person)' },
  theo: { dir: 'characters/theo', kind: 'character', title: 'Theo (roster v2 person)' },
  pug: { dir: 'characters/pug', kind: 'character', title: 'Pug (roster v2 animal)' },
  cat: { dir: 'characters/cat', kind: 'character', title: 'Cat (roster v2 animal)' },
  jonah: { dir: 'characters/jonah', kind: 'character', title: 'Jonah (roster v3 person)' },
  priya: { dir: 'characters/priya', kind: 'character', title: 'Priya (roster v3 person)' },
  gus: { dir: 'characters/gus', kind: 'character', title: 'Gus (roster v3 person)' },
  mei: { dir: 'characters/mei', kind: 'character', title: 'Mei (roster v3 person)' },
  dog: { dir: 'characters/dog', kind: 'character', title: 'Dog (roster v3 animal)' },
  beanbag: {
    dir: 'environment/beanbag',
    kind: 'model',
    title: 'Beanbag chair (owner avatar spot)',
  },
  newspaper: { dir: 'props/newspaper', kind: 'model', title: 'Newspaper prop (owner avatar)' },
  laptop: { dir: 'props/laptop', kind: 'model', title: 'Tiny laptop prop (animal typing)' },
  pencil: { dir: 'props/pencil', kind: 'model', title: 'Pencil prop (cat desk gag)' },
  mug: { dir: 'props/mug', kind: 'model', title: 'Coffee mug prop (owner avatar)' },
};

mkdirSync(work, { recursive: true });
if (!flag('--skip-blender')) {
  for (const script of SCRIPTS) {
    console.log('blender', script);
    const r = spawnSync(
      BLENDER,
      ['-b', '--factory-startup', '-P', join(here, script), '--', work, ...only],
      { encoding: 'utf8', maxBuffer: 1 << 28 },
    );
    const lines = (r.stdout ?? '').split('\n').filter((l) => /^(BUILT|FAILED)/.test(l));
    console.log(lines.join('\n'));
    if (r.status !== 0) {
      console.error(
        (r.stdout ?? '')
          .split('\n')
          .filter((l) => /Traceback|Error|File "/.test(l))
          .slice(-12)
          .join('\n'),
      );
      process.exit(1);
    }
  }
}

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

function triCount(doc) {
  let n = 0;
  for (const node of doc.getRoot().listNodes()) {
    const m = node.getMesh();
    if (!m) continue;
    for (const p of m.listPrimitives())
      n += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  }
  return n;
}

const metas = readdirSync(work)
  .filter((f) => f.endsWith('.meta.json'))
  .map((f) => f.slice(0, -'.meta.json'.length))
  .filter((id) => TARGETS[id] && (!only.length || only.includes(id)))
  .sort();
const entries = [];

for (const id of metas) {
  const meta = JSON.parse(readFileSync(join(work, `${id}.meta.json`), 'utf8'));
  const target = TARGETS[id];
  const doc = await io.read(join(work, `${id}.glb`));
  await doc.transform(
    resample(),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({
      pattern: /^(NORMAL|COLOR|TEXCOORD|JOINTS|WEIGHTS)(_d+)?$/,
      quantizeNormal: 8,
      quantizeColor: 8,
      quantizeTexcoord: 12,
    }),
  );
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const outDir = join(root, 'assets', target.dir);
  mkdirSync(outDir, { recursive: true });
  const base = target.dir.split('/').pop();
  const glbPath = join(outDir, `${base}.glb`);
  await io.write(glbPath, doc);
  const check = await io.read(glbPath);
  const tris = triCount(check);
  const bytes = readFileSync(glbPath).length;

  const src = meta.source ?? { license: 'Crew-Original', packs: [] };
  const own = src.license === 'Crew-Original';
  const packNames = (src.packs ?? []).filter((p) => PACKS[p]);
  entries.push({
    id: `${target.dir}/${base}`,
    path: `${target.dir}/${base}.glb`,
    kind: target.kind,
    title: target.title,
    sourceUrl: own ? CREW_URL : PACKS[packNames[0]][1],
    author: own
      ? 'Crew (original geometry)'
      : [...new Set(packNames.map((p) => PACKS[p][0]))].join(' + '),
    license: src.license,
    shippable: true,
    credit: own
      ? undefined
      : `${target.title.split(' (')[0]}: derived from ${packNames.join(' + ')} by Quaternius, CC0`,
    pack: own ? 'Crew roster v2' : packNames.join(' + '),
    status: 'ok',
    note: own
      ? `Original Crew geometry, built in Blender from primitives (tools/blender/roster/); © Crew project, all rights reserved. ${meta.note ?? ''}`.trim()
      : `${meta.note ?? 'Derived work.'} Recipe: tools/blender/roster/.`,
  });
  console.log(`${id}: ${tris} tris, ${(bytes / 1024).toFixed(1)} KB -> ${glbPath}`);
}

if (!flag('--no-manifest') && metas.length) {
  const mpath = join(root, 'assets', 'manifest.json');
  const manifest = JSON.parse(readFileSync(mpath, 'utf8'));
  const ids = new Set(entries.map((e) => e.id));
  manifest.entries = manifest.entries.filter((e) => !ids.has(e.id));
  for (const e of entries) {
    if (e.credit === undefined) delete e.credit;
    manifest.entries.push(e);
  }
  writeFileSync(mpath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`manifest: ${entries.length} roster entries`);
}
