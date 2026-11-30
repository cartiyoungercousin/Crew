import { Group, Mesh, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { PERSONALITY_IDS } from './personality';
import { DUCK_SPOT, quirkPropFor } from './quirkProps';

const DUCK_REF = 'proc:quirk.theo.duck';

function duckOf(desk: Object3D): Object3D {
  const found = desk.getObjectByName('QuirkDuck');
  if (!found) throw new Error('no duck on the desk');
  return found;
}

describe('the desk props of the quirks', () => {
  it('only Theo has one: a rubber duck', () => {
    for (const id of PERSONALITY_IDS) {
      const desk = new Group();
      const props = quirkPropFor(id, desk);
      expect(props !== null, id).toBe(id === 'theo');
      props?.dispose();
    }
    expect(quirkPropFor('my-own-1a2b', new Group())).toBeNull();
    expect(quirkPropFor(null, new Group())).toBeNull();
  });

  it('the duck is on the desk but hidden until the quirk plays, then eases in and out', () => {
    const desk = new Group();
    const props = quirkPropFor('theo', desk)!;
    const duck = duckOf(desk);
    expect(duck.visible).toBe(false);
    expect(duck.position.x).toBeCloseTo(DUCK_SPOT.x);
    expect(duck.position.z).toBeCloseTo(DUCK_SPOT.z);
    // not while he does anything else
    props.update(0.1, 'proc:idle.rest', 1);
    expect(duck.visible).toBe(false);
    // it grows in over a few frames once the quirk has begun
    props.update(0.016, DUCK_REF, 0.5);
    expect(duck.visible).toBe(true);
    expect(duck.scale.x).toBeLessThan(1);
    for (let i = 0; i < 60; i++) props.update(0.016, DUCK_REF, 1 + i * 0.01);
    expect(duck.scale.x).toBeCloseTo(1, 1);
    // squashed a little under the pat, never inverted
    props.update(0.016, DUCK_REF, 2.9);
    expect(duck.scale.y).toBeLessThan(duck.scale.x);
    expect(duck.scale.y).toBeGreaterThan(0.5);
    // and gone again after the quirk (or when something else plays)
    for (let i = 0; i < 90; i++) props.update(0.016, DUCK_REF, 3.7);
    expect(duck.visible).toBe(false);
    for (let i = 0; i < 60; i++) props.update(0.016, DUCK_REF, 1);
    expect(duck.visible).toBe(true);
    for (let i = 0; i < 90; i++) props.update(0.016, 'proc:idle.rest', 0);
    expect(duck.visible).toBe(false);
  });

  it('disposing takes the duck off the desk and frees its geometry', () => {
    const desk = new Group();
    const props = quirkPropFor('theo', desk)!;
    const duck = duckOf(desk);
    const meshes: Mesh[] = [];
    duck.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(o as Mesh);
    });
    expect(meshes.length).toBeGreaterThan(3);
    let freed = 0;
    for (const m of meshes) m.geometry.addEventListener('dispose', () => freed++);
    props.dispose();
    expect(desk.getObjectByName('QuirkDuck')).toBeUndefined();
    expect(freed).toBe(meshes.length);
  });
});
