// House snapshots and presence frames (Crew House A5)

import { TIER_IDS, TIER_STYLE, type TierId } from './blueprint';
import type { VisualState } from '../agent';
import {
  GRID,
  IssueList,
  ID_PATTERN,
  isFiniteNumber,
  isRecord,
  onGrid,
  type Validated,
} from './geometry';
import type { HomeLayout } from './layout';
import { FACADE_STYLES, type FacadeStyleId } from '../house/moduleTable';
import { PRESENCE_STATES, type CoarsePresence } from '../house/presence';

export const SNAPSHOT_EXTENSION = '.crewhome';
/** Hard cap on the file size (bytes of JSON) */
export const SNAPSHOT_MAX_BYTES = 256 * 1024;
export const PRESENCE_MAX_BYTES = 2 * 1024;
export const MAX_SNAPSHOT_AGENTS = 16;
export const MAX_SNAPSHOT_ROOMS = 64;
export const MAX_ITEMS_PER_ROOM = 400;
export const MAX_SPOT_INDEX = 511;

// The fields each document may contain
export const SNAPSHOT_KEYS = [
  'format',
  'version',
  'day',
  'revision',
  'tier',
  'style',
  'expansions',
  'houseName',
  'rooms',
  'avatar',
  'agents',
  'today',
  'comfort',
] as const;
export const SNAPSHOT_ROOM_KEYS = ['roomId', 'floorMat', 'wallMat', 'items'] as const;
export const SNAPSHOT_ITEM_KEYS = ['itemId', 'x', 'z', 'rot', 'variant', 'mountY'] as const;
export const SNAPSHOT_AGENT_KEYS = ['slot', 'characterId', 'name'] as const;
export const SNAPSHOT_AVATAR_KEYS = ['characterId'] as const;
export const SNAPSHOT_TODAY_KEYS = ['tasksDone'] as const;
export const PRESENCE_KEYS = ['format', 'version', 'revision', 'seq', 'agents'] as const;
export const PRESENCE_AGENT_KEYS = ['slot', 'presence', 'spot'] as const;

const NAME_PATTERN = /^[\p{L}\p{N} .'_-]{1,24}$/u;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function safeName(name: string): string | undefined {
  const trimmed = name.trim().slice(0, 24);
  return NAME_PATTERN.test(trimmed) ? trimmed : undefined;
}

function onlyKeys(
  obj: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  issues: IssueList,
): void {
  for (const k of Object.keys(obj))
    if (!allowed.includes(k)) issues.add(path ? `${path}.${k}` : k, 'unknown field');
}

function idOrNull(v: unknown): boolean {
  return v === null || (typeof v === 'string' && ID_PATTERN.test(v));
}

function isIdString(v: unknown): v is string {
  return typeof v === 'string' && ID_PATTERN.test(v);
}

export const COARSE_STATES = ['working', 'thinking', 'waiting', 'done', 'idle'] as const;
export type CoarseState = (typeof COARSE_STATES)[number];

export function coarseState(visual: VisualState): CoarseState {
  switch (visual) {
    case 'thinking':
      return 'thinking';
    case 'reading':
    case 'editing':
    case 'running':
    case 'web':
    case 'subagent':
      return 'working';
    case 'needs_approval':
    case 'blocked':
    case 'error':
      return 'waiting';
    case 'done':
      return 'done';
    case 'idle':
      return 'idle';
  }
}

export const HOUSE_SNAPSHOT_FORMAT = 'crew-house-snapshot';
export const HOUSE_SNAPSHOT_VERSION = 2;
export const CUSTOM_CHARACTER_ID = 'custom';

export interface SnapshotItem {
  itemId: string;
  x: number;
  z: number;
  rot: number;
  variant: string | null;
  mountY?: number;
}

export interface SnapshotRoom {
  roomId: string;
  floorMat: string | null;
  wallMat: string | null;
  items: SnapshotItem[];
}

export interface HouseSnapshotAgent {
  // 0-based position in the house (never the agent id).
  slot: number;
  characterId: string | null;
  name?: string;
}

export interface HouseSnapshotV2 {
  format: typeof HOUSE_SNAPSHOT_FORMAT;
  version: 2;
  day: string;
  revision: number;
  tier: TierId;
  // Facade style (TIER_STYLE of the tier; the tier id for the first five): which bundled facade set
  // to draw.
  style: FacadeStyleId;
  expansions: string[];
  houseName?: string;
  rooms: SnapshotRoom[];
  avatar: { characterId: string | null };
  agents: HouseSnapshotAgent[];
  today: { tasksDone: number };
  comfort: number;
}

/** What the exporter gathers in main (full detail; redaction happens in buildHouseSnapshot) */
export interface HouseSnapshotSource {
  day: string;
  revision: number;
  layout: HomeLayout;
  omitRoomIds?: ReadonlySet<string>;
  avatarCharacterId: string | null;
  agents: readonly { id: string; name: string; characterId: string | null }[];
  houseName?: string;
  tasksDoneToday: number;
  comfort: number;
}

export interface HouseSnapshotOptions {
  includeNames: boolean;
  includeHouseName?: boolean;
  // Bundled roster character ids; anything else becomes null.
  rosterIds: ReadonlySet<string>;
}

export function buildHouseSnapshot(
  src: HouseSnapshotSource,
  opts: HouseSnapshotOptions,
): HouseSnapshotV2 {
  const rooms: SnapshotRoom[] = src.layout.rooms
    .filter((r) => !src.omitRoomIds?.has(r.roomId))
    .map((r) => ({
      roomId: r.roomId,
      floorMat: r.floorMat,
      wallMat: r.wallMat,
      items: r.items.map((it) => {
        const out: SnapshotItem = {
          itemId: it.itemId,
          x: it.x,
          z: it.z,
          rot: it.rot,
          variant: it.variant,
        };
        if (it.mountY !== undefined) out.mountY = it.mountY;
        return out;
      }),
    }));
  const roster = (id: string | null): string | null => {
    if (!id) return null;
    return opts.rosterIds.has(id) && ID_PATTERN.test(id) ? id : CUSTOM_CHARACTER_ID;
  };
  const agents = src.agents.slice(0, MAX_SNAPSHOT_AGENTS).map((a, slot) => {
    const out: HouseSnapshotAgent = { slot, characterId: roster(a.characterId) };
    if (opts.includeNames) {
      const n = safeName(a.name);
      if (n) out.name = n;
    }
    return out;
  });
  const snapshot: HouseSnapshotV2 = {
    format: HOUSE_SNAPSHOT_FORMAT,
    version: 2,
    day: src.day,
    revision: Math.max(0, Math.floor(src.revision)),
    tier: src.layout.tier,
    style: TIER_STYLE[src.layout.tier],
    expansions: [...src.layout.expansions],
    rooms,
    avatar: { characterId: roster(src.avatarCharacterId) },
    agents,
    today: { tasksDone: Math.max(0, Math.floor(src.tasksDoneToday)) },
    comfort: Math.max(0, Math.round(src.comfort)),
  };
  if (opts.includeHouseName && src.houseName) {
    const n = safeName(src.houseName);
    if (n) snapshot.houseName = n;
  }
  return snapshot;
}

export interface SnapshotValidateOptions {
  knownItem?: (itemId: string) => boolean;
  /** Room ids must exist in the bundled blueprint of the snapshot's tier */
  knownRoom?: (tier: TierId, roomId: string) => boolean;
}

export function validateHouseSnapshot(
  input: unknown,
  jsonBytes?: number,
  opts: SnapshotValidateOptions = {},
): Validated<HouseSnapshotV2> {
  const issues = new IssueList();
  if (jsonBytes !== undefined && jsonBytes > SNAPSHOT_MAX_BYTES) {
    issues.add('', `larger than ${SNAPSHOT_MAX_BYTES} bytes`);
    return issues.result(input as HouseSnapshotV2);
  }
  if (!isRecord(input)) {
    issues.add('', 'must be an object');
    return issues.result(input as HouseSnapshotV2);
  }
  onlyKeys(input, SNAPSHOT_KEYS, '', issues);
  if (input.format !== HOUSE_SNAPSHOT_FORMAT)
    issues.add('format', `must be "${HOUSE_SNAPSHOT_FORMAT}"`);
  if (input.version !== HOUSE_SNAPSHOT_VERSION) issues.add('version', 'must be 2');
  if (typeof input.day !== 'string' || !DAY_PATTERN.test(input.day))
    issues.add('day', 'YYYY-MM-DD');
  if (!Number.isInteger(input.revision) || (input.revision as number) < 0)
    issues.add('revision', 'whole number');
  const tier = TIER_IDS.includes(input.tier as TierId) ? (input.tier as TierId) : null;
  if (!tier) issues.add('tier', 'unknown tier');
  if (!FACADE_STYLES.includes(input.style as never) || (tier && input.style !== TIER_STYLE[tier]))
    issues.add('style', "must be the tier's facade set");
  if (!Array.isArray(input.expansions) || !input.expansions.every(isIdString))
    issues.add('expansions', 'ids only');
  if (
    input.houseName !== undefined &&
    (typeof input.houseName !== 'string' || !NAME_PATTERN.test(input.houseName))
  )
    issues.add('houseName', 'plain name, 24 characters');
  if (!Array.isArray(input.rooms) || input.rooms.length > MAX_SNAPSHOT_ROOMS)
    issues.add('rooms', `at most ${MAX_SNAPSHOT_ROOMS} rooms`);
  else {
    const seen = new Set<string>();
    input.rooms.forEach((r, i) => {
      const p = `rooms[${i}]`;
      if (!isRecord(r)) return issues.add(p, 'must be an object');
      onlyKeys(r, SNAPSHOT_ROOM_KEYS, p, issues);
      if (!isIdString(r.roomId)) issues.add(`${p}.roomId`, 'id');
      else {
        if (seen.has(r.roomId)) issues.add(`${p}.roomId`, 'duplicate room');
        seen.add(r.roomId);
        if (tier && opts.knownRoom && !opts.knownRoom(tier, r.roomId))
          issues.add(`${p}.roomId`, 'not a room of this tier');
      }
      if (!idOrNull(r.floorMat)) issues.add(`${p}.floorMat`, 'id or null');
      if (!idOrNull(r.wallMat)) issues.add(`${p}.wallMat`, 'id or null');
      if (!Array.isArray(r.items) || r.items.length > MAX_ITEMS_PER_ROOM)
        return issues.add(`${p}.items`, `at most ${MAX_ITEMS_PER_ROOM} items`);
      r.items.forEach((it, j) => {
        const q = `${p}.items[${j}]`;
        if (!isRecord(it)) return issues.add(q, 'must be an object');
        onlyKeys(it, SNAPSHOT_ITEM_KEYS, q, issues);
        if (!isIdString(it.itemId)) issues.add(`${q}.itemId`, 'id');
        else if (opts.knownItem && !opts.knownItem(it.itemId))
          issues.add(`${q}.itemId`, 'not in the bundled catalog');
        if (
          !isFiniteNumber(it.x) ||
          !isFiniteNumber(it.z) ||
          !onGrid(it.x, GRID) ||
          !onGrid(it.z, GRID) ||
          it.x < 0 ||
          it.z < 0 ||
          it.x > 200 ||
          it.z > 200
        ) {
          issues.add(`${q}.x`, 'grid position on the lot');
        }
        if (!isFiniteNumber(it.rot) || it.rot < 0 || it.rot >= 360) issues.add(`${q}.rot`, '0-359');
        if (!idOrNull(it.variant)) issues.add(`${q}.variant`, 'id or null');
        if (
          it.mountY !== undefined &&
          (!isFiniteNumber(it.mountY) || it.mountY < 0 || it.mountY > 5)
        )
          issues.add(`${q}.mountY`, '0-5');
      });
    });
  }
  if (!isRecord(input.avatar)) issues.add('avatar', 'must be an object');
  else {
    onlyKeys(input.avatar, SNAPSHOT_AVATAR_KEYS, 'avatar', issues);
    if (!idOrNull(input.avatar.characterId)) issues.add('avatar.characterId', 'id or null');
  }
  if (!Array.isArray(input.agents) || input.agents.length > MAX_SNAPSHOT_AGENTS)
    issues.add('agents', `at most ${MAX_SNAPSHOT_AGENTS}`);
  else {
    input.agents.forEach((a, i) => {
      const p = `agents[${i}]`;
      if (!isRecord(a)) return issues.add(p, 'must be an object');
      onlyKeys(a, SNAPSHOT_AGENT_KEYS, p, issues);
      if (a.slot !== i) issues.add(`${p}.slot`, 'must equal its position');
      if (!idOrNull(a.characterId)) issues.add(`${p}.characterId`, 'id or null');
      if (a.name !== undefined && (typeof a.name !== 'string' || !NAME_PATTERN.test(a.name)))
        issues.add(`${p}.name`, 'plain name, 24 characters');
    });
  }
  if (!isRecord(input.today)) issues.add('today', 'must be an object');
  else {
    onlyKeys(input.today, SNAPSHOT_TODAY_KEYS, 'today', issues);
    if (!Number.isInteger(input.today.tasksDone) || (input.today.tasksDone as number) < 0)
      issues.add('today.tasksDone', 'whole number');
  }
  if (
    !Number.isInteger(input.comfort) ||
    (input.comfort as number) < 0 ||
    (input.comfort as number) > 10_000
  )
    issues.add('comfort', 'whole number');
  return issues.result(input as unknown as HouseSnapshotV2);
}

export const PRESENCE_FORMAT = 'crew-house-presence';
export const PRESENCE_VERSION = 1;

export interface PresenceAgent {
  slot: number;
  presence: CoarsePresence;
  spot: number | null;
}

export interface PresenceFrameV1 {
  format: typeof PRESENCE_FORMAT;
  version: 1;
  // Which snapshot revision the spot indices apply to.
  revision: number;
  seq: number;
  agents: PresenceAgent[];
}

export interface PresenceSource {
  revision: number;
  seq: number;
  agents: readonly { presence: CoarsePresence; spot: number | null }[];
}

export function buildPresenceFrame(src: PresenceSource): PresenceFrameV1 {
  return {
    format: PRESENCE_FORMAT,
    version: 1,
    revision: Math.max(0, Math.floor(src.revision)),
    seq: Math.max(0, Math.floor(src.seq)),
    agents: src.agents.slice(0, MAX_SNAPSHOT_AGENTS).map((a, slot) => ({
      slot,
      presence: a.presence,
      spot:
        a.spot !== null && Number.isInteger(a.spot) && a.spot >= 0 && a.spot <= MAX_SPOT_INDEX
          ? a.spot
          : null,
    })),
  };
}

export function validatePresenceFrame(
  input: unknown,
  jsonBytes?: number,
): Validated<PresenceFrameV1> {
  const issues = new IssueList();
  if (jsonBytes !== undefined && jsonBytes > PRESENCE_MAX_BYTES) {
    issues.add('', `larger than ${PRESENCE_MAX_BYTES} bytes`);
    return issues.result(input as PresenceFrameV1);
  }
  if (!isRecord(input)) {
    issues.add('', 'must be an object');
    return issues.result(input as PresenceFrameV1);
  }
  onlyKeys(input, PRESENCE_KEYS, '', issues);
  if (input.format !== PRESENCE_FORMAT) issues.add('format', `must be "${PRESENCE_FORMAT}"`);
  if (input.version !== PRESENCE_VERSION) issues.add('version', 'must be 1');
  if (!Number.isInteger(input.revision) || (input.revision as number) < 0)
    issues.add('revision', 'whole number');
  if (!Number.isInteger(input.seq) || (input.seq as number) < 0) issues.add('seq', 'whole number');
  if (!Array.isArray(input.agents) || input.agents.length > MAX_SNAPSHOT_AGENTS)
    issues.add('agents', `at most ${MAX_SNAPSHOT_AGENTS}`);
  else {
    input.agents.forEach((a, i) => {
      const p = `agents[${i}]`;
      if (!isRecord(a)) return issues.add(p, 'must be an object');
      onlyKeys(a, PRESENCE_AGENT_KEYS, p, issues);
      if (a.slot !== i) issues.add(`${p}.slot`, 'must equal its position');
      if (!PRESENCE_STATES.includes(a.presence as CoarsePresence))
        issues.add(`${p}.presence`, 'coarse presence only');
      if (
        a.spot !== null &&
        (!Number.isInteger(a.spot) || (a.spot as number) < 0 || (a.spot as number) > MAX_SPOT_INDEX)
      )
        issues.add(`${p}.spot`, 'index or null');
    });
  }
  return issues.result(input as unknown as PresenceFrameV1);
}

export const SNAPSHOT_FORMAT = 'crew-home-snapshot';
export const SNAPSHOT_VERSION = 1;
const V1_TIERS = ['desk', 'studio', 'office', 'house', 'house_garage'] as const;

export interface HomeSnapshotV1 {
  format: typeof SNAPSHOT_FORMAT;
  version: 1;
  day: string;
  tier: (typeof V1_TIERS)[number];
  expansions: string[];
  rooms: SnapshotRoom[];
  ownedDecor: string[];
  avatar: { characterId: string | null };
  agents: {
    slot: number;
    characterId: string | null;
    state: CoarseState;
    desk: number | null;
    name?: string;
  }[];
  today: { tasksDone: number };
  comfort: number;
}

export function validateSnapshotV1(input: unknown, jsonBytes?: number): Validated<HomeSnapshotV1> {
  const issues = new IssueList();
  if (jsonBytes !== undefined && jsonBytes > SNAPSHOT_MAX_BYTES) {
    issues.add('', `larger than ${SNAPSHOT_MAX_BYTES} bytes`);
    return issues.result(input as HomeSnapshotV1);
  }
  if (!isRecord(input)) {
    issues.add('', 'must be an object');
    return issues.result(input as HomeSnapshotV1);
  }
  onlyKeys(
    input,
    [
      'format',
      'version',
      'day',
      'tier',
      'expansions',
      'rooms',
      'ownedDecor',
      'avatar',
      'agents',
      'today',
      'comfort',
    ],
    '',
    issues,
  );
  if (input.format !== SNAPSHOT_FORMAT) issues.add('format', `must be "${SNAPSHOT_FORMAT}"`);
  if (input.version !== SNAPSHOT_VERSION) issues.add('version', 'must be 1');
  if (typeof input.day !== 'string' || !DAY_PATTERN.test(input.day))
    issues.add('day', 'YYYY-MM-DD');
  if (!V1_TIERS.includes(input.tier as never)) issues.add('tier', 'unknown tier');
  if (!Array.isArray(input.expansions) || !input.expansions.every(isIdString))
    issues.add('expansions', 'ids only');
  if (
    !Array.isArray(input.ownedDecor) ||
    input.ownedDecor.length > 2000 ||
    !input.ownedDecor.every(isIdString)
  )
    issues.add('ownedDecor', 'ids only');
  if (!Array.isArray(input.rooms) || input.rooms.length > 32)
    issues.add('rooms', 'at most 32 rooms');
  else {
    input.rooms.forEach((r, i) => {
      const p = `rooms[${i}]`;
      if (!isRecord(r)) return issues.add(p, 'must be an object');
      onlyKeys(r, ['roomId', 'floorMat', 'wallMat', 'items'], p, issues);
      if (!isIdString(r.roomId)) issues.add(`${p}.roomId`, 'id');
      if (!idOrNull(r.floorMat)) issues.add(`${p}.floorMat`, 'id or null');
      if (!idOrNull(r.wallMat)) issues.add(`${p}.wallMat`, 'id or null');
      if (!Array.isArray(r.items) || r.items.length > MAX_ITEMS_PER_ROOM)
        return issues.add(`${p}.items`, `at most ${MAX_ITEMS_PER_ROOM} items`);
      r.items.forEach((it, j) => {
        const q = `${p}.items[${j}]`;
        if (!isRecord(it)) return issues.add(q, 'must be an object');
        onlyKeys(it, ['itemId', 'x', 'z', 'rot', 'variant', 'mountY'], q, issues);
        if (!isIdString(it.itemId)) issues.add(`${q}.itemId`, 'id');
        if (
          !isFiniteNumber(it.x) ||
          !isFiniteNumber(it.z) ||
          !onGrid(it.x) ||
          !onGrid(it.z) ||
          it.x < 0 ||
          it.z < 0 ||
          it.x > 200 ||
          it.z > 200
        )
          issues.add(`${q}.x`, 'grid position on the lot');
        if (!isFiniteNumber(it.rot) || it.rot < 0 || it.rot >= 360) issues.add(`${q}.rot`, '0-359');
        if (!idOrNull(it.variant)) issues.add(`${q}.variant`, 'id or null');
        if (
          it.mountY !== undefined &&
          (!isFiniteNumber(it.mountY) || it.mountY < 0 || it.mountY > 5)
        )
          issues.add(`${q}.mountY`, '0-5');
      });
    });
  }
  if (!isRecord(input.avatar)) issues.add('avatar', 'must be an object');
  else {
    onlyKeys(input.avatar, ['characterId'], 'avatar', issues);
    if (!idOrNull(input.avatar.characterId)) issues.add('avatar.characterId', 'id or null');
  }
  if (!Array.isArray(input.agents) || input.agents.length > MAX_SNAPSHOT_AGENTS)
    issues.add('agents', `at most ${MAX_SNAPSHOT_AGENTS}`);
  else {
    input.agents.forEach((a, i) => {
      const p = `agents[${i}]`;
      if (!isRecord(a)) return issues.add(p, 'must be an object');
      onlyKeys(a, ['slot', 'characterId', 'state', 'desk', 'name'], p, issues);
      if (a.slot !== i) issues.add(`${p}.slot`, 'must equal its position');
      if (!idOrNull(a.characterId)) issues.add(`${p}.characterId`, 'id or null');
      if (!COARSE_STATES.includes(a.state as CoarseState))
        issues.add(`${p}.state`, 'coarse state only');
      if (a.desk !== null && (!Number.isInteger(a.desk) || (a.desk as number) < 0))
        issues.add(`${p}.desk`, 'index or null');
      if (a.name !== undefined && (typeof a.name !== 'string' || !NAME_PATTERN.test(a.name)))
        issues.add(`${p}.name`, 'plain name, 24 characters');
    });
  }
  if (!isRecord(input.today)) issues.add('today', 'must be an object');
  else {
    onlyKeys(input.today, ['tasksDone'], 'today', issues);
    if (!Number.isInteger(input.today.tasksDone) || (input.today.tasksDone as number) < 0)
      issues.add('today.tasksDone', 'whole number');
  }
  if (
    !Number.isInteger(input.comfort) ||
    (input.comfort as number) < 0 ||
    (input.comfort as number) > 10_000
  )
    issues.add('comfort', 'whole number');
  return issues.result(input as unknown as HomeSnapshotV1);
}

export type ReadSnapshotResult =
  | { ok: true; version: 1 | 2; snapshot: HouseSnapshotV2 }
  | { ok: false; issues: { path: string; message: string }[] };

export function readSnapshot(
  input: unknown,
  jsonBytes?: number,
  opts: SnapshotValidateOptions = {},
): ReadSnapshotResult {
  const version = isRecord(input) ? input.version : undefined;
  if (version === 1) {
    const v1 = validateSnapshotV1(input, jsonBytes);
    if (!v1.ok) return { ok: false, issues: v1.issues };
    const s = v1.value;
    return {
      ok: true,
      version: 1,
      snapshot: {
        format: HOUSE_SNAPSHOT_FORMAT,
        version: 2,
        day: s.day,
        revision: 0,
        tier: 'cottage',
        style: 'cottage',
        expansions: [],
        rooms: [],
        avatar: s.avatar,
        agents: s.agents.map((a) => ({
          slot: a.slot,
          characterId: a.characterId,
          ...(a.name !== undefined ? { name: a.name } : {}),
        })),
        today: s.today,
        comfort: s.comfort,
      },
    };
  }
  const v2 = validateHouseSnapshot(input, jsonBytes, opts);
  return v2.ok ? { ok: true, version: 2, snapshot: v2.value } : { ok: false, issues: v2.issues };
}

export function suspiciousStrings(doc: unknown): string[] {
  const out: string[] = [];
  const formats = new Set([SNAPSHOT_FORMAT, HOUSE_SNAPSHOT_FORMAT, PRESENCE_FORMAT]);
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'string') {
      const ok =
        formats.has(v) ||
        ID_PATTERN.test(v) ||
        DAY_PATTERN.test(v) ||
        ((path.endsWith('.name') || path === 'houseName') && NAME_PATTERN.test(v));
      if (!ok || /[\\/:$`|<>]/.test(v)) out.push(path);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (isRecord(v))
      for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(doc, '');
  return out;
}
