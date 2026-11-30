import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const file of process.argv.slice(2)) {
  const doc = await io.read(file);
  console.log('==', file);
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    const skin = node.getSkin();
    if (!mesh || !skin) continue;
    const joints = skin.listJoints().map((j) => j.getName());
    for (const prim of mesh.listPrimitives()) {
      const J = prim.getAttribute('JOINTS_0');
      const W = prim.getAttribute('WEIGHTS_0');
      if (!J || !W) {
        console.log(node.getName(), 'NO SKIN ATTRIBUTES');
        continue;
      }
      let zero = 0;
      let low = 0;
      const onBone = {};
      const j = [0, 0, 0, 0];
      const w = [0, 0, 0, 0];
      for (let i = 0; i < J.getCount(); i++) {
        J.getElement(i, j);
        W.getElement(i, w);
        const sum = w[0] + w[1] + w[2] + w[3];
        if (sum < 0.01) zero++;
        else if (sum < 0.9) low++;
        for (let k = 0; k < 4; k++)
          if (w[k] > 0.02) onBone[joints[j[k]]] = (onBone[joints[j[k]]] ?? 0) + 1;
      }
      const odd = Object.entries(onBone).filter(([n]) => ['root'].includes(n));
      console.log(
        node.getName(),
        'verts',
        J.getCount(),
        'zeroWeight',
        zero,
        'lowWeight',
        low,
        'onRoot',
        JSON.stringify(odd),
      );
    }
  }
}
