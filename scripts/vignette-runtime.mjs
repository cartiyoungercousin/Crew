import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AnimationMixer, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const root = resolve(import.meta.dirname, '..');
const dir = join(root, 'assets', 'environment', 'vignettes');
const out = join(root, 'src/renderer/office/scene/backdrop/vignettes/actors.runtime.json');
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

async function stride(gltf, clipName, low = 0.02, contact = 0.02, minSamples = 300) {
  const clip = gltf.animations.find((c) => c.name === clipName);
  if (!clip || clip.duration <= 0) return null;
  const scene = gltf.scene;
  const skinned = [];
  scene.traverse((o) => o.isSkinnedMesh && skinned.push(o));
  if (skinned.length === 0) return null;
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip);
  action.play();
  const N = 120;
  const dt = clip.duration / N;
  const tracks = []; // per vertex: [y0..yN], [z0..zN]
  for (const m of skinned) {
    const n = m.geometry.getAttribute('position').count;
    for (let k = 0; k < n; k++)
      tracks.push({ y: new Float32Array(N + 1), z: new Float32Array(N + 1) });
  }
  const v = new Vector3();
  for (let i = 0; i <= N; i++) {
    action.time = (i / N) * clip.duration;
    mixer.update(0);
    scene.updateMatrixWorld(true);
    let at = 0;
    for (const m of skinned) {
      const n = m.geometry.getAttribute('position').count;
      for (let k = 0; k < n; k++) {
        m.getVertexPosition(k, v).applyMatrix4(m.matrixWorld);
        tracks[at].y[i] = v.y;
        tracks[at].z[i] = v.z;
        at++;
      }
    }
  }
  let ground = Infinity;
  let top = -Infinity;
  for (const t of tracks) {
    for (let i = 0; i <= N; i++) {
      ground = Math.min(ground, t.y[i]);
      top = Math.max(top, t.y[i]);
    }
  }
  const height = top - ground;
  const speeds = [];
  for (const t of tracks) {
    if (Math.min(...t.y) > ground + low * height) continue; // never reaches the ground: not a sole
    for (let i = 0; i < N; i++) {
      if (Math.max(t.y[i], t.y[i + 1]) < ground + contact * height)
        speeds.push(-(t.z[i + 1] - t.z[i]) / dt);
    }
  }
  const useful = speeds.filter((x) => x > 0.01);
  return { speed: useful.length >= minSamples ? median(useful) : 0, samples: useful.length };
}

async function strideTiered(gltf, clipName) {
  const tiers = [
    [0.02, 0.02, 300],
    [0.04, 0.05, 300],
    [0.06, 0.08, 300],
    [0.08, 0.12, 200],
  ];
  for (const [i, [low, contact, min]] of tiers.entries()) {
    const m = await stride(gltf, clipName, low, contact, min);
    if (m && m.speed > 0) return { ...m, approx: i > 0 };
    if (!m) return null;
  }
  return null;
}

async function build() {
  const result = {};
  for (const id of readdirSync(dir).sort()) {
    const file = join(dir, id, `${id}.actor.json`);
    if (!existsSync(file)) continue;
    const a = JSON.parse(readFileSync(file, 'utf8'));
    const glb = readFileSync(join(dir, id, a.model));
    const gltf = await loader.parseAsync(
      glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength),
      '',
    );
    const nodes = [...new Set(Object.values(a.nodes ?? {}).flat())]
      .filter((n) => typeof n === 'string')
      .sort();
    const entry = {
      engineSize: a.engineSize,
      scale: a.scale,
      clips: {},
      nodes,
      lit: a.emissive?.materials ?? [],
      variants: a.variants ?? [],
    };
    for (const [name, c] of Object.entries(a.clips ?? {}))
      entry.clips[name] = { duration: c.duration, loop: c.loop };
    // Blender wheels spin about local X, negative = rolling forward (actor.json
    // nodeNotes.wheelPivot)
    if (a.metrics?.wheelRadius) entry.wheel = { radius: a.metrics.wheelRadius, sign: -1 };
    for (const name of ['walk', 'run', 'trot', 'gallop', 'waddle']) {
      if (!a.clips?.[name]?.loop) continue;
      const m = await strideTiered(gltf, name);
      if (m && m.speed > 0) {
        entry.clips[name].stride = Math.round(m.speed * 1000) / 1000;
        if (m.approx) entry.clips[name].approx = true;
      }
      if (process.env.VERBOSE) console.log(id, name, m);
    }
    result[a.manifestId] = entry;
  }
  return JSON.stringify(result, null, 1) + '\n';
}

const text = await build();
if (process.argv.includes('--check')) {
  const same = existsSync(out) && readFileSync(out, 'utf8') === text;
  console.log(
    same
      ? 'actors.runtime.json is up to date'
      : 'actors.runtime.json is OUT OF DATE (run node scripts/vignette-runtime.mjs)',
  );
  process.exit(same ? 0 : 1);
}
writeFileSync(out, text);
console.log('wrote', out);
