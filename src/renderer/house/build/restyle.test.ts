import { describe, expect, it } from 'vitest';
import { catalogLookup } from '../data/houseCatalog';
import { nextStyle, restyleLabel, styleChoices } from './restyle';
import { BuildSession } from './session';

const sofa = {
  variants: [
    { id: 'sage', name: 'Sage', swatch: '#8FB89A' },
    { id: 'coral', name: 'Coral', swatch: '#F28B82' },
  ],
};

describe('restyling a placed piece', () => {
  it('offers the own look first, then each colourway; nothing for a piece without variants', () => {
    expect(styleChoices(sofa).map((c) => c.id)).toEqual([null, 'sage', 'coral']);
    expect(styleChoices({ variants: [] })).toEqual([]);
    expect(styleChoices(undefined)).toEqual([]);
  });

  it('C walks the looks round and Shift+C back; an unknown variant counts as the own look', () => {
    expect(nextStyle(sofa, null, 1)).toBe('sage');
    expect(nextStyle(sofa, 'coral', 1)).toBeNull();
    expect(nextStyle(sofa, null, -1)).toBe('coral');
    expect(nextStyle(sofa, 'gone', 1)).toBe('sage');
    expect(nextStyle({ variants: [] }, 'x', 1)).toBe('x');
    expect(restyleLabel('Lounge Sofa', styleChoices(sofa)[1])).toBe(
      'Restyled the lounge sofa: Sage',
    );
  });

  it('is one undoable gesture in the build session, and the save carries the variant', () => {
    const real = ['bedDouble', 'chair', 'rugRectangle']
      .map((id) => catalogLookup(id))
      .find((c) => c && c.variants.length > 0);
    expect(real).toBeTruthy();
    const cat = real as NonNullable<typeof real>;
    const item = { uid: 'u1', itemId: cat.id, roomId: 'living', x: 2, z: 2, rot: 0, variant: null };
    const session = new BuildSession({
      layout: {
        schema: 2,
        tier: 'cottage',
        expansions: [],
        revision: 3,
        rooms: [{ roomId: 'living', floorMat: null, wallMat: null, items: [item] }],
      },
      inventory: [{ uid: 'u1', itemId: cat.id, variant: null }],
    });
    const v = nextStyle(cat, null, 1);
    expect(
      session.place({ ...item, variant: v }, restyleLabel(cat.name, styleChoices(cat)[1])),
    ).toBe(true);
    expect(session.item('u1')?.variant).toBe(v);
    expect(session.undoLabel).toContain('Restyled');
    expect(session.saveInput().rooms[0]?.items[0]?.variant).toBe(v);
    session.undo();
    expect(session.item('u1')?.variant).toBeNull();
  });
});
