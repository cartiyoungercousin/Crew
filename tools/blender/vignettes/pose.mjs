import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

export async function poseGlb(input, clip, t, output) {
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(input);
  const anim = doc
    .getRoot()
    .listAnimations()
    .find((a) => a.getName() === clip);
  if (!anim) throw new Error(`no clip ${clip} in ${input}`);
  for (const ch of anim.listChannels()) {
    const s = ch.getSampler();
    const times = s.getInput().getArray();
    const out = s.getOutput().getArray();
    const w = ch.getTargetPath() === 'rotation' ? 4 : 3;
    let i = 0;
    while (i < times.length - 2 && times[i + 1] <= t) i++;
    const t0 = times[i];
    const t1 = times[Math.min(i + 1, times.length - 1)];
    const k = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0;
    const a = Array.from(out.slice(i * w, i * w + w));
    const b = Array.from(
      out.slice(Math.min(i + 1, times.length - 1) * w, Math.min(i + 1, times.length - 1) * w + w),
    );
    let v;
    if (w === 4) {
      let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
      const sgn = dot < 0 ? -1 : 1;
      v = a.map((x, j) => x * (1 - k) + sgn * b[j] * k);
      const n = Math.hypot(...v) || 1;
      v = v.map((x) => x / n);
    } else {
      v = a.map((x, j) => x * (1 - k) + b[j] * k);
    }
    const node = ch.getTargetNode();
    if (ch.getTargetPath() === 'translation') node.setTranslation(v);
    else if (ch.getTargetPath() === 'rotation') node.setRotation(v);
    else if (ch.getTargetPath() === 'scale') node.setScale(v);
  }
  for (const a of doc.getRoot().listAnimations()) a.dispose();
  await io.write(output, doc);
}

if (process.argv[1]?.endsWith('pose.mjs')) {
  const [input, clip, t, output] = process.argv.slice(2);
  await poseGlb(input, clip, Number(t), output);
}
