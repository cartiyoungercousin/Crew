import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import {
  ALL_EXTENSIONS,
  EXTMeshoptCompression,
  KHRMaterialsVariants,
} from '@gltf-transform/extensions';
import { quantize, reorder, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const outRoot = join(root, 'assets', 'environment', 'vignettes');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const only = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--work');
const work = resolve(opt('--work', join(tmpdir(), 'crew-vignettes')));
const BLENDER =
  process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 4.5/blender.exe';

const SCRIPTS = ['build_people.py', 'build_vehicles.py', 'build_animals.py', 'build_props.py'];
// Triangle budgets (docs: at most 1.5k per actor, cars up to 2.5k)
export const BUDGETS = {
  person: 1500,
  animal: 1500,
  aircraft: 1500,
  craft: 1500,
  prop: 1500,
  vehicle: 1500,
  car: 2500,
};
const CARS = new Set([
  'car-sedan',
  'car-sports',
  'car-suv',
  'car-taxi',
  'van-delivery',
  'van-icecream',
  'bus',
]);
// The GLBs are authored in metres
const UNIT = 1 / 1.6;
const THEME_MODEL_SCALE = 0.32;
const DESK = 1.8;

const PACKS = {
  'Quaternius Universal Base Characters': [
    'Quaternius',
    'https://quaternius.com/packs/universalbasecharacters.html',
  ],
  'Quaternius Universal Animation Library 1 and 2': [
    'Quaternius',
    'https://quaternius.com/packs/universalanimationlibrary.html',
  ],
  'Quaternius Farm Animals': ['Quaternius', 'https://quaternius.com/packs/farmanimal.html'],
  'Kenney Car Kit': ['Kenney', 'https://kenney.nl/assets/car-kit'],
};
const CREW_URL = 'https://github.com/cartiyoungercousin/Crew';

mkdirSync(work, { recursive: true });
if (!flag('--skip-blender')) {
  for (const script of SCRIPTS) {
    console.log('blender', script);
    const r = spawnSync(
      BLENDER,
      ['-b', '--factory-startup', '-P', join(here, script), '--', work, ...only],
      { encoding: 'utf8', maxBuffer: 1 << 28 },
    );
    const lines = (r.stdout ?? '').split('\n').filter((l) => /^(BUILT|FAILED|REPORT_DONE)/.test(l));
    console.log(lines.join('\n'));
    if (r.status !== 0 || lines.some((l) => l.startsWith('FAILED'))) {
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

const s2l = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hexLinear = (h) => [1, 3, 5].map((i) => s2l(parseInt(h.slice(i, i + 2), 16) / 255));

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

function applyRestPose(doc, restPose) {
  for (const [name, st] of Object.entries(restPose ?? {})) {
    const node = doc
      .getRoot()
      .listNodes()
      .find((n) => n.getName() === name);
    if (!node) throw new Error(`restPose: no node ${name}`);
    if (st.scale !== undefined)
      node.setScale(Array.isArray(st.scale) ? st.scale : [st.scale, st.scale, st.scale]);
    if (st.translation) node.setTranslation(st.translation);
  }
}

function addVariants(doc, variants, id) {
  const list = (variants ?? []).filter((v) => v.id !== 'default');
  if (!list.length) return [];
  const problems = [];
  const ext = doc.createExtension(KHRMaterialsVariants);
  const vd = ext.createVariant('default');
  const vs = Object.fromEntries(list.map((v) => [v.id, ext.createVariant(v.id)]));
  const mats = new Map(
    doc
      .getRoot()
      .listMaterials()
      .map((m) => [m.getName(), m]),
  );
  for (const v of list)
    for (const k of Object.keys(v.materials))
      if (!mats.has(k)) problems.push(`${id}: variant ${v.id} recolours missing material "${k}"`);
  const clones = new Map();
  const cloneFor = (v, base) => {
    const key = `${v.id}|${base.getName()}`;
    if (!clones.has(key)) {
      const c = base.clone().setName(`${base.getName()}_${v.id}`);
      const lin = hexLinear(v.materials[base.getName()]);
      c.setBaseColorFactor([lin[0], lin[1], lin[2], base.getBaseColorFactor()[3]]);
      if (base.getName().startsWith('lit_')) c.setEmissiveFactor(lin.map((x) => Math.min(1, x)));
      clones.set(key, c);
    }
    return clones.get(key);
  };
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const base = prim.getMaterial();
      if (!base) continue;
      const hit = list.filter((v) => v.materials[base.getName()]);
      if (!hit.length) continue;
      const ml = ext.createMappingList();
      ml.addMapping(ext.createMapping().addVariant(vd).setMaterial(base));
      for (const v of list)
        ml.addMapping(
          ext
            .createMapping()
            .addVariant(vs[v.id])
            .setMaterial(hit.includes(v) ? cloneFor(v, base) : base),
        );
      prim.setExtension('KHR_materials_variants', ml);
    }
  }
  return problems;
}

function wrapRoot(doc, id, k) {
  const scene = doc.getRoot().getDefaultScene();
  const rootNode = doc.createNode(id).setScale([k, k, k]);
  for (const c of scene.listChildren()) {
    scene.removeChild(c);
    rootNode.addChild(c);
  }
  scene.addChild(rootNode);
}

function litLights(doc, k) {
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || node.getSkin()) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial();
      if (!mat || !mat.getName().startsWith('lit_')) continue;
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      const parent = Array.from({ length: pos.getCount() }, (_, i) => i);
      const find = (a) => (parent[a] === a ? a : (parent[a] = find(parent[a])));
      for (let i = 0; i < idx.getCount(); i += 3) {
        const a = idx.getScalar(i);
        for (const j of [1, 2]) parent[find(idx.getScalar(i + j))] = find(a);
      }
      const groups = new Map();
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        const w = [
          m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
          m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
          m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
        ];
        const g = groups.get(find(i)) ?? { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
        for (let a = 0; a < 3; a++) {
          g.min[a] = Math.min(g.min[a], w[a]);
          g.max[a] = Math.max(g.max[a], w[a]);
        }
        groups.set(find(i), g);
      }
      const e = mat.getEmissiveFactor();
      const hex =
        '#' +
        e
          .map((c) =>
            Math.round(
              Math.min(
                1,
                Math.max(0, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055),
              ) * 255,
            )
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
          .toUpperCase();
      for (const g of groups.values()) {
        const at = [0, 1, 2].map((a) => +(((g.min[a] + g.max[a]) / 2) * k).toFixed(3));
        const size = +((Math.max(...[0, 1, 2].map((a) => g.max[a] - g.min[a])) / 2) * k).toFixed(3);
        out.push({ material: mat.getName(), node: node.getName(), at, color: hex, size });
      }
    }
  }
  return out;
}

// `nodes` keeps only real node names (a string or a list of strings that exist in the GLB
function splitNodes(raw, doc) {
  const names = new Set(
    doc
      .getRoot()
      .listNodes()
      .map((n) => n.getName()),
  );
  const nodes = {};
  const nodeNotes = {};
  const metrics = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    const list = Array.isArray(v) ? v : typeof v === 'string' ? [v] : null;
    if (typeof v === 'number') metrics[k] = +(v * UNIT).toFixed(4);
    else if (list && list.every((x) => names.has(x))) nodes[k] = v;
    else nodeNotes[k] = v;
  }
  return {
    nodes,
    ...(Object.keys(nodeNotes).length ? { nodeNotes } : {}),
    ...(Object.keys(metrics).length ? { metrics } : {}),
  };
}

function clipsOf(doc) {
  const out = {};
  for (const a of doc.getRoot().listAnimations()) {
    out[a.getName()] = Math.max(...a.listSamplers().map((s) => s.getInput().getMax([0])[0]));
  }
  return out;
}

const metas = readdirSync(work)
  .filter((f) => f.endsWith('.meta.json'))
  .map((f) => f.slice(0, -'.meta.json'.length))
  .filter((id) => !only.length || only.includes(id))
  .sort();
const problems = [];
const index = [];
const entries = [];

for (const id of metas) {
  const meta = JSON.parse(readFileSync(join(work, `${id}.meta.json`), 'utf8'));
  const doc = await io.read(join(work, `${id}.glb`));
  applyRestPose(doc, meta.restPose);
  const lights = litLights(doc, UNIT);
  wrapRoot(doc, id, UNIT);
  problems.push(...addVariants(doc, meta.variants, id));
  // Positions stay float32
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
  const outDir = join(outRoot, id);
  mkdirSync(outDir, { recursive: true });
  const glbPath = join(outDir, `${id}.glb`);
  await io.write(glbPath, doc);
  const check = await io.read(glbPath);
  const tris = triCount(check);
  const durations = clipsOf(check);
  const clips = {};
  for (const [name, c] of Object.entries(meta.clips)) {
    if (!(name in durations)) problems.push(`${id}: clip ${name} missing from the GLB`);
    clips[name] = { duration: +(durations[name] ?? c.duration).toFixed(4), loop: c.loop };
  }
  for (const name of Object.keys(durations))
    if (!(name in meta.clips)) problems.push(`${id}: GLB has unlisted clip ${name}`);
  const limit = CARS.has(id) ? BUDGETS.car : (BUDGETS[meta.kind] ?? 1500);
  if (tris > limit) problems.push(`${id}: ${tris} tris over the ${limit} budget`);
  const size = {
    w: +(meta.authoredSize.w * UNIT).toFixed(3),
    h: +(meta.authoredSize.h * UNIT).toFixed(3),
    d: +(meta.authoredSize.d * UNIT).toFixed(3),
  };
  const worldScale = +(meta.scale / UNIT).toFixed(4);
  const world = {
    w: +(size.w * worldScale).toFixed(3),
    h: +(size.h * worldScale).toFixed(3),
    d: +(size.d * worldScale).toFixed(3),
  };
  const speeds = Object.fromEntries(
    Object.entries(meta.speeds ?? {}).map(([k2, v]) => [k2, +(v * UNIT).toFixed(3)]),
  );
  const actor = {
    schema: 1,
    id,
    name: meta.name,
    kind: meta.kind,
    model: `${id}.glb`,
    manifestId: `environment/vignettes/${id}/${id}`,
    scale: worldScale,
    scaleNote:
      'Multiply the GLB by `scale` to get office world units (desk = 1.8 x 0.9). The GLB itself is in the engine model units (a person is about 1 tall, a sedan 2.56 long); `size`, `speeds`, `lights` and clip root motion are in those units.',
    engineSize: +(worldScale / THEME_MODEL_SCALE).toFixed(3),
    engineSizeNote: `vignette-JSON "size" multiplier that reaches the intended world size under the Cloud Terrace theme (modelScale ${THEME_MODEL_SCALE}).`,
    size,
    worldSize: world,
    deskRatio: +(Math.max(world.w, world.d, world.h) / DESK).toFixed(3),
    forward: '+z',
    up: '+y',
    origin: 'ground-contact point (feet / wheels / waterline), centred',
    clips,
    ...(Object.keys(speeds).length ? { speeds } : {}),
    ...splitNodes(meta.nodes, check),
    anchors: meta.anchors,
    emissive: { ...meta.emissive, lights },
    variants: meta.variants,
    ...(meta.restPose && Object.keys(meta.restPose).length ? { restPose: meta.restPose } : {}),
    materials: meta.materials,
    budget: { tris, limit },
    bytes: readFileSync(glbPath).length,
    license: meta.source?.license ?? 'Crew-Original',
    sources: meta.source?.packs ?? [],
    notes: meta.notes,
  };
  writeFileSync(join(outDir, `${id}.actor.json`), JSON.stringify(actor, null, 2) + '\n');
  index.push({
    id,
    name: meta.name,
    kind: meta.kind,
    manifestId: actor.manifestId,
    model: `${id}/${id}.glb`,
    actor: `${id}/${id}.actor.json`,
    scale: worldScale,
    engineSize: +(worldScale / THEME_MODEL_SCALE).toFixed(3),
    worldSize: world,
    tris,
    clips: Object.keys(clips),
    variants: meta.variants.map((v) => v.id),
  });

  // manifest entry
  const src = meta.source ?? { license: 'Crew-Original', packs: [] };
  const packNames = src.packs.filter((p) => PACKS[p]);
  const own = src.license === 'Crew-Original';
  const note = own
    ? `Original Crew geometry, built in Blender from primitives and procedural modelling (tools/blender/vignettes/); © Crew project, all rights reserved.${meta.notes?.length ? ' ' + meta.notes.join(' ') : ''}`
    : `${meta.notes?.[0] ?? 'Derived work.'} Per-actor recipe in tools/blender/vignettes/.`;
  entries.push({
    id: actor.manifestId,
    path: `environment/vignettes/${id}/${id}.glb`,
    kind: 'model',
    title: `Vignette actor: ${meta.name}`,
    sourceUrl: own ? CREW_URL : PACKS[packNames[0]][1],
    author: own
      ? 'Crew (original geometry)'
      : [...new Set(packNames.map((p) => PACKS[p][0]))].join(' + '),
    license: src.license,
    shippable: true,
    pack: own ? 'Crew vignette actors' : packNames.join(' + '),
    status: 'ok',
    note,
  });
  console.log(
    `${id}: ${tris} tris, ${(actor.bytes / 1024).toFixed(1)} KB, ${Object.keys(clips).length} clips`,
  );
}

if (problems.length) {
  console.error('PROBLEMS:\n  ' + problems.join('\n  '));
  process.exitCode = 1;
}

if (!only.length) {
  const kindOrder = ['person', 'animal', 'vehicle', 'aircraft', 'craft', 'prop'];
  index.sort(
    (a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || a.id.localeCompare(b.id),
  );
  writeFileSync(
    join(outRoot, 'index.json'),
    JSON.stringify(
      {
        schema: 1,
        note: 'Every vignette actor. Reference actors by manifest id (manifestId); load <actor>/<actor>.actor.json for clips, nodes, scale and variants. Built by tools/blender/vignettes/run.mjs.',
        actors: index,
      },
      null,
      2,
    ) + '\n',
  );
  if (!flag('--no-manifest')) {
    const mpath = join(root, 'assets', 'manifest.json');
    const manifest = JSON.parse(readFileSync(mpath, 'utf8'));
    manifest.entries = manifest.entries.filter((e) => !e.id.startsWith('environment/vignettes/'));
    manifest.entries.push(...entries.sort((a, b) => a.id.localeCompare(b.id)));
    writeFileSync(mpath, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`manifest: ${entries.length} vignette entries`);
  }
}
