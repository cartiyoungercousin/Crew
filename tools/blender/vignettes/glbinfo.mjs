import { NodeIO } from '@gltf-transform/core';
import {
  EXTMeshoptCompression,
  KHRMeshQuantization,
  KHRMaterialsEmissiveStrength,
  KHRMaterialsVariants,
} from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions([
    EXTMeshoptCompression,
    KHRMeshQuantization,
    KHRMaterialsEmissiveStrength,
    KHRMaterialsVariants,
  ])
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

for (const file of process.argv.slice(2)) {
  const doc = await io.read(file);
  const root = doc.getRoot();
  console.log('==', file);
  const walk = (n, depth) => {
    const kids = n.listChildren();
    const info = [n.getMesh() ? `mesh:${n.getMesh().getName()}` : '', n.getSkin() ? 'skin' : '']
      .filter(Boolean)
      .join(' ');
    if (depth < Number(process.env.DEPTH ?? 3))
      console.log(
        '  '.repeat(depth + 1) +
          n.getName() +
          (info ? ' [' + info + ']' : '') +
          ` (${kids.length})`,
      );
    for (const k of kids) walk(k, depth + 1);
  };
  for (const n of root.getDefaultScene().listChildren()) walk(n, 0);
  console.log(
    ' materials:',
    root
      .listMaterials()
      .map((m) => `${m.getName()}${m.getEmissiveFactor().some((v) => v > 0) ? '*' : ''}`)
      .join(', '),
  );
  let tris = 0;
  for (const n of root.listNodes()) {
    const m = n.getMesh();
    if (!m) continue;
    for (const p of m.listPrimitives())
      tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  }
  console.log(
    ' tris:',
    tris,
    ' nodes:',
    root.listNodes().length,
    ' skins:',
    root.listSkins().length,
  );
  const prim = root.listMeshes()[0]?.listPrimitives()[0];
  if (prim) console.log(' attrs:', prim.listSemantics().join(','));
  for (const a of root.listAnimations()) {
    const names = new Set(a.listChannels().map((c) => c.getTargetNode()?.getName()));
    const dur = Math.max(...a.listSamplers().map((s) => s.getInput().getMax([0])[0]));
    console.log(
      ` clip ${a.getName()} dur=${dur.toFixed(3)} channels=${a.listChannels().length} targets=${[...names].slice(0, 6).join(',')}${names.size > 6 ? '…' : ''}`,
    );
  }
  console.log(
    ' extensions:',
    root
      .listExtensionsUsed()
      .map((e) => e.extensionName)
      .join(','),
  );
}
