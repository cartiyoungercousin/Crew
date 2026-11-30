import { freeTurnChoices, freeVerdictFor, turnChoices, nextTurn, type Verdict } from '@shared/roomStyle/placement';
import { PLACE_TEXT, freeKindOf, freeTurns, sameAt, type FreeAt } from '@shared/roomStyle/free';
import { itemOf, priceOf } from '@shared/roomStyle/shop';
import { STYLE_ERROR_TEXT, type PlacedDecor, type RoomStyle } from '@shared/roomStyle/style';
import type { RoomStyleResult } from '@shared/roomStyle/ipc';
import { formatBeans } from '../../../shared/beans/format';
import type { DecorTool, OfficeController } from '../../OfficeController';
import {
  aimAt,
  checkPlacement,
  fitNear,
  hasLegacyPieces,
  migrateDecor,
  naturalOf,
  placeLabel,
  poseAt,
  withoutPiece,
} from '../../scene/freePlace';
import { purchaseFlow, purchaseHooks } from './roomStyleFlow';
import { decorPurchase } from './roomStyleModel';

export interface Hand {
  item: string;
  variant: string | null;
  source: 'shop' | 'owned' | 'move';
  from: string | null;
  turn: number;
}

export interface Undo {
  before: Record<string, PlacedDecor>;
  after: Record<string, PlacedDecor>;
  label: string;
}

export interface Aim {
  at: FreeAt;
  verdict: Verdict;
}

export interface DecorState {
  hand: Hand | null;
  selected: string | null;
  aim: Aim | null;
  // Why the pointer is not aiming anywhere ("This goes on a desk, a shelf or a sill."), or null.
  nowhere: string | null;
  // The placed piece under the pointer (nothing in hand).
  hoverPiece: string | null;
  note: string | null;
  undo: Undo | null;
}

const IDLE: DecorState = {
  hand: null,
  selected: null,
  aim: null,
  nowhere: null,
  hoverPiece: null,
  note: null,
  undo: null,
};

export class DecorStore {
  private state: DecorState = IDLE;
  private readonly listeners = new Set<() => void>();
  get = (): DecorState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  set(patch: Partial<DecorState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }
  reset(): void {
    this.state = IDLE;
    for (const l of [...this.listeners]) l();
  }
}

export const decorStore = new DecorStore();

export class PointerStore {
  private point: { x: number; y: number } | null = null;
  private readonly listeners = new Set<() => void>();
  get = (): { x: number; y: number } | null => this.point;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  set(point: { x: number; y: number } | null): void {
    this.point = point;
    for (const l of [...this.listeners]) l();
  }
}

export const pointerStore = new PointerStore();

export function hintFor(state: Pick<DecorState, 'hand' | 'aim' | 'nowhere' | 'hoverPiece'>): { text: string; tone: 'ok' | 'no' | 'plain' } | null {
  const { hand, aim } = state;
  if (hand) {
    const item = itemOf(hand.item);
    const turns = item && aim ? freeTurnChoices(item.id, aim.at.k).length > 1 : item ? freeTurns(item, { k: freeKindOf(item) }).length > 1 : false;
    if (aim?.verdict.ok) return { text: `Click to place${turns ? ' · R to turn' : ''} · Esc to cancel`, tone: 'ok' };
    if (aim) return { text: aim.verdict.text, tone: 'no' };
    if (state.nowhere) return { text: state.nowhere, tone: 'no' };
    return { text: `Click to place${turns ? ' · R to turn' : ''} · Esc to cancel`, tone: 'plain' };
  }
  if (state.hoverPiece) return { text: 'Click to select', tone: 'plain' };
  return null;
}

export function newKey(before: Record<string, PlacedDecor>, after: Record<string, PlacedDecor>): string | null {
  return Object.keys(after).find((k) => !(k in before)) ?? null;
}

export interface DecorToolDeps {
  office: OfficeController;
  roomId: () => string;
  // How the room is dressed now (the effective style: the user's level, this room's arrangement,
  // the storage)
  style: () => RoomStyle;
  beans: () => number;
  store?: DecorStore;
  pointerStore?: PointerStore;
}

type Call = () => Promise<RoomStyleResult>;

export class DecorController implements DecorTool {
  private readonly store: DecorStore;
  private readonly pointerStore: PointerStore;
  /** The arrangement when a purchase was asked for: the undo of it puts the room back to this */
  private pendingBefore: Record<string, PlacedDecor> | null = null;
  private migrating = false;

  constructor(private readonly deps: DecorToolDeps) {
    this.store = deps.store ?? decorStore;
    this.pointerStore = deps.pointerStore ?? pointerStore;
    deps.office.setDecorTool(this);
    purchaseHooks.onDone = (p, r) => {
      if (p.kind !== 'decor') return;
      const before = this.pendingBefore ?? {};
      this.pendingBefore = null;
      this.finish(before, r.style.decor, `Bought ${itemOf(p.item)?.name ?? 'a piece'}`, newKey(before, r.style.decor));
    };
    this.sync();
  }

  get state(): DecorState {
    return this.store.get();
  }

  private get decor() {
    return this.deps.office.scene.decor;
  }

  async migrate(): Promise<void> {
    const world = this.decor.world;
    const style = this.deps.style();
    if (this.migrating || !world || !hasLegacyPieces(style.decor)) return;
    const moved = migrateDecor(world, style.decor, style.level);
    if (!moved.changed) return;
    this.migrating = true;
    try {
      await window.crew.roomStyle.restore({ roomId: this.deps.roomId(), decor: moved.decor });
    } finally {
      this.migrating = false;
    }
  }

  pick(hand: Omit<Hand, 'turn'> & { turn?: number }): void {
    this.store.set({ hand: { ...hand, turn: hand.turn ?? 0 }, selected: null, aim: null, nowhere: null, note: null });
    this.refreshAim();
    this.sync();
  }

  cancel(): boolean {
    const s = this.state;
    if (!s.hand && !s.selected) return false;
    this.store.set({ hand: null, selected: null, aim: null, nowhere: null, note: null });
    this.sync();
    return true;
  }

  // Select the placed piece with this key.
  select(key: string | null): void {
    this.store.set({ selected: key, hand: null, aim: null, nowhere: null, note: null });
    this.sync();
  }

  // Pick the selected piece up to move it: it keeps the way it faces, relative to the place it
  // stands in
  startMove(): void {
    const key = this.state.selected;
    const held = key ? this.deps.style().decor[key] : null;
    const at = key ? this.decor.placeOf(key)?.at : null;
    if (!key || !held) return;
    const surface = at?.k === 'top' && at.on ? (this.decor.world?.surfaces.find((s) => s.id === at.on) ?? this.decor.arrangement?.tops.get(at.on)) : undefined;
    const rect = this.decor.placeOf(key)?.rect;
    const natural = at?.k === 'top' ? (surface?.natural ?? 0) : at?.k === 'floor' && rect ? naturalOf(rect) : 0;
    const turn = at ? (((at.q - natural) % 4) + 4) % 4 : 0;
    this.pick({ item: held.item, variant: held.variant, source: 'move', from: key, turn });
  }

  rotate(): void {
    const s = this.state;
    if (s.hand) {
      const item = itemOf(s.hand.item);
      const kind = s.aim?.at.k ?? (item ? freeKindOf(item) : 'floor');
      const turns = item ? freeTurns(item, { k: kind }) : [0];
      if (turns.length < 2) {
        this.store.set({ note: 'That looks the same every way.' });
        return;
      }
      this.store.set({ hand: { ...s.hand, turn: (s.hand.turn + 1) % 4 }, note: null });
      this.refreshAim();
      this.sync();
      return;
    }
    const key = s.selected;
    const held = key ? this.deps.style().decor[key] : null;
    if (!key || !held) return;
    const item = itemOf(held.item);
    const before = this.deps.style().decor;
    const label = `Turned the ${item?.name.toLowerCase() ?? 'piece'}`;
    if (!held.at) {
      // a piece of the old layout that has not been converted: turned the old way
      const allowed = turnChoices(held.item, key);
      if (allowed.length < 2) {
        this.store.set({ note: 'That cannot turn here.' });
        return;
      }
      void this.run(() => window.crew.roomStyle.turn({ roomId: this.deps.roomId(), slotId: key, turn: nextTurn(held.turn ?? 0, allowed) }), before, label, key);
      return;
    }
    if (!item || freeTurns(item, held.at).length < 2) {
      this.store.set({ note: 'That looks the same every way.' });
      return;
    }
    const turned: FreeAt = { ...held.at, q: (held.at.q + 1) % 4 };
    const world = this.decor.world;
    const arr = this.decor.arrangement;
    if (!world || !arr) return;
    // turned in place; when its new footprint would not fit, the nearest place where it does
    const without = withoutPiece(arr, key);
    const shell = this.decor.wallShell();
    const fit = checkPlacement(world, without, item, turned, { shell }).ok ? turned : fitNear(world, without, item, turned, 0.6, { shell });
    if (!fit) {
      this.store.set({ note: PLACE_TEXT.cannot_turn });
      return;
    }
    void this.run(() => window.crew.roomStyle.move({ roomId: this.deps.roomId(), from: key, at: fit }), before, label, key);
  }

  putAway(): void {
    const key = this.state.selected;
    const held = key ? this.deps.style().decor[key] : null;
    if (!key || !held) return;
    const before = this.deps.style().decor;
    void this.run(
      () => window.crew.roomStyle.remove({ roomId: this.deps.roomId(), slotId: key }),
      before,
      `Put the ${itemOf(held.item)?.name.toLowerCase() ?? 'piece'} in storage`,
      null,
    );
  }

  async putAwayWaiting(): Promise<void> {
    for (const h of this.decor.hidden) {
      if (h.why === 'level') continue;
      await window.crew.roomStyle.remove({ roomId: this.deps.roomId(), slotId: h.key });
    }
  }

  async undo(): Promise<void> {
    const u = this.state.undo;
    if (!u) return;
    const r = await window.crew.roomStyle.restore({ roomId: this.deps.roomId(), decor: u.before });
    this.store.set(r.ok ? { undo: null, note: null, selected: null } : { undo: null, note: STYLE_ERROR_TEXT[r.code] });
    this.sync();
  }

  whereIs(key: string): string {
    const world = this.decor.world;
    const arr = this.decor.arrangement;
    const at = this.decor.placeOf(key)?.at ?? this.deps.style().decor[key]?.at;
    return world && arr && at ? placeLabel(world, arr, at) : '';
  }

  turnsOf(key: string): number {
    const held = this.deps.style().decor[key];
    if (!held) return 1;
    if (held.at) return freeTurnChoices(held.item, held.at.k).length;
    return turnChoices(held.item, key).length;
  }

  move(x: number, y: number): void {
    this.pointerStore.set({ x, y });
    this.refreshAim();
    this.sync();
  }

  leave(): void {
    this.pointerStore.set(null);
    this.store.set({ aim: null, nowhere: null, hoverPiece: null });
    this.sync();
  }

  click(x: number, y: number): boolean {
    const s = this.state;
    this.pointerStore.set({ x, y });
    this.refreshAim();
    const now = this.state;
    if (now.hand) {
      const hand = now.hand;
      const aim = now.aim;
      if (!aim) {
        // pointing at nothing the piece can stand on: it says why, and nothing else in the scene
        // hears the click
        if (now.nowhere) this.store.set({ note: now.nowhere });
        return true;
      }
      if (!aim.verdict.ok) {
        this.store.set({ note: aim.verdict.text });
        return true;
      }
      const style = this.deps.style();
      const item = itemOf(hand.item);
      const name = item?.name.toLowerCase() ?? 'piece';
      const at = aim.at;
      if (hand.source === 'move') {
        const key = hand.from as string;
        const was = this.decor.placeOf(key)?.at;
        if (was && sameAt(was, at)) {
          this.select(key);
          return true;
        }
        void this.run(() => window.crew.roomStyle.move({ roomId: this.deps.roomId(), from: key, at }), style.decor, `Moved the ${name}`, key);
        return true;
      }
      if (hand.source === 'owned') {
        void this.run(
          () => window.crew.roomStyle.place({ roomId: this.deps.roomId(), at, item: hand.item, variant: hand.variant }),
          style.decor,
          `Put down the ${name}`,
          'new',
        );
        return true;
      }
      // a piece of the shop: the confirm shows the price (and what it does), then it is bought and
      // put down
      if (!item) return true;
      const short = priceOf(item, hand.variant) - this.deps.beans();
      if (short > 0) {
        this.store.set({ note: `${formatBeans(short)} more Beans for this one.` });
        return true;
      }
      this.pendingBefore = style.decor;
      const world = this.decor.world;
      const arr = this.decor.arrangement;
      const where = world && arr ? placeLabel(world, arr, at).replace(/^On /, 'on ') : 'here';
      purchaseFlow.ask(decorPurchase(this.deps.roomId(), null, where, item, hand.variant, 0, null, at));
      return true;
    }
    const piece = this.deps.office.decorPieceAt(x, y);
    if (piece) {
      this.select(piece === s.selected ? null : piece);
      return true;
    }
    if (s.selected) this.select(null);
    return false;
  }

  /** A key while the Decorate tab is open: true when it was used */
  onKey(event: KeyboardEvent): boolean {
    const t = event.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return false;
    const key = event.key.toLowerCase();
    if (key === 'escape') return this.cancel();
    if (event.ctrlKey || event.metaKey) {
      if (key === 'z' && this.state.undo) {
        void this.undo();
        return true;
      }
      return false;
    }
    if (key === 'r' && (this.state.hand || this.state.selected)) {
      this.rotate();
      return true;
    }
    if ((key === 'delete' || key === 'backspace') && this.state.selected && !this.state.hand) {
      this.putAway();
      return true;
    }
    if (key === 'm' && this.state.selected && !this.state.hand) {
      this.startMove();
      return true;
    }
    return false;
  }

  onStyle(): void {
    const s = this.state;
    const style = this.deps.style();
    const patch: Partial<DecorState> = {};
    if (s.hand) {
      const key = `${s.hand.item}|${s.hand.variant ?? ''}`;
      const gone =
        (s.hand.source === 'owned' && (style.stash[key] ?? 0) < 1) ||
        (s.hand.source === 'move' && !(s.hand.from && style.decor[s.hand.from]));
      if (gone) Object.assign(patch, { hand: null, aim: null, nowhere: null });
    }
    if (s.selected && !style.decor[s.selected]) patch.selected = null;
    if (s.undo && JSON.stringify(style.decor) !== JSON.stringify(s.undo.after)) patch.undo = null;
    if (Object.keys(patch).length > 0) this.store.set(patch);
    this.refreshAim();
    this.sync();
  }

  // `select` is the key to select afterwards: a piece key, `'new'` for the piece a placement made,
  // or null
  private async run(call: Call, before: Record<string, PlacedDecor>, label: string, select: string | null): Promise<void> {
    this.store.set({ note: null });
    const r = await call();
    if (!r.ok) {
      this.store.set({ note: STYLE_ERROR_TEXT[r.code] });
      return;
    }
    this.finish(before, r.style.decor, label, select === 'new' ? newKey(before, r.style.decor) : select);
  }

  private finish(before: Record<string, PlacedDecor>, after: Record<string, PlacedDecor>, label: string, select: string | null): void {
    this.store.set({
      hand: null,
      aim: null,
      nowhere: null,
      note: null,
      selected: select && after[select] ? select : null,
      undo: JSON.stringify(before) === JSON.stringify(after) ? this.state.undo : { before, after, label },
    });
    this.sync();
  }

  private refreshAim(): void {
    const s = this.state;
    const p = this.pointerStore.get();
    if (!p) return;
    if (s.hand) {
      const item = itemOf(s.hand.item);
      const world = this.decor.world;
      const arr0 = this.decor.arrangement;
      if (!item || !world || !arr0) return;
      const arr = s.hand.source === 'move' && s.hand.from ? withoutPiece(arr0, s.hand.from) : arr0;
      const hit = aimAt(world, arr, item, this.deps.office.decorRay(p.x, p.y), s.hand.turn);
      if ('none' in hit) {
        if (s.aim !== null || s.nowhere !== PLACE_TEXT[hit.none] || s.hoverPiece !== null)
          this.store.set({ aim: null, nowhere: PLACE_TEXT[hit.none], hoverPiece: null });
        return;
      }
      const at = hit.aim.at;
      if (s.aim && sameAt(s.aim.at, at) && s.nowhere === null && s.hoverPiece === null) return;
      const style = this.deps.style();
      const shared = freeVerdictFor(style, s.hand.item, s.hand.variant, at, { moving: s.hand.source === 'move' ? s.hand.from : null });
      let verdict: Verdict = shared;
      if (shared.ok) {
        const geo = checkPlacement(world, arr, item, at, { shell: this.decor.wallShell() });
        if (!geo.ok) verdict = { ok: false, code: geo.code as Verdict['code'], text: geo.text };
      }
      this.store.set({ aim: { at, verdict }, nowhere: null, hoverPiece: null });
      return;
    }
    const piece = this.deps.office.decorPieceAt(p.x, p.y);
    if (piece !== s.hoverPiece || s.aim !== null || s.nowhere !== null)
      this.store.set({ hoverPiece: piece, aim: null, nowhere: null });
  }

  sync(): void {
    const s = this.state;
    const decor = this.decor;
    const hand = s.hand;
    if (hand) {
      const item = itemOf(hand.item);
      const kind = item ? freeKindOf(item) : 'floor';
      decor.setMarkers({ visible: true, selected: null, hover: null, guides: kind === 'wall' ? 'wall' : kind === 'top' ? null : 'floor' });
      const world = decor.world;
      const arr = decor.arrangement;
      const spot = item && world && arr && s.aim ? poseAt(world, arr, '', item, s.aim.at) : null;
      decor.setGhost(item && spot && s.aim ? { item: item.id, variant: hand.variant, spot, ok: s.aim.verdict.ok } : null);
      decor.setLifted(hand.source === 'move' && hand.from ? [hand.from] : []);
    } else {
      decor.setMarkers({ visible: true, selected: s.selected, hover: s.hoverPiece, guides: null });
      decor.setGhost(null);
      decor.setLifted([]);
    }
    this.deps.office.scene.wake();
  }

  dispose(): void {
    this.deps.office.setDecorTool(null);
    if (purchaseHooks.onDone) purchaseHooks.onDone = null;
    const decor = this.decor;
    decor.setMarkers({ visible: false, selected: null, guides: null });
    decor.setGhost(null);
    decor.setLifted([]);
    this.store.reset();
    this.pointerStore.set(null);
    this.deps.office.scene.wake();
  }
}
