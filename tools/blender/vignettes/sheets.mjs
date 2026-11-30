import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { poseGlb } from './pose.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const argv = process.argv.slice(2);
const work = resolve(
  argv.includes('--work') ? argv[argv.indexOf('--work') + 1] : join(tmpdir(), 'crew-vignettes'),
);
const BLENDER =
  process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 4.5/blender.exe';
const docs = join(root, 'docs', 'screenshots', 'vignettes');
const renderDir = join(work, 'render');
mkdirSync(renderDir, { recursive: true });
mkdirSync(docs, { recursive: true });

const index = JSON.parse(
  readFileSync(join(root, 'assets', 'environment', 'vignettes', 'index.json'), 'utf8'),
).actors;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// raw GLBs with the rest-pose overrides applied (e.g. the juggler's balls hidden), written for
// rendering only
for (const a of index) {
  const meta = JSON.parse(readFileSync(join(work, `${a.id}.meta.json`), 'utf8'));
  const doc = await io.read(join(work, `${a.id}.glb`));
  for (const [name, st] of Object.entries(meta.restPose ?? {})) {
    const n = doc
      .getRoot()
      .listNodes()
      .find((x) => x.getName() === name);
    if (n && st.scale !== undefined) n.setScale([st.scale, st.scale, st.scale]);
  }
  const joints = new Set(
    doc
      .getRoot()
      .listSkins()
      .flatMap((sk) => sk.listJoints()),
  );
  for (const anim of doc.getRoot().listAnimations()) {
    for (const ch of anim.listChannels()) if (!joints.has(ch.getTargetNode())) ch.dispose();
    if (!anim.listChannels().length) anim.dispose();
  }
  await io.write(join(renderDir, `${a.id}.glb`), doc);
}

const hasSkin = (id) => {
  const b = readFileSync(join(work, `${id}.glb`));
  return JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString()).skins?.length > 0;
};
const groupOf = (k) =>
  k === 'person' ? 'person' : k === 'animal' ? 'animal' : k === 'vehicle' ? 'vehicle' : 'other';
const items = index.map((a) => ({
  id: a.id,
  label: a.name
    .replace('Mother duck and ducklings', 'Ducks')
    .replace('Dog walker and pug', 'Dog walker + pug')
    .replace('Kid with a balloon', 'Balloon kid'),
  glb: join(renderDir, `${a.id}.glb`),
  group: groupOf(a.kind),
  // people stand in their idle; the animals show their rest pose (the farm idles catch them
  // mid-sniff)
  pose: hasSkin(a.id) && a.kind === 'person' ? { clip: 'idle', frame: 0 } : null,
}));

const strips = [];
const skinStrip = (id, label, clip, frames) => ({
  id: `${id}-${clip}`,
  label,
  size: 320,
  frames: frames.map((f) => ({ glb: join(renderDir, `${id}.glb`), pose: { clip, frame: f } })),
});
strips.push(
  skinStrip('marshal', 'Ground marshal: wave_batons', 'wave_batons', [0, 10, 20, 30, 40]),
);
strips.push(skinStrip('giraffe', 'Giraffe: walk', 'walk', [0, 10, 20, 30, 40]));
strips.push(skinStrip('whale', 'Whale: breach', 'breach', [0, 14, 30, 46, 62]));
strips.push(skinStrip('elephant', 'Elephant: trumpet', 'trumpet', [0, 14, 26, 38, 54]));
const nodeStrip = async (id, clip, label, times) => {
  const frames = [];
  for (const [i, t] of times.entries()) {
    const out = join(renderDir, `${id}_${clip}_${i}.glb`);
    await poseGlb(join(work, `${id}.glb`), clip, t, out);
    frames.push({ glb: out, pose: null });
  }
  return { id: `${id}-${clip}`, label, size: 320, frames };
};
strips.push(
  await nodeStrip('toy-plane', 'takeoff', 'Toy plane: takeoff', [0.1, 0.6, 1.0, 1.4, 1.78]),
);
strips.push(
  await nodeStrip(
    'ducks',
    'waddle',
    'Mother duck and ducklings: waddle',
    [0, 0.27, 0.53, 0.8, 1.07],
  ),
);

const job = {
  out: join(work, 'thumbs'),
  sheet: join(docs, 'actors-sheet.png'),
  stripsDir: docs,
  size: 320,
  cols: 9,
  bg: '#F3E6D3',
  items,
  strips,
};
writeFileSync(join(work, 'thumbs.job.json'), JSON.stringify(job, null, 2));
const r = spawnSync(
  BLENDER,
  [
    '-b',
    '--factory-startup',
    '-P',
    join(here, 'thumbnails.py'),
    '--',
    join(work, 'thumbs.job.json'),
  ],
  { encoding: 'utf8', maxBuffer: 1 << 28 },
);
console.log(
  (r.stdout ?? '')
    .split('\n')
    .filter((l) => /^(RENDERED|SHEET|STRIP|Traceback|\w*Error)/.test(l) || /File "/.test(l))
    .join('\n'),
);
if (r.status !== 0 || /Traceback/.test(r.stdout ?? '')) {
  console.error((r.stdout ?? '').split('\n').slice(-25).join('\n'));
  process.exit(1);
}
