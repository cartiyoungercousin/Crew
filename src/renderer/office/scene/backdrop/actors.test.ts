import { BoxGeometry, Group, Mesh, MeshBasicMaterial, type BufferGeometry } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ActorRig } from './actors';
import { ModelLibrary, PROC_IDS } from './models';

const loader = {
  manifest: () => Promise.resolve({ version: 1, entries: [] }) as never,
  has: () => false,
  loadGltf: () => new Promise<never>(() => undefined),
};

function spyOnGeometries(
  root: Group,
): { geometry: BufferGeometry; dispose: ReturnType<typeof vi.fn> }[] {
  const out: { geometry: BufferGeometry; dispose: ReturnType<typeof vi.fn> }[] = [];
  const seen = new Set<BufferGeometry>();
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || seen.has(m.geometry)) return;
    seen.add(m.geometry);
    out.push({ geometry: m.geometry, dispose: vi.spyOn(m.geometry, 'dispose') });
  });
  return out;
}

describe('freeing an actor when its run is over', () => {
  it('disposes the geometry of every built-in model (they own it), so a day of little scenes does not pile up GPU buffers', () => {
    const lib = new ModelLibrary(loader);
    for (const id of PROC_IDS) {
      const model = lib.make(id)!;
      const spies = spyOnGeometries(model.root);
      expect(spies.length, id).toBeGreaterThan(0);
      const rig = new ActorRig(model);
      rig.dispose();
      for (const s of spies) expect(s.dispose, id).toHaveBeenCalled();
    }
  });

  it('leaves the geometry of a glTF model alone: it is shared by every copy of it', () => {
    const root = new Group();
    const shared = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    root.add(shared);
    const spy = vi.spyOn(shared.geometry, 'dispose');
    const rig = new ActorRig({
      root,
      clips: new Map(),
      procClips: {},
      nodes: new Map(),
      wheels: [],
      wheelRadius: 0.3,
      wheelSign: 1,
      strides: new Map(),
      modelId: 'environment/vignettes/test/test',
    });
    rig.dispose();
    expect(spy).not.toHaveBeenCalled();
  });

  it('keeps the draw calls of the new built-in models small (static parts are merged)', () => {
    const lib = new ModelLibrary(loader);
    const meshes = (id: string) => {
      let n = 0;
      lib.make(id)!.root.traverse((o) => {
        if ((o as Mesh).isMesh) n++;
      });
      return n;
    };
    expect(meshes('proc:cyclist')).toBeLessThanOrEqual(16);
    expect(meshes('proc:drone')).toBeLessThanOrEqual(16);
    expect(meshes('proc:kite')).toBeLessThanOrEqual(16);
  });
});
