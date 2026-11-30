// The street plan and the module index (Crew House C5)

import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import type { CatalogItem } from '@shared/home/catalog';
import { generateCulDeSac } from '@shared/house/neighborhood';
import { FRIENDS_ENABLED } from '@shared/features';
import { comingSoonLayout } from '@shared/house/comingSoon';
import { streetPieces } from '@shared/house/streetscape';
import {
  facadeCandidates,
  hasModule,
  moduleWidth,
  resolveFacade,
  resolveStyled,
} from './moduleIndex';
import { OWNER_GROUND_CHUNK, STREET_LEVEL, buildStreetPlan } from './streetPlan';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const n = generateCulDeSac('crew-house-v1');

describe('the street plan', () => {
  const plan = buildStreetPlan(n, lookup);

  it('is deterministic for the seed', () => {
    const again = buildStreetPlan(generateCulDeSac('crew-house-v1'), lookup);
    expect(JSON.stringify(again)).toBe(JSON.stringify(plan));
    expect(JSON.stringify(buildStreetPlan(generateCulDeSac('another'), lookup))).not.toBe(
      JSON.stringify(plan),
    );
  });

  it('asks only for modules that exist and catalog items that have models', () => {
    for (const m of plan.modules) {
      expect(m.key, `street piece ${m.id}`).not.toBeNull();
      expect(hasModule(m.key as string)).toBe(true);
      expect(m.level).toBe(STREET_LEVEL);
    }
    expect(plan.items.length).toBeGreaterThan(10);
    for (const it of plan.items) expect(it.cat.def).toBeTruthy();
  });

  it('cuts the street into chunks (so far pieces can be culled) and fences every lot boundary once', () => {
    const chunks = new Set(plan.modules.map((m) => m.chunk));
    expect(chunks.size).toBeGreaterThan(3);
    const fences = plan.modules.filter((m) => m.id === 'fence200');
    // no two fence pieces stand in the same place
    const spots = new Set(fences.map((f) => `${f.x.toFixed(2)}:${f.z.toFixed(2)}:${f.yaw}`));
    expect(spots.size).toBe(fences.length);
    // back + sides of six lots and the user's front, with shared sides drawn once
    expect(fences.length).toBeGreaterThan(100);
    expect(fences.length).toBeLessThan(600);
  });

  it('closes the ring beside the street mouth with the two road wedges the shared plan leaves out (the middle one is the mouth road)', () => {
    const c = n.turnaround.center;
    const arcs = plan.modules.filter((m) => m.id === 'roadArc15' && m.x === c.x && m.z === c.z);
    // 21 pieces of the shared plan's ring + the two wedges beside the mouth
    expect(arcs).toHaveLength(23);
    const yaws = new Set(arcs.map((m) => m.yaw));
    for (const k of [11, 13])
      expect(yaws.has((((-k * 15) % 360) + 360) % 360), `wedge ${k}`).toBe(true);
    expect(yaws.has((((-12 * 15) % 360) + 360) % 360)).toBe(false);
  });

  it('marks the owner lot lawn as its own chunk (it goes while the basement pit is open)', () => {
    const own = plan.modules.filter((m) => m.chunk === OWNER_GROUND_CHUNK);
    expect(own.length).toBeGreaterThan(20);
    for (const m of own) expect(/^lawn8|^cloverPatch|^wildflowerPatch/.test(m.id)).toBe(true);
  });

  it('puts a lot sign and a mailbox on every empty lot and none on the owner lot', () => {
    // the "Invite a friend" sign only while friends are offered
    expect(plan.modules.filter((m) => m.id === 'inviteSign')).toHaveLength(FRIENDS_ENABLED ? 5 : 0);
    expect(comingSoonLayout(n).lotSigns).toHaveLength(5);
    expect(plan.items.filter((i) => i.item.itemId === 'mailbox')).toHaveLength(5);
  });

  it('draws the invite sign on every empty lot once friends are offered', () => {
    const pieces = streetPieces(n, undefined, { inviteSign: true });
    expect(pieces.filter((p) => p.id === 'inviteSign')).toHaveLength(5);
    expect(
      streetPieces(n, undefined, { inviteSign: false }).some((p) => p.id === 'inviteSign'),
    ).toBe(false);
  });
});

describe('the module index', () => {
  it('falls back from a missing facade piece to the cottage set and then the interior set', () => {
    expect(resolveFacade('house', 'w200')).toBe('house/w200');
    expect(resolveFacade('house', 'doormat')).toBe('cottage/doormat');
    // the Tower has no floor-to-ceiling glass: the window of the same width stands in
    expect(resolveFacade('tower', 'f200')).toBe('tower/w200');
    expect(resolveFacade('villa', 'f300')).toBe('villa/f300');
    // an arch exists only in the interior set
    expect(resolveFacade('villa', 'a100')).toBe('interior/a100');
    expect(resolveFacade('villa', 'doesNotExist')).toBeNull();
    expect(facadeCandidates('tower', 'f200')[0]).toBe('tower/f200');
  });

  it('resolves styled pieces (roofs, parapets) with a cottage fallback', () => {
    expect(resolveStyled('villa', 'parapet200')).toBe('villa/parapet200');
    expect(resolveStyled('house', 'roofBay8')).toBe('cottage/roofBay8');
  });

  it('knows module widths', () => {
    expect(moduleWidth('wall2')).toBe(2);
    expect(moduleWidth('wall05')).toBe(0.5);
    expect(moduleWidth('d200')).toBe(2);
    expect(moduleWidth('w150')).toBe(1.5);
  });
});
