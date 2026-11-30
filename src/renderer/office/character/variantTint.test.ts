import { describe, expect, it } from 'vitest';
import {
  BoxGeometry,
  Color,
  DataTexture,
  Group,
  Mesh,
  MeshStandardMaterial,
  RGBAFormat,
  type Object3D,
} from 'three';
import type { VariantTint } from '@shared/character';
import { toonModel } from './glbToon';
import { applyTintsToMaterials, applyVariantTints, materialsUnder, tintFor } from './variantTint';

function flat(name: string, color: string): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color });
  m.name = name;
  return m;
}

function person(): { root: Object3D; mats: Record<string, Color> } {
  const root = new Group();
  for (const [name, color] of [
    ['theo_cardigan', '#6fa582'],
    ['theo_hair', '#6a4a36'],
    ['theo_skin', '#e8b48c'],
  ] as const) {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), flat(name, color));
    mesh.name = name;
    root.add(mesh);
  }
  toonModel(root);
  return { root, mats: {} };
}

function colorOf(root: Object3D, name: string): string {
  const mats = materialsUnder(root).filter((m) => m.name === name);
  expect(mats.length, name).toBeGreaterThan(0);
  return (mats[0] as unknown as { color: Color }).color.getHexString();
}

function shadeOf(root: Object3D, name: string): string {
  const mats = materialsUnder(root).filter((m) => m.name === name);
  return (mats[0] as unknown as { shadeColorFactor: Color }).shadeColorFactor.getHexString();
}

const TINTS: VariantTint[] = [
  { match: 'cardigan', color: '#c4574a' },
  { match: '^theo_hair$', color: '#2b2b30' },
];

describe('tintFor', () => {
  it('is case-insensitive and the first match wins', () => {
    expect(tintFor('Theo_CARDIGAN', TINTS)?.color).toBe('#c4574a');
    expect(
      tintFor('x_hair', [
        { match: 'hair', color: '#111111' },
        { match: 'x', color: '#222222' },
      ])?.color,
    ).toBe('#111111');
    expect(tintFor('theo_skin', TINTS)).toBeNull();
  });
  it('treats a broken pattern as matching nothing', () => {
    expect(tintFor('anything', [{ match: '(', color: '#111111' }])).toBeNull();
  });
});

describe('applyVariantTints on a toon-dressed rig', () => {
  it('sets the colour of flat materials that match, and its shade with it; others are untouched', () => {
    const { root } = person();
    const skin = colorOf(root, 'theo_skin');
    const n = applyVariantTints(root, TINTS);
    expect(n).toBeGreaterThanOrEqual(2);
    expect(colorOf(root, 'theo_cardigan')).toBe('c4574a');
    expect(colorOf(root, 'theo_hair')).toBe('2b2b30');
    expect(colorOf(root, 'theo_skin')).toBe(skin);
    // the shade follows the new colour (darker, never the old green)
    expect(shadeOf(root, 'theo_cardigan')).not.toBe('c4574a');
    expect(new Color(`#${shadeOf(root, 'theo_cardigan')}`).r).toBeGreaterThan(
      new Color(`#${shadeOf(root, 'theo_cardigan')}`).g,
    );
  });

  it('is reversible and idempotent: variant 0 restores the canonical look exactly', () => {
    const { root } = person();
    const before = ['theo_cardigan', 'theo_hair', 'theo_skin'].map((n) => [
      colorOf(root, n),
      shadeOf(root, n),
    ]);
    applyVariantTints(root, TINTS);
    applyVariantTints(root, TINTS);
    expect(colorOf(root, 'theo_cardigan')).toBe('c4574a');
    applyVariantTints(root, null);
    const after = ['theo_cardigan', 'theo_hair', 'theo_skin'].map((n) => [
      colorOf(root, n),
      shadeOf(root, n),
    ]);
    expect(after).toEqual(before);
  });

  it('switching between variants starts from the canonical colours each time, never stacking', () => {
    const { root } = person();
    applyVariantTints(root, [{ match: 'cardigan', color: '#112233' }]);
    applyVariantTints(root, [{ match: 'hair', color: '#445566' }]);
    expect(colorOf(root, 'theo_cardigan')).toBe(new Color('#6fa582').getHexString());
    expect(colorOf(root, 'theo_hair')).toBe('445566');
  });

  it('one actor’s tint never leaks to another that wears the same character', () => {
    const a = person();
    const b = person();
    applyVariantTints(a.root, TINTS);
    expect(colorOf(a.root, 'theo_cardigan')).toBe('c4574a');
    expect(colorOf(b.root, 'theo_cardigan')).toBe('6fa582');
    const sharedBetweenRigs = materialsUnder(a.root).filter((m) =>
      materialsUnder(b.root).includes(m),
    );
    expect(sharedBetweenRigs).toEqual([]);
  });

  it('returns 0 when nothing matches (a variant that does nothing is detectable)', () => {
    const { root } = person();
    expect(applyVariantTints(root, [{ match: 'nothing_like_this', color: '#ffffff' }])).toBe(0);
  });
});

describe('textured materials are multiplied, not replaced', () => {
  it('multiplies the colour (and the shade) of a material that has a map', () => {
    const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
    const m = new MeshStandardMaterial({ color: '#ffffff', map: texture });
    m.name = 'N00_000_Hair_00_HAIR';
    const fake = m as unknown as { shadeColorFactor: Color };
    fake.shadeColorFactor = new Color('#cccccc');
    applyTintsToMaterials([m], [{ match: 'hair', color: '#808080' }]);
    expect(m.color.getHexString()).toBe(
      new Color('#ffffff').multiply(new Color('#808080')).getHexString(),
    );
    expect(fake.shadeColorFactor.getHexString()).toBe(
      new Color('#cccccc').multiply(new Color('#808080')).getHexString(),
    );
    // and back to the original
    applyTintsToMaterials([m], null);
    expect(m.color.getHexString()).toBe('ffffff');
    expect(fake.shadeColorFactor.getHexString()).toBe('cccccc');
  });

  it('keeps the opacity of a tinted material (colour only)', () => {
    const m = flat('hair', '#334455');
    m.transparent = true;
    m.opacity = 0.6;
    applyTintsToMaterials([m], [{ match: 'hair', color: '#aa0000' }]);
    expect(m.opacity).toBe(0.6);
    expect(m.color.getHexString()).toBe('aa0000');
  });

  it('skips materials that have no colour (a shader without one)', () => {
    const material = { name: 'hair', isMaterial: true } as unknown as MeshStandardMaterial;
    expect(applyTintsToMaterials([material], [{ match: 'hair', color: '#aa0000' }])).toBe(0);
  });
});
