import { describe, expect, it } from 'vitest';
import { loadBlueprints } from './blueprints';
import {
  BOT_BY_ID,
  BOT_HOUSES,
  BOT_HOUSE_IDS,
  BOT_TAG,
  EMPTY_BOT_LOT,
  MAILBOX_CARD,
  MAILBOX_PANEL_BODY,
  TIER_GATE_X,
  botByLot,
  botNameplate,
  isAnimalId,
  needsHands,
  pickBotCharacters,
  placeBots,
  repairNote,
} from './bots';
import { generateCulDeSac, validateNeighborhood } from '../house/neighborhood';
import { BUILDING_PLOT, streetPieces } from '../house/streetscape';
import { botPieces, botProps } from '../house/botLots';

const SEED = 'crew-house-v1';

describe('the bot street layout', () => {
  it('is deterministic: the same seed gives the same occupants, names and decor', () => {
    const a = placeBots(generateCulDeSac(SEED));
    const b = placeBots(generateCulDeSac(SEED));
    expect(a).toEqual(b);
    expect(streetPieces(a)).toEqual(streetPieces(b));
    expect(BOT_HOUSES.map((h) => h.name)).toEqual([
      'Bot Bramble',
      'Bot Pebble',
      'Bot Coral',
      'Bot Summit',
    ]);
  });

  it('puts four bots of four different tiers on four lots and leaves one empty lot', () => {
    const n = placeBots(generateCulDeSac(SEED));
    expect(validateNeighborhood(n)).toEqual([]);
    const kinds = n.lots.map((l) => l.occupant.kind);
    expect(kinds.filter((k) => k === 'bot')).toHaveLength(4);
    expect(kinds.filter((k) => k === 'owner')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'empty')).toHaveLength(1);
    expect(n.lots.find((l) => l.id === EMPTY_BOT_LOT)?.occupant.kind).toBe('empty');
    expect(new Set(BOT_HOUSES.map((h) => h.tier))).toEqual(
      new Set(['cottage', 'house', 'villa', 'tower']),
    );
    expect(new Set(BOT_HOUSES.map((h) => h.lotId)).size).toBe(4);
  });

  it('matches the brief: Bramble a cottage, Pebble a family house, Coral a villa, Summit a tower with a guard', () => {
    expect(BOT_BY_ID.bramble.tier).toBe('cottage');
    expect(BOT_BY_ID.pebble.tier).toBe('house');
    expect(BOT_BY_ID.coral.tier).toBe('villa');
    expect(BOT_BY_ID.summit.tier).toBe('tower');
    expect(BOT_BY_ID.summit.security).toBe('guard');
    expect(BOT_BY_ID.summit.residents.map((r) => r.activity)).toContain('guard');
    expect(BOT_BY_ID.summit.residents.map((r) => r.activity)).toContain('coaster');
    for (const id of ['bramble', 'pebble', 'coral'] as const)
      expect(BOT_BY_ID[id].security).toBe('none');
  });

  it('keeps every gate in step with its tier blueprint', () => {
    const bps = loadBlueprints();
    for (const [tier, x] of Object.entries(TIER_GATE_X))
      expect(bps[tier as keyof typeof bps].gate.at.x).toBe(x);
    for (const h of BOT_HOUSES) {
      const n = placeBots(generateCulDeSac(SEED));
      const lot = n.lots.find((l) => l.id === h.lotId);
      expect(lot?.occupant).toMatchObject({ kind: 'bot', botId: h.id, tier: h.tier });
    }
  });

  it('says it is a bot everywhere: names, nameplates, the mailbox card, the panel', () => {
    for (const h of BOT_HOUSES) {
      expect(h.name.startsWith('Bot ')).toBe(true);
      for (const r of h.residents) expect(botNameplate(r.name)).toBe(`${r.name} ${BOT_TAG}`);
    }
    expect(BOT_TAG).toBe('(bot)');
    expect(MAILBOX_CARD).toBe('This lot is waiting for a friend. Invite one to move in here.');
    expect(MAILBOX_PANEL_BODY).toBe(
      'Invite a friend with a link: when they join and you let them in, their house replaces a bot house on your street, and you can walk in.',
    );
    expect(repairNote('Bot Pebble', 40)).toBe('Bot Pebble spent 40 Beans repairing');
    expect(botByLot('lot-3')?.id).toBe('pebble');
    expect(botByLot('lot-2')).toBeUndefined();
  });
});

describe('the street pieces with bots', () => {
  const n = placeBots(generateCulDeSac(SEED));
  const pieces = streetPieces(n);

  it('keeps the "Invite a friend" sign and the survey set on the empty lot only', () => {
    const signs = pieces.filter((p) => p.id === 'inviteSign').map((p) => p.lot);
    expect(signs).toEqual(['lot-2']);
    const survey = pieces.filter((p) => p.role === 'survey-stake').map((p) => p.lot);
    expect(new Set(survey)).toEqual(new Set(['lot-2']));
    // every neighbour lot, bot or empty, still has its mailbox (the card and the E prompt hang on
    // it)
    const boxes = pieces.filter((p) => p.role === 'mailbox').map((p) => p.lot);
    expect(new Set(boxes)).toEqual(new Set(['lot-1', 'lot-2', 'lot-3', 'lot-4', 'lot-5']));
  });

  it('keeps trees out of the bot houses', () => {
    for (const lot of n.lots.filter((l) => l.occupant.kind === 'bot')) {
      const trees = pieces.filter((p) => p.lot === lot.id && p.role === 'tree');
      for (const t of trees) {
        // back to lot-local
        const dx = t.x - lot.origin.x;
        const dz = t.z - lot.origin.z;
        const lx = lot.yaw === 0 ? dx : -dx;
        const lz = lot.yaw === 0 ? dz : -dz;
        const inPlot =
          lx > BUILDING_PLOT.minX &&
          lx < BUILDING_PLOT.maxX &&
          lz > BUILDING_PLOT.minZ &&
          lz < BUILDING_PLOT.maxZ;
        expect(inPlot).toBe(false);
      }
    }
  });

  it('gives Pebble a driveway, a car and a hoop, Coral loungers, Bramble an overgrown hedge', () => {
    const by = (lot: string, role: string) =>
      pieces.filter((p) => p.lot === lot && p.role === role).length;
    expect(by('lot-3', 'driveway')).toBe(4);
    expect(by('lot-3', 'car')).toBe(1);
    expect(by('lot-3', 'hoop')).toBe(1);
    expect(by('lot-4', 'lounger')).toBe(2);
    expect(by('lot-1', 'bush')).toBeGreaterThan(9);
    expect(pieces.filter((p) => p.lot === 'lot-3' && p.role === 'car')[0]?.id).toBe(
      'carSportsSedan',
    );
  });

  it('opens the frontage fence across the driveway only', () => {
    const lot = n.lots.find((l) => l.id === 'lot-3');
    if (!lot) throw new Error('lot-3');
    const toLocalX = (x: number): number => (lot.yaw === 0 ? x - lot.origin.x : lot.origin.x - x);
    const fence = pieces.filter((p) => p.lot === 'lot-3' && p.role === 'fence');
    const frontage = fence.filter((p) => Math.abs(Math.abs(p.z - lot.origin.z) - 0.2) < 1e-6);
    expect(frontage.length).toBeGreaterThan(8);
    for (const f of frontage) {
      const x = toLocalX(f.x);
      expect(x > 7.2 && x < 9.8).toBe(false);
    }
  });

  it('has loose props only within the lot and no more than a dozen each', () => {
    for (const h of BOT_HOUSES) {
      const props = botProps(h.id);
      expect(props.length).toBeGreaterThan(3);
      expect(props.length).toBeLessThanOrEqual(12);
      for (const p of props) {
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(40);
        expect(p.z).toBeGreaterThan(0);
        expect(p.z).toBeLessThan(48);
      }
      expect(botPieces({ botId: h.id }).every((p) => p.x > 0 && p.x < 40)).toBe(true);
    }
    expect(botProps('bramble').some((p) => p.kind === 'bike')).toBe(true);
  });
});

describe('who lives on the street', () => {
  it('never doubles up on the owner characters while another is free', () => {
    const picks = pickBotCharacters(['fumiriya', 'pug', 'maya', 'theo', 'cat']);
    for (const id of picks.values())
      expect(['fumiriya', 'pug', 'maya', 'theo', 'cat']).not.toContain(id);
    // with only the first hire on the street everybody on it is somebody different
    const few = pickBotCharacters(['fumiriya']);
    expect(new Set(few.values()).size).toBe(few.size);
  });

  it('is deterministic and gives every resident a character', () => {
    const a = pickBotCharacters(['fumiriya']);
    const b = pickBotCharacters(['fumiriya']);
    expect([...a]).toEqual([...b]);
    expect(a.size).toBe(BOT_HOUSES.flatMap((h) => h.residents).length);
  });

  it('keeps animals off the jobs that need hands', () => {
    const picks = pickBotCharacters([]);
    for (const h of BOT_HOUSES)
      for (const [i, r] of h.residents.entries())
        if (needsHands(r.activity) || i === 0)
          expect(isAnimalId(picks.get(r.id) ?? '')).toBe(false);
    // everyone can be drawn, whatever the user has hired
    const crowded = pickBotCharacters([
      'shibu',
      'shino',
      'victoria',
      'vita',
      'vivi',
      'maya',
      'theo',
    ]);
    expect(crowded.size).toBe(picks.size);
  });

  it('keeps the guard off a taken character when others are free', () => {
    const picks = pickBotCharacters(['theo']);
    expect(picks.get('summit-gus')).not.toBe('theo');
    expect(BOT_HOUSE_IDS).toHaveLength(4);
  });
});
