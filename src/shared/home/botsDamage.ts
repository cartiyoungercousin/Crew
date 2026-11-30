// Prank damage on the bot houses (Crew House toys), as pure data

import { asColorIndex, isStencilId, STENCIL_IDS, type StencilId } from './botsStencils';
import { isBotHouseId, BOT_BY_ID, type BotHouseId } from './bots';

// (a 'hole' kind used to come from the shovel
export type DamageKind = 'stencil' | 'scorch' | 'splash';
export const DAMAGE_KINDS: readonly DamageKind[] = ['stencil', 'scorch', 'splash'];

export const REPAIR_MIN_MS = 2 * 60 * 1000;
export const REPAIR_MAX_MS = 5 * 60 * 1000;
/** A splash dries on its own (and needs no repair) */
export const SPLASH_DRY_MS = 40 * 1000;
export const MAX_MARKS_PER_HOUSE = 36;
export const MAX_SPLASHES_PER_HOUSE = 10;
// The bots' pretend price of a repair, by kind (never the user's Beans).
export const REPAIR_BEANS: Readonly<Record<DamageKind, number>> = {
  stencil: 10,
  scorch: 15,
  splash: 0,
};
/** A repair trip fixes at most this many things (the bot comes back for the rest) */
export const TRIP_MAX = 5;

export interface Damage {
  id: string;
  houseId: BotHouseId;
  kind: DamageKind;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** metres across */
  size: number;
  stencil: StencilId | null;
  color: number;
  spin: number;
  /** Milliseconds since the epoch */
  at: number;
  repairAt: number;
}

export interface PrankBack {
  id: string;
  at: number;
  stencil: StencilId;
  color: number;
  /** Which spot along the user's fence */
  slot: number;
  status: 'pending' | 'left' | 'repaired';
  leftAt?: number;
}

export const PRANK_REPAIR_BEANS = 20;
export const PRANK_FADE_MS = 24 * 60 * 60 * 1000;
export const PRANK_MIN_GAP_MS = 30 * 60 * 1000;
export const PRANK_MIN_AWAY_MS = 60 * 1000;
/** the fence spots a bot may spray (the user's fence has this many pickets runs */
export const PRANK_SLOTS = 8;

export interface BotWorld {
  v: 1;
  damage: Damage[];
  tipSeen: boolean;
  prank: PrankBack | null;
  lastPrankAt: number;
  /** Serial for damage ids */
  seq: number;
}

export const BOT_WORLD_KEY = 'crew.houseBots';

export function emptyBotWorld(): BotWorld {
  return { v: 1, damage: [], tipSeen: false, prank: null, lastPrankAt: 0, seq: 0 };
}

// FNV-1a: a stable number for a string.
export function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// How long a bot waits before it repairs this damage
export function repairDelayMs(id: string): number {
  const k = hash32(`repair:${id}`) / 4294967296;
  return Math.round(REPAIR_MIN_MS + k * (REPAIR_MAX_MS - REPAIR_MIN_MS));
}

export interface DamageInput {
  houseId: BotHouseId;
  kind: DamageKind;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  size: number;
  stencil?: StencilId | null;
  color?: number;
}

export type AddResult =
  | { ok: true; world: BotWorld; damage: Damage; dropped: Damage[] }
  | { ok: false; world: BotWorld; reason: 'guard' | 'bad_input' };

const finite = (v: number): boolean => Number.isFinite(v);

export function addDamage(world: BotWorld, input: DamageInput, now: number): AddResult {
  const bot = BOT_BY_ID[input.houseId];
  if (!bot) return { ok: false, world, reason: 'bad_input' };
  if (bot.security === 'guard') return { ok: false, world, reason: 'guard' };
  if (![input.x, input.y, input.z, input.nx, input.ny, input.nz, input.size].every(finite))
    return { ok: false, world, reason: 'bad_input' };
  const seq = world.seq + 1;
  const id = `${input.houseId}-${seq}`;
  const len = Math.hypot(input.nx, input.ny, input.nz) || 1;
  const damage: Damage = {
    id,
    houseId: input.houseId,
    kind: input.kind,
    x: input.x,
    y: input.y,
    z: input.z,
    nx: input.nx / len,
    ny: input.ny / len,
    nz: input.nz / len,
    size: Math.max(0.1, Math.min(6, input.size)),
    stencil: input.kind === 'stencil' ? (input.stencil ?? 'star') : null,
    color: asColorIndex(input.color) ?? 0,
    spin: ((hash32(id) % 1000) / 1000 - 0.5) * 0.5,
    at: now,
    repairAt: now + (input.kind === 'splash' ? SPLASH_DRY_MS : repairDelayMs(id)),
  };
  let list = [...world.damage, damage];
  const dropped: Damage[] = [];
  const marks = list.filter(
    (d) => d.houseId === input.houseId && (d.kind === 'stencil' || d.kind === 'scorch'),
  );
  for (let i = 0; i < marks.length - MAX_MARKS_PER_HOUSE; i++) dropped.push(marks[i] as Damage);
  const splashes = list.filter((d) => d.houseId === input.houseId && d.kind === 'splash');
  for (let i = 0; i < splashes.length - MAX_SPLASHES_PER_HOUSE; i++)
    dropped.push(splashes[i] as Damage);
  if (dropped.length > 0) {
    const gone = new Set(dropped.map((d) => d.id));
    list = list.filter((d) => !gone.has(d.id));
  }
  return { ok: true, world: { ...world, damage: list, seq }, damage, dropped };
}

export function damageOf(world: BotWorld, houseId: BotHouseId): Damage[] {
  return world.damage.filter((d) => d.houseId === houseId);
}

export function dueDamage(world: BotWorld, houseId: BotHouseId, now: number): Damage[] {
  return world.damage
    .filter((d) => d.houseId === houseId && d.repairAt <= now)
    .sort((a, b) => a.repairAt - b.repairAt);
}

export function planTrip(due: readonly Damage[]): Damage[] {
  const work = due.filter((d) => d.kind !== 'splash');
  const first = work[0];
  if (!first) return [];
  return [...work]
    .sort(
      (a, b) => Math.hypot(a.x - first.x, a.z - first.z) - Math.hypot(b.x - first.x, b.z - first.z),
    )
    .slice(0, TRIP_MAX);
}

export function removeDamage(world: BotWorld, ids: Iterable<string>): BotWorld {
  const gone = new Set(ids);
  if (gone.size === 0) return world;
  return { ...world, damage: world.damage.filter((d) => !gone.has(d.id)) };
}

export function tripBeans(list: readonly Damage[]): number {
  return list.reduce((sum, d) => sum + REPAIR_BEANS[d.kind], 0);
}

export function serializeBotWorld(world: BotWorld): string {
  return JSON.stringify({ ...world, damage: world.damage.filter((d) => d.kind !== 'splash') });
}

function num(v: unknown, lo: number, hi: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
}

function parseDamage(raw: unknown, now: number): Damage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id.length > 40) return null;
  if (!isBotHouseId(r.houseId)) return null;
  if (typeof r.kind !== 'string' || !(DAMAGE_KINDS as readonly string[]).includes(r.kind))
    return null;
  const kind = r.kind as DamageKind;
  if (kind === 'splash') return null;
  const x = num(r.x, -10, 60);
  const y = num(r.y, -5, 40);
  const z = num(r.z, -10, 60);
  const nx = num(r.nx, -1.01, 1.01);
  const ny = num(r.ny, -1.01, 1.01);
  const nz = num(r.nz, -1.01, 1.01);
  const size = num(r.size, 0.1, 6);
  const spin = num(r.spin, -3.2, 3.2);
  const at = num(r.at, 0, now + 60_000);
  const repairAt = num(r.repairAt, 0, now + 24 * 3600_000);
  if ([x, y, z, nx, ny, nz, size, spin, at, repairAt].some((v) => v === null)) return null;
  const color = asColorIndex(r.color) ?? 0;
  const stencil = isStencilId(r.stencil) ? r.stencil : null;
  if (kind === 'stencil' && stencil === null) return null;
  // a repair never comes the moment the street loads: the user sees what was left, then a bot comes
  // out
  const repair = Math.max(repairAt as number, now + 20_000 + (hash32(r.id) % 40_000));
  return {
    id: r.id,
    houseId: r.houseId,
    kind,
    x: x as number,
    y: y as number,
    z: z as number,
    nx: nx as number,
    ny: ny as number,
    nz: nz as number,
    size: size as number,
    stencil,
    color,
    spin: spin as number,
    at: at as number,
    repairAt: repair,
  };
}

function parsePrank(raw: unknown, now: number): PrankBack | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id.length > 40) return null;
  if (!isStencilId(r.stencil)) return null;
  const color = asColorIndex(r.color);
  const slot = typeof r.slot === 'number' && Number.isInteger(r.slot) ? r.slot : null;
  const at = num(r.at, 0, now + 60_000);
  if (color === null || slot === null || slot < 0 || slot >= PRANK_SLOTS || at === null)
    return null;
  if (r.status !== 'pending' && r.status !== 'left' && r.status !== 'repaired') return null;
  const leftAt = r.leftAt === undefined ? undefined : (num(r.leftAt, 0, now + 60_000) ?? undefined);
  return { id: r.id, at, stencil: r.stencil, color, slot, status: r.status, leftAt };
}

// Read what was stored. Anything malformed is dropped (never thrown): a bad file gives a clean
// street.
export function parseBotWorld(text: string | null | undefined, now: number): BotWorld {
  const world = emptyBotWorld();
  if (!text || text.length > 200_000) return world;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return world;
  }
  if (typeof raw !== 'object' || raw === null) return world;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return world;
  const damage: Damage[] = [];
  if (Array.isArray(r.damage)) {
    for (const d of r.damage.slice(0, 400)) {
      const ok = parseDamage(d, now);
      if (ok) damage.push(ok);
    }
  }
  // the caps hold for what was stored too
  const marks = new Map<string, number>();
  const kept = damage.filter((d) => {
    const n = (marks.get(d.houseId) ?? 0) + 1;
    marks.set(d.houseId, n);
    return n <= MAX_MARKS_PER_HOUSE;
  });
  // houses with a guard hold no damage whatever the file says
  const guarded = kept.filter((d) => BOT_BY_ID[d.houseId]?.security !== 'guard');
  const seq = Math.max(
    0,
    ...guarded.map((d) => Number(d.id.split('-')[1]) || 0),
    typeof r.seq === 'number' && Number.isFinite(r.seq) ? Math.min(1e9, Math.max(0, r.seq)) : 0,
  );
  const prank = parsePrank(r.prank, now);
  return {
    v: 1,
    damage: guarded,
    tipSeen: r.tipSeen === true,
    prank,
    lastPrankAt: num(r.lastPrankAt, 0, now + 60_000) ?? 0,
    seq,
  };
}

export interface PrankCheck {
  enabled: boolean;
  now: number;
  lastPrankAt: number;
  awayMs: number;
  pending: boolean;
  // A number in [0, 1) (a seeded roll in tests).
  roll: number;
}

export function shouldPrankBack(c: PrankCheck): boolean {
  if (!c.enabled || c.pending) return false;
  if (c.awayMs < PRANK_MIN_AWAY_MS) return false;
  if (c.now - c.lastPrankAt < PRANK_MIN_GAP_MS) return false;
  return c.roll < 0.34;
}

export function newPrank(
  world: BotWorld,
  now: number,
  rolls: readonly [number, number, number],
): PrankBack {
  const stencil = STENCIL_IDS[
    Math.floor(rolls[0] * STENCIL_IDS.length) % STENCIL_IDS.length
  ] as StencilId;
  return {
    id: `prank-${world.seq + 1}-${now.toString(36)}`,
    at: now,
    stencil,
    color: Math.floor(rolls[1] * 8) % 8,
    slot: Math.floor(rolls[2] * PRANK_SLOTS) % PRANK_SLOTS,
    status: 'pending',
  };
}

export function prankVisible(p: PrankBack | null, now: number): boolean {
  if (!p) return false;
  if (p.status === 'pending') return true;
  if (p.status === 'repaired') return false;
  return now < (p.leftAt ?? p.at) + PRANK_FADE_MS;
}

export function prankAlpha(p: PrankBack | null, now: number): number {
  if (!p || !prankVisible(p, now)) return 0;
  if (p.status === 'pending') return 1;
  const end = (p.leftAt ?? p.at) + PRANK_FADE_MS;
  return Math.max(0, Math.min(1, (end - now) / (60 * 60 * 1000)));
}

export function leavePrank(world: BotWorld, now: number): BotWorld {
  const p = world.prank;
  if (!p || p.status !== 'pending') return world;
  return { ...world, prank: { ...p, status: 'left', leftAt: now } };
}

export function repairPrank(world: BotWorld): BotWorld {
  const p = world.prank;
  if (!p || p.status === 'repaired') return world;
  return { ...world, prank: { ...p, status: 'repaired' } };
}

export function markPranked(world: BotWorld, prank: PrankBack): BotWorld {
  return { ...world, prank, lastPrankAt: prank.at, seq: world.seq + 1 };
}
