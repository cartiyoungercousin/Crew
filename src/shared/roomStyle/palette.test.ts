import { describe, expect, it } from 'vitest';
import { FAMILIES, TONES, paletteIssues, recolorFor, toneOf } from './palette';
import { OFFICE_ITEMS, recolorOf, variantOptions } from './shop';

describe('the colour variants', () => {
  it('has well-formed tones in every family', () => {
    expect(paletteIssues()).toEqual([]);
    for (const family of FAMILIES) expect(TONES[family].length).toBeGreaterThanOrEqual(5);
  });

  it('repaints exactly the materials an item names, by tone role', () => {
    const walnut = toneOf('wood', 'walnut')!;
    expect(recolorFor({ main: ['wood', 'top'], dark: ['woodDark'] }, walnut)).toEqual({
      wood: walnut.main,
      top: walnut.main,
      woodDark: walnut.dark,
    });
    expect(recolorFor({}, walnut)).toEqual({});
    expect(toneOf('wood', 'nope')).toBeNull();
  });

  it('gives one model many items: a sofa in every fabric, a lamp in every finish', () => {
    const sofa = OFFICE_ITEMS.find((i) => i.id === 'loungeSofa')!;
    const looks = variantOptions(sofa);
    expect(looks[0]).toMatchObject({ id: null, name: 'Original' });
    expect(looks.length).toBe(1 + TONES.fabric.length);
    const recolors = looks.slice(1).map((v) => JSON.stringify(recolorOf(sofa, v.id)));
    expect(new Set(recolors).size).toBe(TONES.fabric.length); // every tone paints it differently
    const lamp = OFFICE_ITEMS.find((i) => i.id === 'lampRoundFloor')!;
    expect(variantOptions(lamp).length).toBe(1 + TONES.metal.length);
  });

  it('never repaints the original look or a catalog colourway (those come from the model)', () => {
    const frame = OFFICE_ITEMS.find((i) => i.id === 'frameSquare')!;
    expect(recolorOf(frame, null)).toEqual({});
    expect(recolorOf(frame, 'dusk')).toEqual({});
    const sofa = OFFICE_ITEMS.find((i) => i.id === 'loungeSofa')!;
    expect(recolorOf(sofa, null)).toEqual({});
    expect(recolorOf(sofa, 'not-a-tone')).toEqual({});
  });
});
