// The textures the house uploads ahead of time (so the first Tab to the map does not upload 22 MB
// in one frame).

import {
  BoxGeometry,
  DataTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  Texture,
  WebGLRenderTarget,
} from 'three';
import { describe, expect, it } from 'vitest';
import { texturesOf } from './HouseScene';

const withImage = (): DataTexture => {
  const t = new DataTexture(new Uint8Array(4), 1, 1);
  t.needsUpdate = true;
  return t;
};

describe('the textures warmed ahead of time', () => {
  it('every map and texture uniform under the root, hidden objects too, once each', () => {
    const shared = withImage();
    const root = new Group();
    const a = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map: shared }));
    const hidden = new Mesh(
      new BoxGeometry(),
      new MeshBasicMaterial({ map: shared, alphaMap: withImage() }),
    );
    hidden.visible = false;
    const custom = new Mesh(
      new BoxGeometry(),
      new ShaderMaterial({ uniforms: { tLook: { value: withImage() }, tint: { value: 1 } } }),
    );
    root.add(a, hidden, custom);
    expect(texturesOf(root)).toHaveLength(3);
  });

  it('leaves out render targets, textures with no image yet, and objects without materials', () => {
    const target = new WebGLRenderTarget(4, 4);
    const root = new Group();
    root.add(
      new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map: target.texture })),
      new Mesh(new BoxGeometry(), new MeshBasicMaterial({ map: new Texture() })),
      new Group(),
    );
    expect(texturesOf(root)).toEqual([]);
  });
});
