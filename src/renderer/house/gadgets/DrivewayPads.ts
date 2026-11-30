import { Group } from 'three';
import { drivewaysOf, type Blueprint } from '@shared/home/blueprint';
import { rectsOverlap, type Rect } from '@shared/home/geometry';
import { PAL, Piece, shade } from '../world/catalog/kit';
import { TERRAIN_Y } from '../world/moduleIndex';

export function buildDrivewayPads(
  bp: Pick<Blueprint, 'driveways'>,
  paved: readonly Rect[] = [],
): Group {
  const group = new Group();
  group.name = 'DrivewayPads';
  for (const d of drivewaysOf(bp)) {
    if (paved.some((r) => rectsOverlap(r, d.rect))) continue;
    const p = new Piece();
    // built along its long side (z), then turned when the spot runs along x
    const across = d.rect.maxX - d.rect.minX > d.rect.maxZ - d.rect.minZ;
    const w = across ? d.rect.maxZ - d.rect.minZ : d.rect.maxX - d.rect.minX;
    const l = across ? d.rect.maxX - d.rect.minX : d.rect.maxZ - d.rect.minZ;
    const cx = (d.rect.minX + d.rect.maxX) / 2;
    const cz = (d.rect.minZ + d.rect.maxZ) / 2;
    if (d.size === 'car') {
      p.box(w, 0.03, l, 0, 0, 0, shade(PAL.stone, 1.18), 0.01);
      // a darker kerb along both long sides and the far end, joints across
      for (const s of [-1, 1]) p.box(0.12, 0.045, l, s * (w / 2 - 0.06), 0, 0, PAL.granite, 0.01);
      for (let k = 1; k < 4; k++)
        p.box(w - 0.24, 0.032, 0.02, 0, 0, -l / 2 + (k * l) / 4, PAL.stone);
      // two worn tyre tracks
      for (const s of [-1, 1]) p.box(0.32, 0.031, l - 0.3, s * 0.75, 0, 0, PAL.stone);
    } else {
      p.box(w, 0.03, l, 0, 0, 0, shade(PAL.stone, 1.12), 0.008);
      for (let i = 1; i < 3; i++) p.box(0.015, 0.032, l, -w / 2 + (i * w) / 3, 0, 0, PAL.stone);
      for (let k = 1; k < 5; k++) p.box(w, 0.032, 0.015, 0, 0, -l / 2 + (k * l) / 5, PAL.stone);
      // a steel hoop to lean a bike on
      p.ring(0.32, 0.025, -w / 2 + 0.12, 0.03, 0, PAL.charcoal, { ry: Math.PI / 2 }, Math.PI);
    }
    // (on the ground: the yard lies a step under the level's floor)
    p.group.position.set(cx, TERRAIN_Y + 0.005, cz);
    p.group.rotation.y = across ? Math.PI / 2 : 0;
    p.group.traverse((o) => {
      o.castShadow = false;
    });
    group.add(p.group);
  }
  return group;
}
