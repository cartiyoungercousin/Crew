import { Color, FrontSide, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BlobAO, contactGeometry, contactMesh } from './BlobAO';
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

describe('the contact shadows indoors', () => {
  const blobs = [
    { x: 2, z: 3, w: 1.6, d: 0.7, yaw: 0.4, y: 0.006, fringe: 0.16 },
    { x: -1, z: 0.5, w: 0.4, d: 0.4, yaw: 0, y: 0.036, fringe: 0.1 },
  ];

  it('every triangle faces up and lies on its blob plane, a soft rim the same width round any footprint', () => {
    const g = contactGeometry(blobs);
    const pos = g.getAttribute('position');
    const idx = g.getIndex();
    expect(idx).not.toBeNull();
    if (!idx) return;
    // nine quads (eighteen triangles) a blob
    expect(idx.count).toBe(blobs.length * 9 * 6);
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    for (let t = 0; t < idx.count; t += 3) {
      a.fromBufferAttribute(pos, idx.getX(t));
      b.fromBufferAttribute(pos, idx.getX(t + 1));
      c.fromBufferAttribute(pos, idx.getX(t + 2));
      expect(a.y).toBeCloseTo(b.y, 9);
      expect(a.y).toBeCloseTo(c.y, 9);
      const n = b.sub(a).cross(c.sub(a));
      if (n.lengthSq() > 1e-12) expect(n.normalize().y).toBeGreaterThan(0.999);
    }
    // the outer corner of the first blob is the footprint's corner grown by its rim
    const ds: number[] = [];
    for (let i = 0; i < 16; i++) ds.push(Math.hypot(pos.getX(i) - 2, pos.getZ(i) - 3));
    expect(Math.max(...ds)).toBeCloseTo(Math.hypot(0.8 + 0.16, 0.35 + 0.16), 5);
  });

  it('is one transparent mesh that writes no depth, drawn over the floor', () => {
    const mesh = contactMesh(blobs) as Mesh;
    expect(mesh).not.toBeNull();
    const m = mesh.material as MeshBasicMaterial;
    expect(m.depthWrite).toBe(false);
    expect(m.transparent).toBe(true);
    expect(m.polygonOffset).toBe(true);
    expect(m.side).toBe(FrontSide);
    expect(contactMesh([])).toBeNull();
  });
});
