import { describe, expect, it } from 'vitest';
import { loadBlueprints } from '@shared/home/blueprints';
import { BOT_HOUSES } from '@shared/home/bots';
import { botPieces } from '@shared/house/botLots';
import { catalogLookup } from '../data/houseCatalog';
import { buildPlan, isOutdoor } from '../world/plan';
import { botLayout } from './botLayout';

const bps = loadBlueprints();

describe('a bot house is the tier blueprint with its own starter furnishing', () => {
  for (const bot of BOT_HOUSES) {
    it(`${bot.name}: a ${bot.tier} that the owner plan builder assembles`, () => {
      const bp = bps[bot.tier];
      const layout = botLayout(bp);
      expect(layout.tier).toBe(bot.tier);
      // every starter entry is on the grid, in its own room, and deterministic (no clock in a uid)
      const items = layout.rooms.flatMap((r) => r.items);
      expect(items.length).toBe(bp.starter.length);
      expect(JSON.stringify(botLayout(bp))).toBe(JSON.stringify(layout));
      for (const i of items) {
        expect(i.x * 4).toBe(Math.round(i.x * 4));
        expect(i.z * 4).toBe(Math.round(i.z * 4));
      }
      const plan = buildPlan({ blueprint: bp, layout, catalog: catalogLookup });
      expect(plan.modules.length).toBeGreaterThan(100);
      expect(plan.levels.length).toBe(bp.floors.length);
      expect((plan.indoor.get(0) ?? []).length).toBeGreaterThan(2);
      // the yard shows from the street: outdoor furniture exists for every tier
      expect(plan.items.some((i) => isOutdoor({ kind: i.roomKind }))).toBe(true);
    });
  }

  it('Bot Coral has a pool, and every house yard piece names an item the catalog has', () => {
    const coral = buildPlan({
      blueprint: bps.villa,
      layout: botLayout(bps.villa),
      catalog: catalogLookup,
    });
    expect(coral.pool).not.toBeNull();
    for (const bot of BOT_HOUSES)
      for (const p of botPieces({ botId: bot.id }))
        if (p.kind === 'item') expect(catalogLookup(p.id), `${bot.id}: ${p.id}`).toBeDefined();
  });
});
