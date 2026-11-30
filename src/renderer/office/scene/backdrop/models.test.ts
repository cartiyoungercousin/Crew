import { Box3, type Group, type Mesh, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { ModelLibrary, PROC_IDS } from './models';

function fakeLoader(ids: string[], manifestReady = true) {
  let resolveManifest: () => void = () => undefined;
  const manifest = manifestReady
    ? Promise.resolve({ version: 1, entries: [] })
    : new Promise<{ version: number; entries: never[] }>((r) => {
        resolveManifest = () => r({ version: 1, entries: [] });
      });
  return {
    manifest: () => manifest as never,
    has: (id: string) => ids.includes(id),
    loadGltf: () => new Promise<never>(() => undefined),
    ready: () => resolveManifest(),
  };
}

describe('model status', () => {
  it('knows the built-in primitives at once', () => {
    const lib = new ModelLibrary(fakeLoader([]));
    for (const id of PROC_IDS) expect(lib.status(id), id).toBe('ready');
    expect(lib.status('proc:no-such-thing')).toBe('needs-asset');
  });

  it('says "loading" until the manifest is known, then "needs-asset" for an id it does not list', async () => {
    const loader = fakeLoader(['environment/vignettes/cars/van'], false);
    const lib = new ModelLibrary(loader);
    lib.prepare(['environment/vignettes/cars/van', 'environment/vignettes/giraffe/giraffe']);
    expect(lib.status('environment/vignettes/giraffe/giraffe')).toBe('loading');
    loader.ready();
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(lib.status('environment/vignettes/giraffe/giraffe')).toBe('needs-asset');
    expect(lib.status('environment/vignettes/cars/van')).toBe('loading'); // listed, glTF still on its way
  });

  it('builds the primitives, each with its clip and its nodes', () => {
    const lib = new ModelLibrary(fakeLoader([]));
    const duck = lib.make('proc:duck')!;
    expect(Object.keys(duck.procClips)).toContain('waddle');
    const bird = lib.make('proc:bird')!;
    expect(Object.keys(bird.procClips)).toContain('flap');
    expect(() => bird.procClips.flap!(1.2)).not.toThrow();
    expect(lib.make('proc:snowman')).not.toBeNull();
    expect(lib.make('proc:paper-plane')).not.toBeNull();
    expect(lib.make('environment/vignettes/cars/van')).toBeNull(); // not loaded
  });

  it('builds the kite: a string that never leaves the hand, a kite that rocks about its bridle point, a streaming tail', () => {
    const lib = new ModelLibrary(fakeLoader([]));
    const kite = lib.make('proc:kite')!;
    expect(Object.keys(kite.procClips)).toContain('fly');
    const [string, kiteGroup] = kite.root.children[0]!.children as [Mesh, Group];
    expect(string).toBeDefined();
    const before = {
      p: string.position.clone(),
      s: string.scale.clone(),
      k: kiteGroup.position.clone(),
    };
    for (const t of [0, 0.3, 1.1, 2.6, 7.9]) kite.procClips.fly!(t);
    expect(string.position.toArray()).toEqual(before.p.toArray());
    expect(string.scale.toArray()).toEqual(before.s.toArray());
    expect(kiteGroup.position.toArray()).toEqual(before.k.toArray());
    // the kite is above the flyer's head (a person is about 1 tall) and behind them (front is +z)
    expect(kiteGroup.position.y).toBeGreaterThan(1.2);
    expect(kiteGroup.position.z).toBeLessThan(-0.5);
    // the tail moves
    const box = new Box3();
    kite.procClips.fly!(0);
    const a = box.setFromObject(kite.root).clone();
    kite.procClips.fly!(0.4);
    const b = box.setFromObject(kite.root).clone();
    expect(a.equals(b)).toBe(false);
  });

  it('builds the delivery drone: four spinning rotors, a parcel that sways, the origin under the parcel', () => {
    const lib = new ModelLibrary(fakeLoader([]));
    const drone = lib.make('proc:drone')!;
    expect(Object.keys(drone.procClips)).toContain('fly');
    const rotors: Object3D[] = [];
    drone.root.traverse((o) => {
      if (o.type === 'Group' && Math.abs(o.position.y - 0.53) < 1e-6 && o.children.length === 1)
        rotors.push(o);
    });
    expect(rotors).toHaveLength(4);
    drone.procClips.fly!(0.3);
    const angles = rotors.map((r) => r.rotation.y);
    drone.procClips.fly!(0.35);
    rotors.forEach((r, i) => expect(r.rotation.y).not.toBeCloseTo(angles[i]!, 3));
    const box = new Box3().setFromObject(drone.root);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.01);
    expect(box.max.y).toBeLessThan(0.8);
  });

  it('builds the cyclists: wheels that turn with the distance, legs that always reach the pedals', () => {
    const lib = new ModelLibrary(fakeLoader([]));
    for (const id of ['proc:cyclist', 'proc:cyclist-b', 'proc:cyclist-c']) {
      const bike = lib.make(id)!;
      expect(bike, id).not.toBeNull();
      expect(bike.wheels.map((w) => w.name).sort(), id).toEqual(['wheel_f', 'wheel_r']);
      expect(bike.wheelRadius, id).toBeCloseTo(0.2);
      expect(Object.keys(bike.procClips), id).toContain('pedal');
      const legs: Mesh[] = [];
      bike.root.traverse((o) => {
        const m = o as Mesh;
        const g = m.geometry as { parameters?: { radiusTop?: number } } | undefined;
        if (m.isMesh && [0.036, 0.028].includes(g?.parameters?.radiusTop ?? 0)) legs.push(m);
      });
      expect(legs).toHaveLength(4);
      for (let t = 0; t < 3; t += 0.05) {
        bike.procClips.pedal!(t);
        // the bones keep their length (the knee bends instead of the leg stretching) and nothing
        // goes NaN
        for (const leg of legs) {
          expect(leg.scale.y, `${id} t=${t}`).toBeGreaterThan(0.2);
          expect(leg.scale.y, `${id} t=${t}`).toBeLessThan(0.3);
        }
        bike.root.traverse((o) => {
          expect(Number.isFinite(o.position.x + o.position.y + o.position.z)).toBe(true);
          expect(Number.isFinite(o.quaternion.x + o.quaternion.w)).toBe(true);
        });
      }
    }
  });

  it('lists the ready ids of a pool', () => {
    const lib = new ModelLibrary(fakeLoader([]));
    expect(lib.readyIds(['proc:duck', 'environment/vignettes/giraffe/giraffe'])).toEqual([
      'proc:duck',
    ]);
    expect(ModelLibrary.idsOf('a')).toEqual(['a']);
    expect(ModelLibrary.idsOf(['a', 'b'])).toEqual(['a', 'b']);
  });
});
