import { Bone, BoxGeometry, Group, MeshBasicMaterial, Skeleton, SkinnedMesh } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { disposeObject } from './furniture';

describe('disposeObject', () => {
  it('disposes the skeleton of a skinned mesh, with its geometry and material', () => {
    const bone = new Bone();
    const mesh = new SkinnedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    mesh.add(bone);
    mesh.bind(new Skeleton([bone]));
    const skeleton = vi.spyOn(mesh.skeleton, 'dispose');
    const geometry = vi.spyOn(mesh.geometry, 'dispose');
    const material = vi.spyOn(mesh.material as MeshBasicMaterial, 'dispose');
    const root = new Group();
    root.add(mesh);
    disposeObject(root);
    expect(skeleton).toHaveBeenCalledTimes(1);
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(material).toHaveBeenCalledTimes(1);
  });
});
