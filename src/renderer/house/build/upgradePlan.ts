// Tier upgrades (Crew House C9), as data

import { levelsOf, tierRank, type Blueprint, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import type { CatalogLookup } from '@shared/home/layout';
import type { HomeView } from '@shared/home/ipc';
import { migrateLayout } from '@shared/home/migrate';
import { TIER_NAMES } from './shop';

export interface UpgradePreview {
  tier: TierId;
  name: string;
  price: number;
  balance: number;
  after: number;
  shortBy: number;
  canAfford: boolean;
  isNext: boolean;
  floorsNow: number;
  floorsAfter: number;
  adds: string[];
  kept: number;
  toInventory: number;
  toInventoryNames: string[];
  carryOver: string;
  tagline: string;
}

/** what each house is, in a line, for the House panel's preview of the next tier */
export const TIER_TAGLINES: Readonly<Record<TierId, string>> = {
  cabin:
    'A snug one-storey cabin with a porch, a wood-smoke garden and a fire pit: the living room is the work room.',
  cottage:
    'A gabled cottage with a porch: a proper home office and a den for the console and the books.',
  house: 'Two storeys under a hip roof: bedrooms upstairs, a play room and a back patio.',
  villa:
    'A flat-roofed villa in glass and timber with a pool, a two-car garage and a game room downstairs.',
  tower:
    'Five storeys in brick and steel round an elevator core, with a gym, a library and a roof terrace.',
  skyscraper:
    'Twelve levels of curtain-wall glass, a sky lobby, a penthouse and five empty floors to fit out.',
  estate:
    'A modern estate that fills the lot: two wings round a pool court, a grand hall, a four-car garage, an orangery, a spa and a wine cellar, a master suite with its own terrace, and a glass observatory beside the rooftop helipad.',
  castle:
    'A moated stone castle, the top of the ladder: a drawbridge and portcullis, four towers and a wall-walk round the battlements, a great hall with a fireplace and a throne, a library tower, a chapel, a dungeon cinema, a water garden in the courtyard, a four-carriage coach house and the Great Tower with the best lookout in the neighbourhood.',
};

let cached: Record<TierId, Blueprint> | null = null;
function blueprints(): Record<TierId, Blueprint> {
  cached ??= loadBlueprints();
  return cached;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function describeAdditions(from: Blueprint, to: Blueprint): string[] {
  const out: string[] = [];
  const fromLevels = levelsOf(from);
  const toLevels = levelsOf(to);
  const above = (ls: number[]): number => ls.filter((l) => l >= 0).length;
  const below = (ls: number[]): number => ls.filter((l) => l < 0).length;
  if (above(toLevels) > above(fromLevels))
    out.push(`${plural(above(toLevels), 'floor')} above ground (now ${above(fromLevels)})`);
  if (below(toLevels) > below(fromLevels)) out.push('A basement');
  const fromRooms = new Set(from.floors.flatMap((f) => f.rooms.map((r) => r.id)));
  const newRooms = to.floors.flatMap((f) => f.rooms).filter((r) => !fromRooms.has(r.id));
  const named = newRooms.filter((r) => r.kind !== 'hall' && r.kind !== 'yard');
  if (named.length > 0) {
    const names = named.slice(0, 5).map((r) => r.name.toLowerCase());
    out.push(
      `New rooms: ${names.join(', ')}${named.length > 5 ? ` and ${named.length - 5} more` : ''}`,
    );
  }
  const hasKind = (bp: Blueprint, kind: string): boolean =>
    bp.floors.some((f) => f.rooms.some((r) => r.kind === kind));
  if (hasKind(to, 'pool') && !hasKind(from, 'pool')) out.push('A pool and a deck');
  if (to.garage && !from.garage)
    out.push(to.garage.bays.length > 2 ? `A ${to.garage.bays.length}-car garage` : 'A garage');
  else if (to.garage && from.garage && to.garage.bays.length > from.garage.bays.length)
    out.push(`A ${to.garage.bays.length}-car garage`);
  const lift = (bp: Blueprint): boolean => bp.connectors.some((c) => c.kind === 'elevator');
  if (lift(to) && !lift(from)) out.push('An elevator');
  const shell = to.floors.filter((f) => f.kind === 'shell').length;
  if (shell > 0) out.push(`${plural(shell, 'empty floor')} you can fit out (800 Beans each)`);
  if (hasKind(to, 'terrace') && !hasKind(from, 'terrace')) out.push('A roof terrace');
  if (out.length === 0) out.push(`A bigger ${to.name.toLowerCase()} on the same lot`);
  return out;
}

export function previewUpgrade(
  view: Pick<HomeView, 'tier' | 'blueprint' | 'layout' | 'wallet'>,
  target: TierId,
  catalog: CatalogLookup,
): UpgradePreview {
  const to = blueprints()[target];
  const moved = migrateLayout(view.layout, view.blueprint, to, catalog);
  const total = view.layout.rooms.reduce((n, r) => n + r.items.length, 0);
  const toInventory = moved.inventory.length;
  const nameOf = new Map(view.layout.rooms.flatMap((r) => r.items).map((i) => [i.uid, i.itemId]));
  const toInventoryNames = [
    ...new Set(moved.inventory.map((uid) => catalog(nameOf.get(uid) ?? '')?.name ?? 'An item')),
  ];
  const price = to.price;
  const balance = view.wallet.beans;
  const kept = total - toInventory;
  return {
    tier: target,
    name: to.name,
    price,
    balance,
    after: Math.max(0, balance - price),
    shortBy: Math.max(0, price - balance),
    canAfford: balance >= price,
    isNext: tierRank(target) === tierRank(view.tier) + 1,
    floorsNow: levelsOf(view.blueprint).length,
    floorsAfter: levelsOf(to).length,
    adds: describeAdditions(view.blueprint, to),
    kept,
    toInventory,
    toInventoryNames,
    carryOver:
      toInventory === 0
        ? `All ${plural(total, 'item')} stay in their rooms.`
        : `${plural(kept, 'item')} stay in their rooms. ${plural(toInventory, 'item')} no longer fit and go to your inventory, not sold.`,
    tagline: TIER_TAGLINES[target],
  };
}

export function upgradeNote(toInventory: number, gifts: number): string {
  const parts: string[] = [];
  if (toInventory > 0)
    parts.push(
      `${plural(toInventory, 'item')} went to your inventory because ${toInventory === 1 ? 'it' : 'they'} did not fit the new plan.`,
    );
  if (gifts > 0) parts.push(`${plural(gifts, 'free piece')} came with the new rooms.`);
  return parts.length > 0 ? parts.join(' ') : 'Everything stayed where you put it.';
}

export function upgradeToastTitle(tier: TierId): string {
  return `Upgraded to ${TIER_NAMES[tier]}`;
}

export interface Span {
  start: number;
  duration: number;
}

export interface UpgradeSequence {
  reduced: boolean;
  total: number;
  /** The camera glides to frame the new house */
  camera: Span;
  levels: { level: number; start: number; duration: number }[];
  roof: Span;
  furniture: Span;
  // The agents are let go to walk to their spots.
  agentsAt: number;
  // Reduced motion: the veil fades out, the house is swapped, the veil fades in.
  veil: { out: Span; in: Span } | null;
}

export const CAMERA_SECONDS = 0.9;
export const RISE_SECONDS = 0.7;
export const MAX_RISE_TOTAL = 3.4;

/** The timeline for a house with these levels */
export function upgradeSequence(levels: readonly number[], reduced: boolean): UpgradeSequence {
  const sorted = [...levels].sort((a, b) => a - b);
  if (reduced) {
    const out: Span = { start: 0, duration: 0.18 };
    const back: Span = { start: 0.18, duration: 0.32 };
    return {
      reduced: true,
      total: 0.5,
      camera: { start: 0, duration: 0 },
      levels: sorted.map((level) => ({ level, start: 0, duration: 0 })),
      roof: { start: 0, duration: 0 },
      furniture: { start: 0, duration: 0 },
      agentsAt: 0.5,
      veil: { out, in: back },
    };
  }
  const stagger = Math.min(0.45, Math.max(0.12, MAX_RISE_TOTAL / Math.max(1, sorted.length)));
  const begin = 0.5;
  const risen = sorted.map((level, i) => ({
    level,
    start: begin + i * stagger,
    duration: RISE_SECONDS,
  }));
  const lastEnd = risen.length > 0 ? Math.max(...risen.map((r) => r.start + r.duration)) : begin;
  const roof: Span = { start: lastEnd - 0.1, duration: 0.5 };
  const furniture: Span = { start: roof.start + 0.15, duration: 0.6 };
  const agentsAt = furniture.start + furniture.duration;
  return {
    reduced: false,
    total: agentsAt + 0.2,
    camera: { start: 0, duration: CAMERA_SECONDS },
    levels: risen,
    roof,
    furniture,
    agentsAt,
    veil: null,
  };
}

export function easeOut(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOut(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function progress(span: Span, t: number, ease: (v: number) => number): number {
  if (span.duration <= 0) return t >= span.start ? 1 : 0;
  return ease((t - span.start) / span.duration);
}

export interface SequenceState {
  camera: number;
  levels: Map<number, number>;
  roof: number;
  furniture: number;
  agents: boolean;
  // 0..1 opacity of the crossfade veil (reduced motion), 0 otherwise.
  veil: number;
  swapped: boolean;
  done: boolean;
}

export function sequenceState(seq: UpgradeSequence, t: number): SequenceState {
  const levels = new Map<number, number>();
  for (const l of seq.levels) levels.set(l.level, seq.reduced ? 1 : progress(l, t, easeOut));
  let veil = 0;
  if (seq.veil) {
    const out = progress(seq.veil.out, t, (v) => Math.min(1, Math.max(0, v)));
    const back = progress(seq.veil.in, t, (v) => Math.min(1, Math.max(0, v)));
    veil = t < seq.veil.in.start ? out : 1 - back;
  }
  return {
    camera: seq.reduced ? 1 : progress(seq.camera, t, easeInOut),
    levels,
    roof: seq.reduced ? 1 : progress(seq.roof, t, easeOut),
    furniture: seq.reduced ? 1 : progress(seq.furniture, t, easeOut),
    agents: t >= seq.agentsAt,
    veil,
    swapped: seq.veil ? t >= seq.veil.in.start : true,
    done: t >= seq.total,
  };
}
