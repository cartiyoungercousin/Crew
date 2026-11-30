// The house (Crew House A9 #12)

import { randomUUID } from 'node:crypto';
import {
  STARTER_TIER,
  TIER_IDS,
  levelRooms,
  roomsOf,
  tierRank,
  type Blueprint,
  type TierId,
} from '@shared/home/blueprint';
import { canBuy, seatsOf, type CatalogItem } from '@shared/home/catalog';
import type { ComfortReport } from '@shared/home/comfort';
import { layoutComfort } from '@shared/home/layoutComfort';
import { sourceKey } from '@shared/home/economy';
import { PRANK_REPAIR_BEANS } from '@shared/home/botsDamage';
import { floorTemplateOf, templatePoint } from '@shared/home/floorTemplates';
import { isId, type Issue } from '@shared/home/geometry';
import { isPaint, ownedPaintIds } from '@shared/home/paint';
import {
  applyRoomNameEdits,
  checkRoomName,
  cleanRoomNames,
  type RoomNameEdits,
} from '@shared/home/roomNames';
import {
  DEFAULT_PRIVACY,
  parseHousePrivacy,
  type BlockedTarget,
  type BuyItemInput,
  type BuyItemResult,
  type HomeActionResult,
  type HomeView,
  type HousePrivacy,
  type InventoryItem,
  type MoveHouseResult,
  type NeighborLotInput,
  type NeighborLotPreview,
  type PayFenceRepairInput,
  type PayFenceRepairResult,
  type SaveLayoutInput,
  type SaveLayoutResult,
  type SnapshotExportInput,
  type SnapshotExportResult,
  type UpgradeResult,
} from '@shared/home/ipc';
import {
  checkPlacement,
  layoutWarnings,
  validateLayout,
  type HomeLayout,
  type PlacedItem,
  type RoomLayout,
} from '@shared/home/layout';
import { migrateLayout, placementContextFor } from '@shared/home/migrate';
import { findPlacement } from '@shared/home/placement';
import { settleItems, tidyItems } from '@shared/home/tidy';
import {
  HOUSE_SNAPSHOT_FORMAT,
  SNAPSHOT_EXTENSION,
  SNAPSHOT_MAX_BYTES,
  buildHouseSnapshot,
  buildPresenceFrame,
  suspiciousStrings,
  readSnapshot,
  validateHouseSnapshot,
  validatePresenceFrame,
  type HouseSnapshotV2,
  type PresenceFrameV1,
} from '@shared/home/snapshot';
import { NEVER_SHARED, summarizeSnapshot } from '@shared/home/sharing';
import type { VisualState } from '@shared/agent';
import { loadBlueprints } from '@shared/home/blueprints';
import { chooseSpot, planFor, type SpotType } from '@shared/house/presence';
import { spotsOf, type Spot } from '@shared/house/spots';
import { checkStackReachability, describeUnreachable } from '@shared/nav/multiFloor';
import type { Db } from '../storage';
import {
  clearPinRow,
  clearPinRowsOfItem,
  deleteRoomRow,
  getHomeState,
  getKv,
  getKvJson,
  insertHomeState,
  insertItemRow,
  ledgerHasKey,
  ledgerRowsOfReasons,
  listAgentIds,
  listItemRows,
  listPinRows,
  listRoomRows,
  setItemPlacement,
  setKv,
  setKvJson,
  setPinRow,
  updateHomeState,
  upsertRoomRow,
  type HomeStateRow,
  type ItemRow,
} from '../storage/home';
import type { CatalogStore } from './catalogStore';
import { InsufficientFundsError, type Ledger } from './ledger';
import { buildStarter, seatProblems } from './starterLayout';
import { tidyYard } from '@shared/home/yard';
import { isInterior } from '@shared/home/interiorRules';
import { refitRooms } from './refit';
import {
  arrangementKey,
  clearWays,
  composeHouse,
  makeArrangement,
  ownedSlots,
  ownedTiers,
  parseArrangement,
  wearsDesign,
  yardKept,
  type Arrangement,
  type OwnedPiece,
} from './houses';

// What the snapshot and the presence frame need to know about one agent (main fills it from the
// AgentManager).
export interface HomeAgentInfo {
  id: string;
  name: string;
  /** A bundled roster character id, or null */
  characterId: string | null;
  visual: VisualState;
  // How long the agent has been idle (ms); default 0. Only matters at night (sleeping).
  idleMs?: number;
}

export interface HomeServiceOptions {
  db: Db;
  ledger: Ledger;
  catalog: CatalogStore;
  blueprints?: Record<TierId, Blueprint>;
  starterTier?: TierId;
  getAgents?: () => HomeAgentInfo[];
  rosterIds?: ReadonlySet<string>;
  getTasksDoneToday?: () => number;
  /** Home Comfort changed (EconomyService.comfortChanged) */
  onComfort?: (comfort: number) => void;
  onChanged?: (view: HomeView) => void;
  onPrivacyChanged?: () => void;
  now?: () => number;
  newId?: () => string;
  log?: (message: string) => void;
}

export const KV_HOUSE_V2 = 'house:v2';
export const KV_YARD_TIDY = 'house:yard-tidy';
const YARD_RULES = '3';
// Set once the home was put in order by the interior rules (tidyHome)
export const KV_TIDIED = 'house:tidied';
const INTERIOR_RULES = '5';
const REDESIGNED: readonly TierId[] = ['cabin', 'cottage', 'house'];
const KV_PRIVACY = 'privacy';
const KV_HOUSE_NAME = 'house_name';
export const KV_ROOM_NAMES = 'house_room_names';
const KV_NEIGHBOR_LOT_1 = 'neighbor_lot_1';

export class HomeService {
  private readonly db: Db;
  private readonly ledger: Ledger;
  private readonly catalog: CatalogStore;
  private readonly bps: Record<TierId, Blueprint>;
  private readonly options: HomeServiceOptions;
  private readonly now: () => number;
  private readonly newId: () => string;
  private suspended = 0;
  private presenceSeq = 0;

  constructor(options: HomeServiceOptions) {
    this.options = options;
    this.db = options.db;
    this.ledger = options.ledger;
    this.catalog = options.catalog;
    this.bps = options.blueprints ?? loadBlueprints();
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => randomUUID());
  }

  start(): void {
    this.suspend(() => {
      this.ledger.transaction(() => {
        if (!getHomeState(this.db)) this.seed();
        else if (getKv(this.db, KV_HOUSE_V2) === null) this.convertFromV1();
        this.clearShafts();
        // a home furnished or moved before the interior rules is put in order once, whatever is in
        // it
        const kept = getKv(this.db, KV_TIDIED);
        const refit =
          kept !== INTERIOR_RULES && (kept !== '4' || REDESIGNED.includes(this.state().tier));
        if (kept !== INTERIOR_RULES) {
          if (refit) {
            this.refitHome();
            this.tidyHome();
          }
          setKv(this.db, KV_TIDIED, INTERIOR_RULES);
        }
        // (then the yard: every car in a parking spot at every start, everything else outside once)
        const old = getKv(this.db, KV_YARD_TIDY) !== YARD_RULES;
        this.tidyYard({ carsOnly: !old });
        if (old) setKv(this.db, KV_YARD_TIDY, YARD_RULES);
        if (refit) this.clearWays();
        this.reconcilePins();
        this.refreshComfort();
      });
    });
    this.emit();
  }

  getHome(): HomeView {
    const state = this.state();
    const bp = this.bps[state.tier];
    const layout = this.loadLayout(state);
    const wallet = this.ledger.wallet();
    const owned = new Set(state.expansions);
    const houses = this.ownedHouses(state);
    const newest = houses[houses.length - 1] ?? state.tier;
    return {
      tier: state.tier,
      blueprint: bp,
      layout,
      inventory: this.inventory(),
      pins: this.pinMap(),
      levels: levelRooms(bp, state.expansions),
      warnings: layoutWarnings(layout, this.catalog.lookup),
      wallet,
      comfort: this.comfort(layout, bp),
      // the ladder goes on from the newest house owned, whichever one the user lives in
      nextTiers: TIER_IDS.filter((t) => tierRank(t) > tierRank(newest)).map((t) => ({
        tier: t,
        name: this.bps[t].name,
        price: this.bps[t].price,
        isNext: tierRank(t) === tierRank(newest) + 1,
        canAfford: wallet.beans >= this.bps[t].price,
      })),
      houses: houses.map((t) => ({
        tier: t,
        name: this.bps[t].name,
        current: t === state.tier,
        newest: t === newest,
      })),
      expansions: bp.expansionSlots.map((s) => ({
        id: s.id,
        name: expansionName(s),
        price: s.price,
        owned: owned.has(s.id),
        canAfford: wallet.beans >= s.price,
      })),
      avatarCharacterId: state.avatarCharacterId,
      catalogVersion: this.catalog.version,
    };
  }

  saveLayout(input: SaveLayoutInput): SaveLayoutResult {
    const state = this.state();
    const bp = this.bps[state.tier];
    if (input.revision !== state.revision) {
      return {
        ok: false,
        code: 'stale',
        issues: [{ path: 'revision', message: 'the home changed in another window' }],
      };
    }
    const current = this.loadLayout(state);
    const rooms = roomsOf(bp, state.expansions);
    const sent = new Map(input.rooms.map((r) => [r.roomId, r]));
    const candidate: HomeLayout = {
      ...current,
      rooms: current.rooms.map((r) => sent.get(r.roomId) ?? r),
    };
    const issues: Issue[] = [];
    for (const r of input.rooms) {
      if (!rooms.some((b) => b.id === r.roomId))
        issues.push({ path: 'rooms', message: `unknown room "${r.roomId}"` });
    }
    if (input.roomNames !== undefined) {
      const edits: RoomNameEdits = {};
      for (const [roomId, name] of Object.entries(input.roomNames)) {
        const room = rooms.find((b) => b.id === roomId);
        if (!room) {
          issues.push({ path: `roomNames.${roomId}`, message: 'unknown room' });
          continue;
        }
        const checked = checkRoomName(name ?? '', room.name);
        if (!checked.ok) issues.push({ path: `roomNames.${roomId}`, message: checked.error });
        else edits[roomId] = checked.name;
      }
      const names = applyRoomNameEdits(current.roomNames ?? {}, edits);
      delete candidate.roomNames;
      if (Object.keys(names).length > 0) candidate.roomNames = names;
    }
    if (issues.length > 0) return { ok: false, code: 'invalid', issues };

    // Ownership: only items the user owns, as the catalog item they are, in a variant that exists
    const owned = new Map(listItemRows(this.db).map((r) => [r.uid, r]));
    // Paint is never used up
    const paints = ownedPaintIds({
      catalog: this.catalog.items,
      blueprint: bp,
      expansions: state.expansions,
      ownedItemIds: [...owned.values()].map((r) => r.itemId),
    });
    const currentRooms = new Map(current.rooms.map((r) => [r.roomId, r]));
    for (const room of candidate.rooms) {
      for (const it of room.items) {
        const row = owned.get(it.uid);
        if (!row) issues.push({ path: `items.${it.uid}`, message: 'not an item you own' });
        else if (row.itemId !== it.itemId)
          issues.push({ path: `items.${it.uid}`, message: 'is a different item' });
        else if (
          it.variant !== null &&
          !this.catalog.lookup(it.itemId)?.variants.some((v) => v.id === it.variant)
        )
          issues.push({ path: `items.${it.uid}`, message: 'unknown variant' });
      }
      for (const [key, category] of [
        ['floorMat', 'floor'],
        ['wallMat', 'wall'],
      ] as const) {
        const mat = room[key];
        if (mat !== null && !(isId(mat) && this.catalog.lookup(mat)?.category === category)) {
          issues.push({
            path: `rooms.${room.roomId}.${key}`,
            message: `not a ${category} material`,
          });
        } else if (
          mat !== null &&
          mat !== currentRooms.get(room.roomId)?.[key] &&
          !paints.has(mat)
        ) {
          issues.push({
            path: `rooms.${room.roomId}.${key}`,
            message: `${category} paint you do not own`,
          });
        }
      }
    }
    if (issues.length > 0) return { ok: false, code: 'invalid', issues };

    const ctx = placementContextFor(bp, state.expansions, this.catalog.lookup);
    const valid = validateLayout(candidate, ctx);
    if (!valid.ok) return { ok: false, code: 'invalid', issues: valid.issues };

    // Reachability across every floor: the stairs and elevator count like doors.
    const reach = checkStackReachability(bp, state.expansions, candidate, this.catalog.lookup);
    if (!reach.ok) {
      const blocked: BlockedTarget[] = reach.unreachable.map((u) => ({
        target: { kind: u.kind, ref: u.ref, level: u.level, message: describeUnreachable(u) },
        blockers: u.blockers,
      }));
      return {
        ok: false,
        code: 'unreachable',
        issues: reach.unreachable.map((u) => ({
          path: `reach.${u.ref}`,
          message: describeUnreachable(u),
        })),
        blocked,
      };
    }

    const revision = state.revision + 1;
    this.suspend(() => {
      this.ledger.transaction(() => {
        const placed = new Set<string>();
        for (const room of candidate.rooms) {
          for (const it of room.items) {
            placed.add(it.uid);
            setItemPlacement(
              this.db,
              it.uid,
              {
                roomId: room.roomId,
                x: it.x,
                z: it.z,
                rot: it.rot,
                mountY: it.mountY ?? null,
                onUid: it.on ?? null,
              },
              it.variant,
            );
          }
          upsertRoomRow(this.db, {
            roomId: room.roomId,
            floorMat: room.floorMat,
            wallMat: room.wallMat,
          });
        }
        // Items that were placed and are not any more go to the inventory (never deleted).
        for (const row of owned.values()) {
          if (row.roomId !== null && !placed.has(row.uid)) setItemPlacement(this.db, row.uid, null);
        }
        if (input.roomNames !== undefined)
          setKvJson(this.db, KV_ROOM_NAMES, candidate.roomNames ?? {});
        updateHomeState(this.db, { revision }, this.now());
        this.reconcilePins();
        this.refreshComfort();
      });
    });
    this.emit();
    return { ok: true, revision };
  }

  buyItem(input: BuyItemInput): BuyItemResult {
    const item = this.catalog.lookup(input.itemId);
    if (!item) return { ok: false, code: 'unknown' };
    const state = this.state();
    const owned = listItemRows(this.db).filter((r) => r.itemId === item.id).length;
    // the shop unlocks by the newest house the user owns, whichever one they live in
    const can = canBuy(item, this.newestTier(state), owned);
    if (!can.ok) return { ok: false, code: can.reason };
    // Paint is never used up, so one is all anybody needs: a second one is "you already have it"
    if (isPaint(item) && (owned > 0 || item.ownedByDefault)) return { ok: false, code: 'limit' };
    if (input.variant !== undefined && !item.variants.some((v) => v.id === input.variant)) {
      return { ok: false, code: 'bad_variant' };
    }
    const price = item.price as NonNullable<CatalogItem['price']>;
    const uid = this.newId();
    try {
      this.suspend(() => {
        this.ledger.transaction(() => {
          this.ledger.append({
            agentId: null,
            currency: price.currency,
            reason: 'purchase',
            sourceKey: sourceKey('purchase', { id: uid }),
            sourceIds: [item.id, uid],
            breakdown: [{ label: item.name, amount: -price.amount }],
          });
          insertItemRow(this.db, {
            uid,
            itemId: item.id,
            variant: input.variant ?? null,
            source: 'purchase',
            acquiredAt: this.now(),
            roomId: null,
            x: null,
            z: null,
            rot: null,
            mountY: null,
            onUid: null,
          });
        });
      });
    } catch (error) {
      if (error instanceof InsufficientFundsError) return { ok: false, code: 'funds' };
      throw error;
    }
    this.emit();
    return { ok: true, uid, wallet: this.ledger.wallet() };
  }

  payFenceRepair(input: PayFenceRepairInput): PayFenceRepairResult {
    try {
      const entry = this.ledger.append({
        agentId: null,
        currency: 'beans',
        reason: 'purchase',
        sourceKey: sourceKey('purchase', { id: `fence-repair-${input.prankId}` }),
        sourceIds: ['fence-repair', input.prankId],
        breakdown: [{ label: 'Fence repair', amount: -PRANK_REPAIR_BEANS }],
      });
      return { ok: true, wallet: this.ledger.wallet(), alreadyPaid: entry === null };
    } catch (error) {
      if (error instanceof InsufficientFundsError) return { ok: false, code: 'funds' };
      throw error;
    }
  }

  upgradeTier(tier: unknown): UpgradeResult {
    if (typeof tier !== 'string' || !TIER_IDS.includes(tier as TierId))
      return { ok: false, code: 'unknown' };
    const target = tier as TierId;
    const before = this.state();
    if (this.ownedHouses(before).includes(target)) return { ok: false, code: 'owned' };
    const newest = this.newestTier(before);
    if (tierRank(target) !== tierRank(newest) + 1) return { ok: false, code: 'not_next' };
    const bp = this.bps[target];
    if (this.ledger.wallet().beans < bp.price) return { ok: false, code: 'funds' };
    let toInventory = 0;
    let gifts = 0;
    try {
      this.suspend(() => {
        this.ledger.transaction(() => {
          // (one transaction with the spend: if it fails, the user is still where they were)
          if (before.tier !== newest) this.moveInto(newest);
          const state = this.state();
          const from = this.loadLayout(state);
          // the house left behind remembers how it was dressed, for when the user moves back
          this.saveArrangement(state.tier, from);
          const moved = migrateLayout(from, this.bps[state.tier], bp, this.catalog.lookup);
          this.spend({
            agentId: null,
            reason: 'tier_upgrade',
            sourceKey: this.spendKey('tier_upgrade', target),
            sourceIds: [target],
            breakdown: [{ label: `Upgrade to ${bp.name}`, amount: -bp.price }],
          });
          for (const room of moved.layout.rooms) {
            for (const it of room.items) {
              setItemPlacement(this.db, it.uid, {
                roomId: it.roomId,
                x: it.x,
                z: it.z,
                rot: it.rot,
                mountY: it.mountY ?? null,
                onUid: it.on ?? null,
              });
            }
          }
          for (const uid of moved.inventory) setItemPlacement(this.db, uid, null);
          toInventory = moved.inventory.length;
          const keepRooms = new Set(roomsOf(bp, moved.layout.expansions).map((r) => r.id));
          for (const r of listRoomRows(this.db))
            if (!keepRooms.has(r.roomId)) deleteRoomRow(this.db, r.roomId);
          // the user's room names: kept for the rooms the new tier still has, dropped for the
          // others
          setKvJson(this.db, KV_ROOM_NAMES, moved.layout.roomNames ?? {});
          updateHomeState(
            this.db,
            { tier: target, expansions: moved.layout.expansions, revision: state.revision + 1 },
            this.now(),
          );
          // the lawn is another house's now: its front path, its drive, its places for the mailbox
          // and the bench
          const tidied = this.tidyYard({ arriving: true });
          toInventory += tidied.stored;
          // the rooms wear the new house's design; the yard keeps what is there and gets what it
          // lacks
          const refit = this.refitHome();
          toInventory += refit.stored;
          gifts =
            refit.created +
            this.giveGifts(
              target,
              this.loadLayout(this.state()),
              new Set(from.rooms.map((r) => r.roomId)),
            );
          toInventory += this.tidyHome();
          toInventory += this.clearWays();
          this.reconcilePins();
          this.refreshComfort();
        });
      });
    } catch (error) {
      if (error instanceof InsufficientFundsError) return { ok: false, code: 'funds' };
      throw error;
    }
    this.emit();
    return { ok: true, view: this.getHome(), toInventory, gifts };
  }

  moveHouse(tier: unknown): MoveHouseResult {
    if (typeof tier !== 'string' || !TIER_IDS.includes(tier as TierId))
      return { ok: false, code: 'unknown' };
    const target = tier as TierId;
    const state = this.state();
    if (!this.ownedHouses(state).includes(target)) return { ok: false, code: 'not_owned' };
    if (target === state.tier) return { ok: false, code: 'here' };
    let moved = { leftBehind: 0, carried: 0, stored: 0 };
    this.suspend(() => {
      this.ledger.transaction(() => {
        moved = this.moveInto(target);
        this.reconcilePins();
        this.refreshComfort();
      });
    });
    this.emit();
    this.options.log?.(`moved house: ${state.tier} -> ${target}`);
    return { ok: true, view: this.getHome(), ...moved };
  }

  private ownedHouses(state: HomeStateRow): TierId[] {
    return ownedTiers(state.tier, ledgerRowsOfReasons(this.db, ['tier_upgrade', 'refund']));
  }

  private newestTier(state: HomeStateRow): TierId {
    const houses = this.ownedHouses(state);
    return houses[houses.length - 1] ?? state.tier;
  }

  private spendKey(reason: 'tier_upgrade' | 'room_expansion', id: string): string {
    const base = sourceKey(reason, { id });
    if (!ledgerHasKey(this.db, base)) return base;
    for (let n = 2; ; n++) {
      const key = `${base}#${n}`;
      if (!ledgerHasKey(this.db, key)) return key;
    }
  }

  private spend(draft: Parameters<Ledger['append']>[0]): void {
    if (this.ledger.append(draft) === null)
      throw new Error(`the ledger already has ${draft.sourceKey}: nothing was bought`);
  }

  private paidSlots(): Set<string> {
    return ownedSlots(ledgerRowsOfReasons(this.db, ['room_expansion', 'refund']));
  }

  private readArrangement(tier: TierId): Arrangement | null {
    return parseArrangement(getKvJson<unknown>(this.db, arrangementKey(tier), null));
  }

  private saveArrangement(tier: TierId, layout: HomeLayout): void {
    setKvJson(this.db, arrangementKey(tier), makeArrangement(layout, this.pinMap(), this.now()));
  }

  private moveInto(target: TierId): { leftBehind: number; carried: number; stored: number } {
    const state = this.state();
    const from = this.loadLayout(state);
    const fromBp = this.bps[state.tier];
    const toBp = this.bps[target];
    const pinsBefore = this.pinMap();
    this.saveArrangement(state.tier, from);
    const saved = this.readArrangement(target);
    // the new house's rooms: the slots it had, and every slot it has that the user paid for in any
    // house
    const paid = this.paidSlots();
    for (const e of state.expansions) paid.add(e);
    const expansions = toBp.expansionSlots
      .map((s) => s.id)
      .filter((id) => paid.has(id) || saved?.expansions.includes(id));
    const rows = listItemRows(this.db);
    const owned = new Map<string, OwnedPiece>(
      rows.map((r) => [
        r.uid,
        { itemId: r.itemId, variant: r.variant, source: r.source, acquiredAt: r.acquiredAt },
      ]),
    );
    const next = composeHouse({
      from,
      fromBp,
      toBp,
      saved,
      expansions,
      owned,
      catalog: this.catalog.lookup,
    });

    // placements: everything placed in the new house where it stands, everything else in the
    // inventory
    const placed = new Set<string>();
    for (const room of next.layout.rooms) {
      for (const it of room.items) {
        placed.add(it.uid);
        setItemPlacement(this.db, it.uid, {
          roomId: room.roomId,
          x: it.x,
          z: it.z,
          rot: it.rot,
          mountY: it.mountY ?? null,
          onUid: it.on ?? null,
        });
      }
    }
    for (const r of rows)
      if (r.roomId !== null && !placed.has(r.uid)) setItemPlacement(this.db, r.uid, null);
    // paint: the new house's own rooms (the old house keeps its paint in its arrangement)
    const keepRooms = new Set(next.layout.rooms.map((r) => r.roomId));
    for (const r of listRoomRows(this.db))
      if (!keepRooms.has(r.roomId)) deleteRoomRow(this.db, r.roomId);
    for (const r of next.layout.rooms)
      upsertRoomRow(this.db, { roomId: r.roomId, floorMat: r.floorMat, wallMat: r.wallMat });
    setKvJson(this.db, KV_ROOM_NAMES, next.layout.roomNames ?? {});
    // the agents' work spots
    const pins: Record<string, string> = saved ? { ...saved.pins } : {};
    for (const [agentId, uid] of Object.entries(pinsBefore)) pins[agentId] ??= uid;
    for (const p of listPinRows(this.db)) clearPinRow(this.db, p.agentId);
    const agents = new Set(listAgentIds(this.db));
    for (const [agentId, uid] of Object.entries(pins))
      if (agents.has(agentId) && placed.has(uid)) setPinRow(this.db, agentId, uid);
    updateHomeState(
      this.db,
      { tier: target, expansions, revision: state.revision + 1 },
      this.now(),
    );
    // (a house kept by today's yard rules comes back as it was
    const keep = yardKept(saved, expansions) ? new Set(saved?.items.map((i) => i.uid)) : null;
    const { stored } = this.tidyYard({
      arriving: saved === null,
      ...(keep ? { keep: (uid: string) => keep.has(uid) } : {}),
    });
    // a house left by an older version comes back in its own design, once
    if (!wearsDesign(saved, target)) {
      this.refitHome();
      this.clearWays();
    }
    return {
      leftBehind: next.toInventory.length + stored,
      carried: next.carried.length,
      stored: next.stored.length + stored,
    };
  }

  private tidyYard(opts: {
    arriving?: boolean;
    carsOnly?: boolean;
    keep?: (uid: string) => boolean;
  }): {
    layout: HomeLayout;
    stored: number;
  } {
    const state = this.state();
    const bp = this.bps[state.tier];
    const layout = this.loadLayout(state);
    const source = new Map(listItemRows(this.db).map((r) => [r.uid, r.source]));
    const ctx = placementContextFor(bp, state.expansions, this.catalog.lookup);
    const tidy = tidyYard(layout, bp, ctx, {
      ...opts,
      fromHouse: (uid) => source.get(uid) !== 'purchase',
    });
    if (tidy.stored.length === 0 && tidy.moved.length === 0) return { layout, stored: 0 };
    const placed = new Map(tidy.layout.rooms.flatMap((r) => r.items).map((it) => [it.uid, it]));
    for (const uid of tidy.stored) setItemPlacement(this.db, uid, null);
    for (const uid of tidy.moved) {
      const it = placed.get(uid);
      if (it)
        setItemPlacement(this.db, uid, {
          roomId: it.roomId,
          x: it.x,
          z: it.z,
          rot: it.rot,
          mountY: it.mountY ?? null,
          onUid: it.on ?? null,
        });
    }
    updateHomeState(this.db, { revision: state.revision + 1 }, this.now());
    return { layout: tidy.layout, stored: tidy.stored.length };
  }

  buyExpansion(slotId: unknown): UpgradeResult {
    const state = this.state();
    const bp = this.bps[state.tier];
    const slot =
      typeof slotId === 'string' ? bp.expansionSlots.find((s) => s.id === slotId) : undefined;
    if (!slot) return { ok: false, code: 'unknown' };
    // (a slot bought in another house the user owns is theirs here too: never charged twice)
    if (state.expansions.includes(slot.id) || this.paidSlots().has(slot.id))
      return { ok: false, code: 'owned' };
    if (this.ledger.wallet().beans < slot.price) return { ok: false, code: 'funds' };
    let gifts = 0;
    try {
      this.suspend(() => {
        this.ledger.transaction(() => {
          this.spend({
            agentId: null,
            reason: 'room_expansion',
            sourceKey: this.spendKey('room_expansion', slot.id),
            sourceIds: [slot.id],
            breakdown: [
              {
                label: slot.room ? `Add the ${slot.room.name}` : `Fit out ${expansionName(slot)}`,
                amount: -slot.price,
              },
            ],
          });
          const expansions = [...state.expansions, slot.id];
          updateHomeState(this.db, { expansions, revision: state.revision + 1 }, this.now());
          // A Skyscraper fit-out turns the bare floor into the template: paint and furnishing
          // (never an unreachable seat)
          gifts = this.furnishFloor(slot, expansions, bp);
          this.reconcilePins();
          this.refreshComfort();
        });
      });
    } catch (error) {
      if (error instanceof InsufficientFundsError) return { ok: false, code: 'funds' };
      throw error;
    }
    this.emit();
    return { ok: true, view: this.getHome(), toInventory: 0, gifts };
  }

  private furnishFloor(
    slot: Blueprint['expansionSlots'][number],
    expansions: readonly string[],
    bp: Blueprint,
  ): number {
    const template = slot.floorTemplate ? floorTemplateOf(slot.floorTemplate) : null;
    if (!template) return 0;
    const hall = roomsOf(bp, expansions, slot.level).find((r) => r.kind === 'hall');
    if (!hall) return 0;
    const ctx = placementContextFor(bp, expansions, this.catalog.lookup);
    const existing = this.placedItems();
    let placed: PlacedItem[] = [];
    for (const entry of template.items) {
      const cat = this.catalog.lookup(entry.itemId);
      if (!cat) continue;
      const at = templatePoint(entry, hall.rect);
      const base: PlacedItem = {
        uid: this.newId(),
        itemId: cat.id,
        roomId: hall.id,
        x: at.x,
        z: at.z,
        rot: entry.rot,
        variant: entry.variant ?? null,
      };
      const spot = findPlacement(base, [...existing, ...placed], ctx, { maxRadius: 3 });
      if (spot) placed.push(spot);
    }
    const mine = new Set(placed.map((p) => p.uid));
    placed = tidyItems([...existing, ...placed], ctx, (uid) => mine.has(uid)).items.filter((i) =>
      mine.has(i.uid),
    );
    const layoutWith = (extra: readonly PlacedItem[]): HomeLayout => {
      const base = this.loadLayout({ ...this.state(), expansions: [...expansions] });
      return {
        ...base,
        rooms: base.rooms.map((r) =>
          r.roomId === hall.id ? { ...r, items: [...r.items, ...extra] } : r,
        ),
      };
    };
    for (let guard = 0; guard < 8 && placed.length > 0; guard++) {
      const reach = checkStackReachability(bp, expansions, layoutWith(placed), this.catalog.lookup);
      if (reach.ok) break;
      const blame = reach.unreachable.flatMap((u) => u.blockers).find((uid) => mine.has(uid));
      // Nothing of ours is to blame by name: drop the last piece and look again
      const drop = blame ?? (placed[placed.length - 1] as PlacedItem).uid;
      placed = placed.filter((p) => p.uid !== drop);
    }
    for (const it of placed) this.insertPlaced(it, 'tier', this.now());
    const floorOk = this.catalog.lookup(template.floorMat)?.category === 'floor';
    const wallOk = this.catalog.lookup(template.wallMat)?.category === 'wall';
    upsertRoomRow(this.db, {
      roomId: hall.id,
      floorMat: floorOk ? template.floorMat : null,
      wallMat: wallOk ? template.wallMat : null,
    });
    return placed.length;
  }

  pinWorkSpot(agentId: string, uid: string | null): HomeActionResult {
    if (!listAgentIds(this.db).includes(agentId))
      return { ok: false, error: 'That agent is gone.' };
    if (uid === null) {
      clearPinRow(this.db, agentId);
      this.emit();
      return { ok: true };
    }
    const row = listItemRows(this.db).find((r) => r.uid === uid);
    const cat = row ? this.catalog.lookup(row.itemId) : undefined;
    if (!row || row.roomId === null || seatsOf(cat) === 0) {
      return { ok: false, error: 'That is not a work spot in your house.' };
    }
    const others = listPinRows(this.db).filter((p) => p.itemUid === uid && p.agentId !== agentId);
    if (others.length >= seatsOf(cat)) return { ok: false, error: 'That work spot is full.' };
    setPinRow(this.db, agentId, uid);
    this.emit();
    return { ok: true };
  }

  setAvatar(characterId: string | null): HomeActionResult {
    if (characterId !== null && !isId(characterId))
      return { ok: false, error: 'Bad character id.' };
    updateHomeState(this.db, { avatarCharacterId: characterId }, this.now());
    this.emit();
    return { ok: true };
  }

  resetRoom(roomId: string): HomeActionResult {
    const state = this.state();
    const bp = this.bps[state.tier];
    const rooms = roomsOf(bp, state.expansions);
    if (!rooms.some((r) => r.id === roomId)) return { ok: false, error: 'No such room.' };
    this.suspend(() => {
      this.ledger.transaction(() => {
        for (const r of listItemRows(this.db))
          if (r.roomId === roomId) setItemPlacement(this.db, r.uid, null);
        const plan = buildStarter({
          catalog: this.catalog,
          blueprint: bp,
          newId: this.newId,
          expansions: state.expansions,
          onlyRooms: new Set([roomId]),
          existing: this.placedItems(),
        });
        const unplaced = (): ItemRow[] => listItemRows(this.db).filter((r) => r.roomId === null);
        for (const spec of plan.items) {
          const pick =
            unplaced().find((r) => r.itemId === spec.itemId && r.source === spec.source) ??
            unplaced().find((r) => r.itemId === spec.itemId);
          if (!pick) continue;
          setItemPlacement(this.db, pick.uid, {
            roomId,
            x: spec.x,
            z: spec.z,
            rot: spec.rot,
            mountY: null,
            onUid: null,
          });
        }
        upsertRoomRow(this.db, { roomId, floorMat: null, wallMat: null });
        updateHomeState(this.db, { revision: state.revision + 1 }, this.now());
        this.reconcilePins();
        this.refreshComfort();
      });
    });
    this.emit();
    return { ok: true };
  }

  agentsChanged(): void {
    this.suspend(() => {
      this.ledger.transaction(() => {
        this.reconcilePins();
      });
    });
    this.emit();
  }

  getPrivacy(): HousePrivacy {
    const raw = getKvJson<unknown>(this.db, KV_PRIVACY, null);
    const checked = parseHousePrivacy(raw);
    return checked ?? { ...DEFAULT_PRIVACY, whitelist: [] };
  }

  setPrivacy(input: unknown): { ok: true; privacy: HousePrivacy } | { ok: false; error: string } {
    const parsed = parseHousePrivacy(input);
    if (!parsed) return { ok: false, error: 'Bad privacy settings.' };
    setKvJson(this.db, KV_PRIVACY, parsed);
    this.options.onPrivacyChanged?.();
    return { ok: true, privacy: parsed };
  }

  /** Is this an item of the bundled catalog? (An incoming snapshot may only name items we ship.) */
  isKnownItem(itemId: string): boolean {
    return this.catalog.lookup(itemId) !== undefined;
  }

  isKnownRoom(tier: TierId, roomId: string): boolean {
    const bp = this.bps[tier];
    return roomsOf(
      bp,
      bp.expansionSlots.map((s) => s.id),
    ).some((r) => r.id === roomId);
  }

  // the display name of a tier ("Cottage").
  tierName(tier: TierId): string {
    return this.bps[tier].name;
  }

  getNeighborLot(): NeighborLotPreview | null {
    const raw = getKvJson<unknown>(this.db, KV_NEIGHBOR_LOT_1, null);
    if (raw === null) return null;
    const checked = this.checkLot(raw);
    return checked.ok ? checked.lot : null;
  }

  setNeighborLot(
    input: NeighborLotInput | null,
  ): { ok: true; lot: NeighborLotPreview | null } | { ok: false; error: string } {
    if (input === null) {
      setKvJson(this.db, KV_NEIGHBOR_LOT_1, null);
      return { ok: true, lot: null };
    }
    const checked = this.checkLot(input);
    if (!checked.ok) return checked;
    setKvJson(this.db, KV_NEIGHBOR_LOT_1, {
      fileName: checked.lot.fileName,
      snapshot: checked.lot.snapshot,
    });
    return { ok: true, lot: checked.lot };
  }

  private checkLot(
    raw: unknown,
  ): { ok: true; lot: NeighborLotPreview } | { ok: false; error: string } {
    const bad = { ok: false, error: 'That is not a valid house snapshot.' } as const;
    if (typeof raw !== 'object' || raw === null) return bad;
    const r = raw as Record<string, unknown>;
    if (Object.keys(r).some((k) => k !== 'fileName' && k !== 'snapshot')) return bad;
    const bytes = Buffer.byteLength(JSON.stringify(r.snapshot ?? null), 'utf8');
    const read = readSnapshot(r.snapshot, bytes, {
      knownItem: (id) => this.isKnownItem(id),
      knownRoom: (tier, id) => this.isKnownRoom(tier, id),
    });
    if (!read.ok || read.version !== 2 || suspiciousStrings(read.snapshot).length > 0) return bad;
    return {
      ok: true,
      lot: {
        lot: 'lot-1',
        fileName: safeFileName(r.fileName),
        snapshot: read.snapshot,
        summary: summarizeSnapshot(read.snapshot, this.tierName(read.snapshot.tier), null),
      },
    };
  }

  /** The spots of the current layout (work seats, stations, beds, sofa seats) */
  spots(): Spot[] {
    const state = this.state();
    return spotsOf({
      layout: this.loadLayout(state),
      blueprint: this.bps[state.tier],
      catalog: this.catalog.lookup,
    });
  }

  presenceFrame(): PresenceFrameV1 {
    const state = this.state();
    const spots = this.spots();
    const pins = this.pinMap();
    const ts = this.now();
    const hour = ((((ts / 60000 + this.ledger.offsetAt(ts)) / 60) % 24) + 24) % 24;
    const taken = new Set<number>();
    const agents = (this.options.getAgents?.() ?? []).map((a) => {
      const plan = planFor({ visual: a.visual, hour, idleMs: a.idleMs ?? 0 });
      let spot: number | null = null;
      if (plan.spotType !== null) {
        const type: SpotType = plan.spotType;
        const s = chooseSpot(spots, { type, pinUid: pins[a.id] ?? null, taken });
        if (s) {
          taken.add(s.index);
          spot = s.index;
        }
      }
      return { presence: plan.presence, spot };
    });
    return buildPresenceFrame({ revision: state.revision, seq: ++this.presenceSeq, agents });
  }

  exportSnapshot(input: SnapshotExportInput): SnapshotExportResult {
    const state = this.state();
    const layout = this.loadLayout(state);
    const bp = this.bps[state.tier];
    const agents = this.options.getAgents?.() ?? [];
    const shell = new Set(
      levelRooms(bp, state.expansions)
        .filter((l) => l.kind === 'shell')
        .flatMap((l) => l.rooms),
    );
    const houseName = this.getPrivacy().houseName ?? getKv(this.db, KV_HOUSE_NAME) ?? undefined;
    const snapshot = buildHouseSnapshot(
      {
        day: this.ledger.today(),
        revision: state.revision,
        layout,
        omitRoomIds: shell,
        avatarCharacterId: state.avatarCharacterId,
        agents: agents.map((a) => ({ id: a.id, name: a.name, characterId: a.characterId })),
        ...(houseName !== undefined ? { houseName } : {}),
        tasksDoneToday: this.options.getTasksDoneToday?.() ?? 0,
        comfort: this.comfort(layout, bp).home,
      },
      {
        includeNames: input.includeNames === true,
        includeHouseName: input.includeHouseName === true,
        rosterIds: this.options.rosterIds ?? new Set<string>(),
      },
    );
    const presence = this.presenceFrame();
    const json = JSON.stringify(snapshot, null, 2);
    const bytes = Buffer.byteLength(json, 'utf8');
    const valid = validateHouseSnapshot(snapshot, bytes, {
      knownItem: (id) => this.catalog.lookup(id) !== undefined,
    });
    const frameValid = validatePresenceFrame(presence, Buffer.byteLength(JSON.stringify(presence)));
    const suspicious = [...suspiciousStrings(snapshot), ...suspiciousStrings(presence)];
    if (!valid.ok || !frameValid.ok || suspicious.length > 0) {
      // Defence in depth: the builders copy a whitelist, so this should be unreachable.
      return {
        ok: false,
        error: 'The snapshot could not be made safely, so nothing was exported.',
      };
    }
    if (bytes > SNAPSHOT_MAX_BYTES) return { ok: false, error: 'The snapshot is too large.' };
    return {
      ok: true,
      snapshot,
      presence,
      json,
      bytes,
      suggestedFileName: `crew-house-${snapshot.day}${SNAPSHOT_EXTENSION}`,
      preview: describeSnapshot(snapshot, bp.name),
      excluded: [...NEVER_SHARED],
    };
  }

  private state(): HomeStateRow {
    const s = getHomeState(this.db);
    if (!s) throw new Error('The home has not been started.');
    return s;
  }

  private seed(): void {
    const now = this.now();
    const tier = this.options.starterTier ?? STARTER_TIER;
    insertHomeState(this.db, tier, now);
    this.furnish(tier, now);
    setKv(this.db, KV_HOUSE_V2, '1');
  }

  private clearShafts(): void {
    const state = this.state();
    const bp = this.bps[state.tier];
    const ctx = placementContextFor(bp, state.expansions, this.catalog.lookup);
    let items = this.placedItems();
    for (const it of this.placedItems()) {
      const inTheWay = (i: PlacedItem, others: readonly PlacedItem[]): boolean =>
        checkPlacement(i, others, ctx).problems.some((p) => p.code === 'blocks_connector');
      if (!inTheWay(it, items)) continue;
      const others = items.filter((o) => o.uid !== it.uid && o.on !== it.uid);
      const to = findPlacement(it, others, ctx, { rotations: [it.rot] });
      const riders = items.filter((o) => o.on === it.uid);
      for (const piece of [it, ...riders]) {
        const next = to ? { ...piece, x: piece.x + to.x - it.x, z: piece.z + to.z - it.z } : null;
        setItemPlacement(
          this.db,
          piece.uid,
          next && {
            roomId: next.roomId,
            x: next.x,
            z: next.z,
            rot: next.rot,
            mountY: next.mountY ?? null,
            onUid: next.on ?? null,
          },
        );
        items = items.flatMap((o) => (o.uid !== piece.uid ? [o] : next ? [next] : []));
      }
    }
  }

  private furnish(tier: TierId, now: number): void {
    const bp = this.bps[tier];
    const starter = buildStarter({ catalog: this.catalog, blueprint: bp, newId: this.newId });
    const problems = [...starter.problems, ...seatProblems(starter.items, this.catalog)];
    if (problems.length > 0) {
      throw new Error(`The starter home cannot be built: ${problems.join('; ')}`);
    }
    for (const it of starter.items) this.insertPlaced(it, it.source, now);
  }

  private convertFromV1(): void {
    const now = this.now();
    for (const row of ledgerRowsOfReasons(this.db, ['tier_upgrade', 'room_expansion'])) {
      if (row.amount >= 0) continue;
      this.ledger.append({
        agentId: null,
        currency: row.currency,
        reason: 'refund',
        sourceKey: sourceKey('refund', { id: `house-v2:${row.id}` }),
        sourceIds: [row.id],
        breakdown: [
          {
            label: `Refund: ${row.breakdown[0]?.label ?? 'the old house upgrade'}`,
            amount: -row.amount,
          },
        ],
      });
    }
    // migration 14 set these homes to the Cottage (the tier they were given back then), so they
    // keep it
    this.furnish('cottage', now);
    updateHomeState(this.db, { revision: this.state().revision + 1 }, now);
    setKv(this.db, KV_HOUSE_V2, '1');
    this.options.log?.('home converted to Crew House: old upgrades refunded, Cottage furnished');
  }

  private insertPlaced(it: PlacedItem, source: 'starter' | 'tier', acquiredAt: number): void {
    insertItemRow(this.db, {
      uid: it.uid,
      itemId: it.itemId,
      variant: it.variant,
      source,
      acquiredAt,
      roomId: it.roomId,
      x: it.x,
      z: it.z,
      rot: it.rot,
      mountY: it.mountY ?? null,
      onUid: it.on ?? null,
    });
  }

  private giveGifts(tier: TierId, layout: HomeLayout, oldRooms: ReadonlySet<string>): number {
    const bp = this.bps[tier];
    const newRooms = new Set(
      roomsOf(bp, layout.expansions)
        .filter((r) => !isInterior(r))
        .map((r) => r.id)
        .filter((id) => !oldRooms.has(id) || bp.refurnish?.includes(id)),
    );
    if (newRooms.size === 0) return 0;
    const skipKeys = new Set<string>();
    for (const roomId of bp.refurnish ?? []) {
      if (!oldRooms.has(roomId)) continue;
      const have = new Map<string, number>();
      for (const it of layout.rooms.find((r) => r.roomId === roomId)?.items ?? [])
        have.set(it.itemId, (have.get(it.itemId) ?? 0) + 1);
      for (const e of bp.starter) {
        if (e.roomId !== roomId) continue;
        const n = have.get(e.itemId) ?? 0;
        if (n > 0) {
          have.set(e.itemId, n - 1);
          skipKeys.add(e.key);
        }
      }
    }
    const gifts = buildStarter({
      catalog: this.catalog,
      blueprint: bp,
      newId: this.newId,
      expansions: layout.expansions,
      onlyRooms: newRooms,
      skipKeys,
      existing: layout.rooms.flatMap((r) => r.items),
      source: 'tier',
    });
    for (const it of gifts.items) this.insertPlaced(it, 'tier', this.now());
    return gifts.items.length;
  }

  private tidyHome(): number {
    const state = this.state();
    const ctx = placementContextFor(this.bps[state.tier], state.expansions, this.catalog.lookup);
    const rows = new Map(listItemRows(this.db).map((r) => [r.uid, r]));
    const before = this.placedItems();
    const old = new Map(before.map((i) => [i.uid, i]));
    const tidy = settleItems(before, ctx, (uid) => rows.get(uid)?.source === 'purchase');
    for (const it of tidy.items) {
      const was = old.get(it.uid);
      if (was && was.x === it.x && was.z === it.z && was.rot === it.rot && was.roomId === it.roomId)
        continue;
      setItemPlacement(this.db, it.uid, {
        roomId: it.roomId,
        x: it.x,
        z: it.z,
        rot: it.rot,
        mountY: it.mountY ?? null,
        onUid: it.on ?? null,
      });
    }
    for (const uid of tidy.removed) setItemPlacement(this.db, uid, null);
    return tidy.removed.length;
  }

  private refitHome(): { created: number; stored: number } {
    const state = this.state();
    const rows = listItemRows(this.db);
    const source = new Map(rows.map((r) => [r.uid, r.source]));
    const before = new Map(this.placedItems().map((i) => [i.uid, i]));
    const next = refitRooms({
      catalog: this.catalog,
      blueprint: this.bps[state.tier],
      expansions: state.expansions,
      newId: this.newId,
      placed: [...before.values()],
      spare: rows.filter((r) => r.roomId === null && r.source !== 'purchase'),
      bought: (uid) => source.get(uid) === 'purchase',
      pins: this.pinMap(),
    });
    const created = new Set(next.created.map((i) => i.uid));
    for (const it of next.created) this.insertPlaced(it, 'tier', this.now());
    for (const it of next.items) {
      if (created.has(it.uid) || before.get(it.uid) === it) continue;
      // (a free piece the user never recoloured takes the colour the design has it in)
      setItemPlacement(
        this.db,
        it.uid,
        {
          roomId: it.roomId,
          x: it.x,
          z: it.z,
          rot: it.rot,
          mountY: it.mountY ?? null,
          onUid: it.on ?? null,
        },
        it.variant,
      );
    }
    for (const uid of next.stored) setItemPlacement(this.db, uid, null);
    for (const p of listPinRows(this.db)) clearPinRow(this.db, p.agentId);
    for (const [agentId, uid] of Object.entries(next.pins)) setPinRow(this.db, agentId, uid);
    return { created: created.size, stored: next.stored.length };
  }

  private clearWays(): number {
    const state = this.state();
    const layout = this.loadLayout(state);
    const free = new Set(
      listItemRows(this.db)
        .filter((r) => r.source !== 'purchase' && seatsOf(this.catalog.lookup(r.itemId)) === 0)
        .map((r) => r.uid),
    );
    const { removed } = clearWays(
      layout.rooms.flatMap((r) => r.items),
      (items) => ({
        ...layout,
        rooms: layout.rooms.map((r) => ({
          ...r,
          items: items.filter((i) => i.roomId === r.roomId),
        })),
      }),
      this.bps[state.tier],
      state.expansions,
      free,
      this.catalog.lookup,
    );
    for (const uid of removed) setItemPlacement(this.db, uid, null);
    return removed.length;
  }

  private placedItems(): PlacedItem[] {
    return listItemRows(this.db)
      .filter((r) => r.roomId !== null)
      .map(toPlaced);
  }

  private loadLayout(state: HomeStateRow): HomeLayout {
    const bp = this.bps[state.tier];
    const rooms = roomsOf(bp, state.expansions);
    const mats = new Map(listRoomRows(this.db).map((r) => [r.roomId, r]));
    const items = listItemRows(this.db).filter((r) => r.roomId !== null);
    // (cleaned on every read
    const roomNames = cleanRoomNames(getKvJson<unknown>(this.db, KV_ROOM_NAMES, null), rooms);
    return {
      schema: 2,
      tier: state.tier,
      expansions: state.expansions,
      revision: state.revision,
      rooms: rooms.map<RoomLayout>((room) => ({
        roomId: room.id,
        floorMat: mats.get(room.id)?.floorMat ?? null,
        wallMat: mats.get(room.id)?.wallMat ?? null,
        items: items.filter((r) => r.roomId === room.id).map(toPlaced),
      })),
      ...(Object.keys(roomNames).length > 0 ? { roomNames } : {}),
    };
  }

  private inventory(): InventoryItem[] {
    return listItemRows(this.db)
      .filter((r) => r.roomId === null)
      .map((r) => ({
        uid: r.uid,
        itemId: r.itemId,
        variant: r.variant,
        ...(r.source === 'purchase' ? {} : { free: true }),
      }));
  }

  private pinMap(): Record<string, string> {
    return Object.fromEntries(listPinRows(this.db).map((d) => [d.agentId, d.itemUid]));
  }

  private comfort(layout: HomeLayout, bp: Blueprint): ComfortReport {
    return layoutComfort(layout, bp, this.catalog.lookup);
  }

  // Recompute Home Comfort after any change that can move it, and tell the economy (Comfort bonus,
  // Cozy home).
  private refreshComfort(): void {
    const state = this.state();
    const home = this.comfort(this.loadLayout(state), this.bps[state.tier]).home;
    if (home !== state.comfort) updateHomeState(this.db, { comfort: home }, this.now());
    this.options.onComfort?.(home);
  }

  private reconcilePins(): void {
    const agents = new Set(listAgentIds(this.db));
    const rows = new Map(listItemRows(this.db).map((r) => [r.uid, r]));
    const used = new Map<string, number>();
    for (const p of listPinRows(this.db)) {
      const row = rows.get(p.itemUid);
      const seats = row && row.roomId !== null ? seatsOf(this.catalog.lookup(row.itemId)) : 0;
      const count = used.get(p.itemUid) ?? 0;
      if (!agents.has(p.agentId) || seats === 0 || count >= seats) {
        clearPinRow(this.db, p.agentId);
        if (seats === 0) clearPinRowsOfItem(this.db, p.itemUid);
        continue;
      }
      used.set(p.itemUid, count + 1);
    }
  }

  private suspend(fn: () => void): void {
    this.suspended++;
    try {
      fn();
    } finally {
      this.suspended--;
    }
  }

  private emit(): void {
    if (this.suspended > 0 || !this.options.onChanged) return;
    this.options.onChanged(this.getHome());
  }
}

function expansionName(s: Blueprint['expansionSlots'][number]): string {
  if (s.room) return s.room.name;
  return `Floor ${s.level}${s.floorTemplate ? ` (${s.floorTemplate})` : ''}`;
}

function toPlaced(r: ItemRow): PlacedItem {
  const it: PlacedItem = {
    uid: r.uid,
    itemId: r.itemId,
    roomId: r.roomId as string,
    x: r.x as number,
    z: r.z as number,
    rot: r.rot as number,
    variant: r.variant,
  };
  if (r.mountY !== null) it.mountY = r.mountY;
  if (r.onUid !== null) it.on = r.onUid;
  return it;
}

export function safeFileName(v: unknown): string {
  const cleaned =
    typeof v === 'string'
      ? v
          .replace(/[^\p{L}\p{N} ._-]/gu, '_')
          .slice(0, 80)
          .trim()
      : '';
  return cleaned === '' ? 'neighbor.crewhome' : cleaned;
}

function describeSnapshot(s: HouseSnapshotV2, tierName: string): string[] {
  const items = s.rooms.reduce((n, r) => n + r.items.length, 0);
  const named = s.agents.some((a) => a.name !== undefined);
  return [
    `House: ${tierName}, ${s.rooms.length} room${s.rooms.length === 1 ? '' : 's'}, ${items} placed item${items === 1 ? '' : 's'}`,
    `Day: ${s.day}. Comfort: ${s.comfort}. Tasks finished today: ${s.today.tasksDone}`,
    `Agents: ${s.agents.length}, each with a character look and, in the separate presence frame, only a coarse state (working, waiting, idle, sleeping or offline) and a spot number`,
    named ? 'Agent names: included ("Share agent names" is on)' : 'Agent names: not included',
    s.houseName
      ? 'House name: included ("Share the house name" is on)'
      : 'House name: not included',
    'Character looks: only bundled characters, by id; custom models are left out',
    `Format: ${HOUSE_SNAPSHOT_FORMAT} version ${s.version}`,
  ];
}
