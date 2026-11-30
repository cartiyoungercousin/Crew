import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f);
  const root = doc.getRoot();
  console.log('==', f);
  console.log(
    'scenes',
    root.listScenes().length,
    'nodes',
    root.listNodes().length,
    'skins',
    root.listSkins().length,
    'anims',
    root.listAnimations().map((a) => a.getName() + ':' + a.listChannels().length),
  );
  for (const n of root.listNodes()) {
    const m = n.getMesh();
    if (m)
      console.log(
        ' mesh node',
        n.getName(),
        'prims',
        m.listPrimitives().length,
        'targets',
        m.listPrimitives()[0].listTargets().length,
        'extras',
        JSON.stringify(m.getExtras()).slice(0, 100),
        'skin',
        !!n.getSkin(),
        'mats',
        m
          .listPrimitives()
          .map((p) => p.getMaterial()?.getName())
          .join(','),
      );
  }
  console.log(
    'materials',
    root
      .listMaterials()
      .map(
        (m) =>
          m.getName() +
          ' ' +
          m
            .getBaseColorFactor()
            .map((x) => x.toFixed(2))
            .join('/'),
      )
      .join(' | '),
  );
  console.log('textures', root.listTextures().length);
  const skin = root.listSkins()[0];
  if (skin)
    console.log(
      'joints',
      skin.listJoints().length,
      skin
        .listJoints()
        .slice(0, 6)
        .map((j) => j.getName()),
    );
}
