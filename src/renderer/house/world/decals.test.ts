import { Color, FrontSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BlobAO } from './BlobAO';
import { kitTris } from './kitTris.testutil';
import { FLOOR_DECALS } from './attach';

vi.setConfig({ testTimeout: 60_000 });

// The kit's decal modules (flat alpha sheets named pool* / blob*): found by their def's `alpha`
// map.
const DECAL_KEYS = ['interior/lampPool', 'night/lightPool', 'street/blobAO', 'street/lightPool'];

describe('the kit decals', () => {
  for (const key of DECAL_KEYS) {
    it(`${key}: every triangle faces up and the whole sheet is flat`, async () => {
      const tris = await kitTris(key);
      expect(tris, key).not.toBeNull();
      const t = tris as NonNullable<typeof tris>;
      expect(t.v.length).toBeGreaterThan(0);
      const a = new Vector3();
      const b = new Vector3();
      const c = new Vector3();
      for (let o = 0; o + 8 < t.v.length; o += 9) {
        a.set(t.v[o]!, t.v[o + 1]!, t.v[o + 2]!);
        b.set(t.v[o + 3]!, t.v[o + 4]!, t.v[o + 5]!);
        c.set(t.v[o + 6]!, t.v[o + 7]!, t.v[o + 8]!);
        const n = b.sub(a).cross(c.sub(a)).normalize();
        expect(n.y, `${key} triangle ${o / 9} normal y`).toBeGreaterThan(0.99);
      }
      expect(t.max.y - t.min.y).toBeLessThanOrEqual(0.012);
      expect(t.min.y).toBeGreaterThanOrEqual(0);
    });
  }

  it('the plan places only the floor ones as attachments, and the guard knows them', () => {
    for (const key of FLOOR_DECALS) expect(DECAL_KEYS, key).toContain(key);
  });
});

describe('the blob ambient occlusion', () => {
  const rects = [{ minX: 10, maxX: 20, minZ: 6, maxZ: 14 }];

  it('lies flat on the lawn under a building: up-facing, front-faced only, no depth write', () => {
    const blob = new BlobAO();
    blob.setBuilding(rects);
    const mesh = blob.group.children[0] as Mesh;
    expect(mesh.name).toBe('BuildingBlob');
    mesh.updateMatrixWorld(true);
    const normals = mesh.geometry.getAttribute('normal');
    for (let i = 0; i < normals.count; i++) {
      const n = new Vector3(normals.getX(i), normals.getY(i), normals.getZ(i))
        .transformDirection(mesh.matrixWorld)
        .normalize();
      expect(n.y).toBeCloseTo(1, 6);
    }
    const m = mesh.material as MeshBasicMaterial;
    expect(m.side).toBe(FrontSide);
    expect(m.depthWrite).toBe(false);
    expect(m.transparent).toBe(true);
    expect(m.color.getHex()).toBe(new Color('#2B2233').getHex());
    // a few millimetres over the lawn (-0.3), never up in the air
    expect(mesh.position.y).toBeLessThan(-0.25);
    expect(mesh.position.y).toBeGreaterThan(-0.31);
    blob.dispose();
  });

  it('a disc under a tree is the same: flat on the ground, facing up', () => {
    const blob = new BlobAO();
    blob.setDiscs([
      { x: 3, z: 4, r: 1.5 },
      { x: 30, z: 40, r: 1.15 },
    ]);
    const mesh = blob.group.children[0] as InstancedMesh;
    expect(mesh.name).toBe('DiscBlobs');
    expect(mesh.count).toBe(2);
    const normals = mesh.geometry.getAttribute('normal');
    for (let i = 0; i < normals.count; i++) expect(normals.getY(i)).toBeCloseTo(1, 6);
    expect((mesh.material as MeshBasicMaterial).side).toBe(FrontSide);
    // the instances stand on one plane
    const ys = new Set<number>();
    const m = new Matrix4();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      ys.add(Math.round(m.elements[13]! * 1000));
    }
    expect(ys.size).toBe(1);
    blob.dispose();
  });
});
