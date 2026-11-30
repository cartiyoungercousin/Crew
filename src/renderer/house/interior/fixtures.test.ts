// The working fixtures (drawers, cupboards, the fridge, the oven, the wardrobe)

import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { openingParts } from './fixtures';
import { OPENABLES, openAmount } from './openables';

describe('the openings', () => {
  for (const [id, specs] of Object.entries(OPENABLES))
    specs.forEach((spec, i) => {
      it(`${id} #${i} (${spec.noun}): a moving part, and its inside on its own face`, () => {
        const parts = openingParts(spec, 3);
        expect(parts.moving, 'moving part').not.toBeNull();
        const box = new Box3().setFromBufferAttribute(
          parts.moving?.getAttribute('position') as never,
        );
        const size = box.getSize(new Vector3());
        // the moving part is about as wide as the opening (a door or a drawer front), never a stray
        // sliver
        expect(size.x).toBeGreaterThan((spec.x1 - spec.x0) * 0.8);
        expect(size.x).toBeLessThan(spec.x1 - spec.x0 + 0.1);
        if (spec.kind === 'drawer') {
          // it runs back into the body from the face as deep as the drawer, and slides out most of
          // that
          expect(size.z).toBeGreaterThan(spec.depth * 0.9);
          expect(openAmount(spec)).toBeLessThan(spec.depth);
          expect(parts.inside).toBeNull();
        } else {
          expect(parts.inside, 'inside').not.toBeNull();
          const inside = new Box3().setFromBufferAttribute(
            parts.inside?.getAttribute('position') as never,
          );
          expect(inside.min.x).toBeGreaterThanOrEqual(spec.x0 - 0.01);
          expect(inside.max.x).toBeLessThanOrEqual(spec.x1 + 0.01);
          expect(inside.min.y).toBeGreaterThanOrEqual(spec.y0 - 0.01);
          expect(inside.max.y).toBeLessThanOrEqual(spec.y1 + 0.01);
          expect(inside.min.z).toBeGreaterThanOrEqual(spec.face - 0.001);
          expect(inside.max.z).toBeLessThanOrEqual(spec.face + 0.13);
        }
        // the pivot is on the face (a door's hinge on its side, a flap's on its bottom edge)
        expect(parts.pivot.z).toBeCloseTo(spec.face, 6);
        if (spec.kind === 'door')
          expect(parts.pivot.x).toBeCloseTo(spec.hinge === 'right' ? spec.x1 : spec.x0, 6);
      });
    });
});
