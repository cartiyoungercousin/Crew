import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Manifest } from '@shared/assets/manifest';
import {
  FURNITURE_DEFS,
  THEME,
  defScale,
  footprintRect,
  furnitureDef,
  interactSpot,
  resolveDef,
  snapAngle,
} from './furnitureDefs';
import { layoutOffice } from './deskLayout';

const root = resolve(import.meta.dirname, '../../../..');
const manifest = JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')) as Manifest;

describe('furniture defs (assets/environment/*.def.json)', () => {
  const defs = Object.values(FURNITURE_DEFS);

  it('loads the defs the theme needs', () => {
    expect(defs.length).toBeGreaterThanOrEqual(20);
    for (const id of [
      ...Object.values(THEME.furniture),
      ...Object.values(THEME.decor),
      THEME.desk.desk,
      THEME.desk.chair,
      THEME.desk.monitor,
      THEME.desk.keyboard,
      THEME.desk.mouse,
      THEME.desk.lamp,
      ...THEME.desk.touches,
    ]) {
      expect(FURNITURE_DEFS[id], `theme names "${id}" but no such def`).toBeTruthy();
    }
  });

  it('has a model file and a shippable manifest entry (CC0 or Crew-Original) for every def with a model', () => {
    for (const def of defs) {
      if (def.model === null) continue;
      const entry = manifest.entries.find((e) => e.id === def.model);
      expect(entry, `${def.id}: no manifest entry "${def.model}"`).toBeTruthy();
      expect(entry?.kind).toBe('model');
      expect(['CC0-1.0', 'Crew-Original']).toContain(entry?.license);
      expect(entry?.shippable).toBe(true);
      expect(entry?.status).toBe('ok');
      expect(existsSync(join(root, 'assets', entry?.path ?? 'missing')), def.id).toBe(true);
      expect(def.model).toBe(`environment/${def.id}/${def.id}`);
    }
  });

  it('only describes sane numbers', () => {
    for (const def of defs) {
      for (const s of defScale(def)) expect(s, def.id).toBeGreaterThan(0);
      if (def.footprint) {
        expect(def.footprint.w, def.id).toBeGreaterThan(0);
        expect(def.footprint.d, def.id).toBeGreaterThan(0);
      }
      expect(Number.isFinite(def.yaw)).toBe(true);
      for (const hex of Object.values(def.materials ?? {}))
        expect(hex).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });

  it('knows the painted textures it uses', () => {
    const specs = [THEME.floor, ...defs.flatMap((d) => (d.paint ? [d.paint] : []))];
    expect(specs.length).toBeGreaterThanOrEqual(3);
    for (const spec of specs) {
      const entry = manifest.entries.find((e) => e.id === spec.texture);
      expect(entry?.kind, spec.texture).toBe('texture');
      expect(spec.tint).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(spec.metersPerRepeat).toBeGreaterThan(0);
    }
  });

  it('gives the screen anchor and the whiteboard board anchor to the defs that need them', () => {
    const screen = FURNITURE_DEFS[THEME.desk.monitor]?.anchors.screen as { w: number; h: number };
    expect(screen.w).toBeGreaterThan(0.2);
    expect(screen.h).toBeGreaterThan(0.1);
    const board = FURNITURE_DEFS.whiteboard?.anchors.board as { w: number; h: number; y: number };
    expect(board.w).toBeGreaterThan(1);
    expect(board.y).toBeGreaterThan(1);
  });

  it('resolves roles and ids, and rejects unknowns', () => {
    expect(resolveDef('filingCabinet')?.id).toBe('kitchenCabinetDrawer');
    expect(resolveDef('desk')?.id).toBe('desk');
    expect(resolveDef('nonsense')).toBeNull();
    expect(() => furnitureDef('nonsense')).toThrow();
  });
});

describe('footprints and standing spots from defs', () => {
  it('turns a def footprint into a floor rectangle, turned by the def and the item yaw', () => {
    const desk = FURNITURE_DEFS.desk!;
    // 1.8 x 0.9 with yaw PI/2: 0.9 along x, 1.8 along z.
    expect(footprintRect(desk, 0.55, 2.2)).toEqual({ minX: 0.1, maxX: 1.0, minZ: 1.3, maxZ: 3.1 });
    const shelf = FURNITURE_DEFS.bookcaseOpenLow!;
    const turned = footprintRect(shelf, 0, 0, Math.PI / 2)!;
    expect(turned.maxX - turned.minX).toBeCloseTo(0.5);
    expect(turned.maxZ - turned.minZ).toBeCloseTo(0.8);
    expect(footprintRect(FURNITURE_DEFS.computerScreen!, 0, 0)).toBeNull();
  });

  it('puts the interact spot in front of the item, turned with it', () => {
    const board = FURNITURE_DEFS.whiteboard!;
    expect(interactSpot(board, 4.5, 0.03)).toEqual({ x: 4.5, z: 1.0, yaw: Math.PI });
    const s = interactSpot(FURNITURE_DEFS.table!, 6, 6, Math.PI / 2)!;
    expect(s.x).toBeCloseTo(6 - 1.2);
    expect(s.z).toBeCloseTo(6);
  });

  it('snaps near-quarter-turn angles from JSON back to exact values', () => {
    expect(snapAngle(3.1416)).toBe(Math.PI);
    expect(snapAngle(1.5708)).toBe(Math.PI / 2);
    expect(snapAngle(0)).toBe(0);
    expect(snapAngle(0.4)).toBe(0.4);
  });
});

describe('the layout takes its blocking footprints from the defs', () => {
  it('uses the filing cabinet def for the filing cabinet rectangle', () => {
    const l = layoutOffice(1);
    const cab = l.furniture.find((f) => f.kind === 'filingCabinet')!;
    const def = furnitureDef('filingCabinet');
    expect(cab.footprint).toEqual(footprintRect(def, cab.position.x, cab.position.z, cab.yaw));
    expect(cab.footprint).toEqual({ minX: 6.6, maxX: 7.4, minZ: 0.075, maxZ: 0.625 });
  });

  it('keeps wall decor out of the nav grid and furniture in it', () => {
    const l = layoutOffice(3);
    for (const kind of ['clock', 'corkboard', 'wallArt', 'rug'] as const) {
      for (const f of l.furniture.filter((x) => x.kind === kind)) expect(f.footprint).toBeNull();
    }
    for (const kind of ['reviewDesk', 'coffeeCounter', 'inbox', 'whiteboard'] as const) {
      expect(l.furniture.find((x) => x.kind === kind)?.footprint, kind).toBeTruthy();
    }
  });
});
