import { freeTurnChoices, freeVerdictFor, turnChoices, nextTurn, type Verdict } from '@shared/roomStyle/placement';
import {
  FLOOR_STEP,
  PLACE_TEXT,
  TOP_STEP,
  WALL_STEP_ALONG,
  WALL_Y_STEP,
  freeKindOf,
  freeTurns,
  sameAt,
  type FreeAt,
} from '@shared/roomStyle/free';
import { itemOf, priceOf, stashKey } from '@shared/roomStyle/shop';
import { STYLE_ERROR_TEXT, type PlacedDecor, type RoomStyle } from '@shared/roomStyle/style';
import type { RoomStyleResult } from '@shared/roomStyle/ipc';
import { formatBeans } from '../../../shared/beans/format';
import type { DecorTool, OfficeController } from '../../OfficeController';
import {
  aimAt,
  checkPlacement,
  hasLegacyPieces,
  migrateDecor,
  naturalOf,
  placeLabel,
  poseAt,
  slideToFit,
  toLocal,
  toWorld,
  withoutPiece,
  type Surface,
} from '../../scene/freePlace';
import { purchaseFlow, purchaseHooks } from './roomStyleFlow';
import { decorPurchase } from './roomStyleModel';

export interface Hand {
  item: string;
  variant: string | null;
  source: 'shop' | 'owned' | 'move';
  from: string | null;
  turn: number;
  /** The button is down on it */
  dragged?: boolean;
}

export interface Undo {
  before: Record<string, PlacedDecor>;
  after: Record<string, PlacedDecor>;
  // "Moved the lamp": what the Undo button says it would take back.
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
  nowhere: string | null;
  hoverPiece: string | null;
  // A piece is dragged over the Room panel: let go there, it goes to storage.
  overPanel: boolean;
  // Why the last thing did not work, in a sentence (it follows the pointer for a moment).
  note: string | null;
  undo: Undo | null;
  redo: Undo | null;
}

const IDLE: DecorState = {
  hand: null,
  selected: null,
  aim: null,
  nowhere: null,
  hoverPiece: null,
  overPanel: false,
  note: null,
  undo: null,
  redo: null,
};

export const openOn: { key: string | null } = { key: null };

const DRAG_FROM = 5;
/** how many changes can be taken back */
const UNDO_STEPS = 60;
// Nudges closer together than this are one step of the undo.
const NUDGE_RUN_MS = 1200;
const NOTE_MS = 3200;

/** A tiny external store (one per window) */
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

export function hintFor(
  state: Pick<DecorState, 'hand' | 'aim' | 'nowhere' | 'hoverPiece'> & Partial<Pick<DecorState, 'overPanel' | 'note' | 'selected'>>,
): { text: string; tone: 'ok' | 'no' | 'plain' } | null {
  const { hand, aim } = state;
  if (hand) {
    if (hand.dragged && state.overPanel) return { text: 'Let go to put it in storage', tone: 'plain' };
    const item = itemOf(hand.item);
    const turns = item && aim ? freeTurnChoices(item.id, aim.at.k).length > 1 : item ? freeTurns(item, { k: freeKindOf(item) }).length > 1 : false;
    const how = `${hand.dragged ? 'Let go' : 'Click'} to place${turns ? ' · R to turn' : ''} · Esc to cancel`;
    if (aim?.verdict.ok) return { text: how, tone: 'ok' };
    if (aim) return { text: aim.verdict.text, tone: 'no' };
    if (state.nowhere) return { text: state.nowhere, tone: 'no' };
    return { text: how, tone: 'plain' };
  }
  if (state.note) return { text: state.note, tone: 'no' };
  if (state.hoverPiece) return { text: state.hoverPiece === state.selected ? 'Drag to move' : 'Drag to move · Click to edit', tone: 'plain' };
  return null;
}

/** The key a placement made: the piece present after and not before */
export function newKey(before: Record<string, PlacedDecor>, after: Record<string, PlacedDecor>): string | null {
  return Object.keys(after).find((k) => !(k in before)) ?? null;
}

function isOverPanel(x: number, y: number): boolean {
  if (typeof document === 'undefined') return false;
  return document.elementFromPoint(x, y)?.closest('.rs-panel') != null;
}

/** What each arrow key means on screen: right, up */
const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  arrowright: [1, 0],
  arrowleft: [-1, 0],
  arrowup: [0, 1],
  arrowdown: [0, -1],
};

export interface DecorToolDeps {
  office: OfficeController;
  roomId: () => string;
  style: () => RoomStyle;
  beans: () => number;
  store?: DecorStore;
  pointerStore?: PointerStore;
}

interface Change {
  call: () => Promise<RoomStyleResult>;
  label: string;
  select: string | null;
  run?: string;
}

interface Grab {
  key: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
}

type Decor = Record<string, PlacedDecor>;
const sameDecor = (a: Decor, b: Decor): boolean => JSON.stringify(a) === JSON.stringify(b);
const nameOf = (item: string): string => itemOf(item)?.name.toLowerCase() ?? 'piece';

export class DecorController implements DecorTool {
  private readonly store: DecorStore;
  private readonly pointerStore: PointerStore;
  /** The arrangement when a purchase was asked for: the undo of it puts the room back to this */
  private pendingBefore: Decor | null = null;
  private migrating = false;
  private grab: Grab | null = null;
  private swallowClick = false;
  private settingDown = false;
  // The place the pointer meant the last time it was worked out (before the slide to a free one).
  private raw: FreeAt | null = null;
  private past: Undo[] = [];
  private future: Undo[] = [];
  private lastRun: { id: string; at: number } | null = null;
  private queue: Promise<void> = Promise.resolve();
  private waiting = 0;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(private readonly deps: DecorToolDeps) {
    this.store = deps.store ?? decorStore;
    this.pointerStore = deps.pointerStore ?? pointerStore;
    deps.office.setDecorTool(this);
    purchaseHooks.onDone = (p, r) => {
      if (p.kind !== 'decor') return;
      const before = this.pendingBefore ?? {};
      this.pendingBefore = null;
      this.show(r.style);
      const key = newKey(before, r.style.decor);
      this.finish(before, r.style.decor, `Bought ${itemOf(p.item)?.name ?? 'a piece'}`, key, true);
      if (key) this.decor.land(key);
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

  private say(note: string | null): void {
    if (this.noteTimer !== null) clearTimeout(this.noteTimer);
    this.noteTimer = null;
    if (this.disposed) return;
    if (note !== null)
      this.noteTimer = setTimeout(() => {
        this.noteTimer = null;
        this.store.set({ note: null });
      }, NOTE_MS);
    if (this.state.note !== note) this.store.set({ note });
  }

  pick(hand: Omit<Hand, 'turn'> & { turn?: number }): void {
    this.raw = null;
    this.say(null);
    this.store.set({ hand: { ...hand, turn: hand.turn ?? 0 }, selected: null, aim: null, nowhere: null, overPanel: false });
    this.refreshAim();
    this.sync();
  }

  // put what is in hand back, or let go of the selection. True when there was something to let go
  // of.
  cancel(): boolean {
    const s = this.state;
    if (!s.hand && !s.selected) return false;
    // (a piece that was being moved is selected again where it stands: the next Esc lets go of it)
    this.select(s.hand?.source === 'move' ? s.hand.from : null);
    return true;
  }

  select(key: string | null): void {
    this.raw = null;
    this.say(null);
    this.store.set({ selected: key, hand: null, aim: null, nowhere: null, overPanel: false });
    this.sync();
  }

  private surfaceOf(at: FreeAt | null | undefined): Surface | undefined {
    if (at?.k !== 'top' || !at.on) return undefined;
    return this.decor.world?.surfaces.find((s) => s.id === at.on) ?? this.decor.arrangement?.tops.get(at.on);
  }

  startMove(dragged = false): void {
    const key = this.state.selected;
    const held = key ? this.deps.style().decor[key] : null;
    const at = key ? this.decor.placeOf(key)?.at : null;
    if (!key || !held) return;
    const rect = this.decor.placeOf(key)?.rect;
    const natural = at?.k === 'top' ? (this.surfaceOf(at)?.natural ?? 0) : at?.k === 'floor' && rect ? naturalOf(rect) : 0;
    const turn = at ? (((at.q - natural) % 4) + 4) % 4 : 0;
    this.pick({ item: held.item, variant: held.variant, source: 'move', from: key, turn, dragged });
  }

  another(): void {
    const key = this.state.selected;
    const style = this.deps.style();
    const held = key ? style.decor[key] : null;
    if (!held) return;
    const spare = (style.stash[stashKey(held.item, held.variant)] ?? 0) > 0;
    this.pick({ item: held.item, variant: held.variant, source: spare ? 'owned' : 'shop', from: null });
  }

  rotate(dir: 1 | -1 = 1): void {
    const s = this.state;
    if (s.hand) {
      const item = itemOf(s.hand.item);
      const kind = s.aim?.at.k ?? (item ? freeKindOf(item) : 'floor');
      const turns = item ? freeTurns(item, { k: kind }) : [0];
      if (turns.length < 2) {
        this.say('That looks the same every way.');
        return;
      }
      this.say(null);
      this.store.set({ hand: { ...s.hand, turn: (s.hand.turn + dir + 4) % 4 } });
      this.refreshAim();
      this.sync();
      return;
    }
    const key = s.selected;
    if (key) this.change(() => this.turned(key, dir));
  }

  private turned(key: string, dir: 1 | -1): Change | null {
    const held = this.deps.style().decor[key];
    if (!held) return null;
    const roomId = this.deps.roomId();
    const item = itemOf(held.item);
    const label = `Turned the ${nameOf(held.item)}`;
    if (!held.at) {
      // a piece of the old layout that has not been converted: turned the old way
      const allowed = turnChoices(held.item, key);
      if (allowed.length < 2) {
        this.say('That cannot turn here.');
        return null;
      }
      const turn = nextTurn(held.turn ?? 0, allowed);
      return { call: () => window.crew.roomStyle.turn({ roomId, slotId: key, turn }), label, select: key };
    }
    if (!item || freeTurns(item, held.at).length < 2) {
      this.say('That looks the same every way.');
      return null;
    }
    const world = this.decor.world;
    const arr = this.decor.arrangement;
    if (!world || !arr) return null;
    const without = withoutPiece(arr, key);
    const shell = this.decor.wallShell();
    for (let n = 1; n <= 3; n++) {
      const at: FreeAt = { ...held.at, q: (held.at.q + dir * n + 4) % 4 };
      const fit = checkPlacement(world, without, item, at, { shell }).ok ? at : slideToFit(world, without, item, at, { shell });
      if (fit) return { call: () => window.crew.roomStyle.move({ roomId, from: key, at: fit }), label, select: key };
    }
    this.say(PLACE_TEXT.cannot_turn);
    return null;
  }

  nudge(right: number, up: number): void {
    const key = this.state.selected;
    if (key && !this.state.hand) this.change(() => this.nudged(key, right, up));
  }

  private nudged(key: string, right: number, up: number): Change | null {
    const held = this.deps.style().decor[key];
    const world = this.decor.world;
    const arr = this.decor.arrangement;
    const item = held ? itemOf(held.item) : null;
    if (!held?.at || !item || !world || !arr) return null;
    const at = { ...held.at };
    if (at.k === 'wall') {
      // (the window wall runs toward the camera to the left: right on screen is back along it)
      at.x += (at.wall === 'z0' ? right : -right) * WALL_STEP_ALONG * 2;
      at.y = (at.y ?? 1.5) + up * WALL_Y_STEP;
    } else {
      // right on screen is +x and up is -z; on a top the step is read in the top's own frame
      const step = at.k === 'top' ? TOP_STEP : FLOOR_STEP;
      const d = toLocal({ cx: 0, cz: 0, yaw: this.surfaceOf(at)?.yaw ?? 0 }, right * step, -up * step);
      at.x += d.x;
      at.z += d.z;
    }
    const check = checkPlacement(world, withoutPiece(arr, key), item, at, { shell: this.decor.wallShell() });
    if (!check.ok) {
      this.say(check.text);
      return null;
    }
    const roomId = this.deps.roomId();
    return {
      call: () => window.crew.roomStyle.move({ roomId, from: key, at }),
      label: `Moved the ${nameOf(held.item)}`,
      select: key,
      run: `nudge|${key}`,
    };
  }

  putAway(): void {
    const key = this.state.selected;
    if (!key) return;
    this.change(() => {
      const held = this.deps.style().decor[key];
      if (!held) return null;
      const roomId = this.deps.roomId();
      return {
        call: () => window.crew.roomStyle.remove({ roomId, slotId: key }),
        label: `Put the ${nameOf(held.item)} in storage`,
        select: null,
      };
    });
  }

  async putAwayWaiting(): Promise<void> {
    for (const h of this.decor.hidden) {
      if (h.why === 'level') continue;
      await window.crew.roomStyle.remove({ roomId: this.deps.roomId(), slotId: h.key });
    }
  }

  /** Take the last change back */
  undo(): Promise<void> {
    return this.enqueue(() => this.step('undo'));
  }

  /** do the change that was taken back again */
  redo(): Promise<void> {
    return this.enqueue(() => this.step('redo'));
  }

  private async step(which: 'undo' | 'redo'): Promise<void> {
    const from = which === 'undo' ? this.past : this.future;
    const u = from.at(-1);
    if (!u) return;
    const r = await window.crew.roomStyle.restore({ roomId: this.deps.roomId(), decor: which === 'undo' ? u.before : u.after });
    if (!r.ok) {
      // the room is not what it was any more: nothing that was kept holds
      this.past = [];
      this.future = [];
      this.store.set(this.steps());
      this.say(STYLE_ERROR_TEXT[r.code]);
      return;
    }
    from.pop();
    (which === 'undo' ? this.future : this.past).push(u);
    this.lastRun = null;
    this.show(r.style);
    const { selected } = this.state;
    this.say(null);
    this.store.set({ ...this.steps(), hand: null, aim: null, nowhere: null, selected: selected && r.style.decor[selected] ? selected : null });
    this.sync();
  }

  private steps(): Pick<DecorState, 'undo' | 'redo'> {
    return { undo: this.past.at(-1) ?? null, redo: this.future.at(-1) ?? null };
  }

  /** Where a placed piece is, in words ("On the floor", "On Desk 2") */
  whereIs(key: string): string {
    const world = this.decor.world;
    const arr = this.decor.arrangement;
    const at = this.decor.placeOf(key)?.at ?? this.deps.style().decor[key]?.at;
    return world && arr && at ? placeLabel(world, arr, at) : '';
  }

  // The turns a placed piece may be given (more than one means the turn control is worth showing).
  turnsOf(key: string): number {
    const held = this.deps.style().decor[key];
    if (!held) return 1;
    if (held.at) return freeTurnChoices(held.item, held.at.k).length;
    return turnChoices(held.item, key).length;
  }

  move(x: number, y: number): void {
    this.pointerStore.set({ x, y });
    const g = this.grab;
    if (g && !this.state.hand && !this.swallowClick && Math.hypot(x - g.x, y - g.y) >= DRAG_FROM) {
      // the press became a drag: the piece comes along, held by the point it was grabbed at
      this.swallowClick = true;
      this.store.set({ selected: g.key });
      this.startMove(true);
    }
    if (this.state.hand?.dragged) {
      const over = isOverPanel(x, y);
      if (over !== this.state.overPanel) this.store.set({ overPanel: over });
    }
    this.refreshAim();
    this.sync();
  }

  leave(): void {
    if (this.state.hand?.dragged) return;
    this.pointerStore.set(null);
    this.raw = null;
    this.store.set({ aim: null, nowhere: null, hoverPiece: null });
    this.sync();
  }

  // The button went down: on a placed piece (and with nothing in hand) it may become a drag.
  press(x: number, y: number): boolean {
    this.swallowClick = false;
    this.grab = null;
    if (this.state.hand) return false;
    const key = this.deps.office.decorPieceAt(x, y);
    const at = key ? this.decor.placeOf(key)?.at : null;
    if (!key || !at || !this.deps.style().decor[key]) return false;
    // the point of the room a pointer would aim at to put the piece exactly where it stands
    let p = { x: at.x, y: 0, z: at.z };
    if (at.k === 'wall') p = at.wall === 'z0' ? { x: at.x, y: at.y ?? 1.5, z: 0 } : { x: 0, y: at.y ?? 1.5, z: at.x };
    const surface = this.surfaceOf(at);
    if (surface) {
      const w = toWorld(surface, at.x, at.z);
      p = { x: w.x, y: surface.y, z: w.z };
    }
    const px = this.deps.office.screenOf(p.x, p.y, p.z);
    this.grab = { key, x, y, dx: px.x - x, dy: px.y - y };
    return true;
  }

  release(x: number, y: number): void {
    const hand = this.state.hand;
    if (this.grab && hand?.dragged) {
      this.pointerStore.set({ x, y });
      if (isOverPanel(x, y)) {
        this.select(hand.from);
        this.putAway();
      } else {
        this.refreshAim();
        const { aim, nowhere } = this.state;
        if (aim?.verdict.ok) this.setDown(this.state.hand as Hand, aim.at);
        else {
          this.select(hand.from);
          this.say(`${aim?.verdict.text ?? nowhere ?? 'There is no room for it there.'} It went back.`);
        }
      }
    }
    this.grab = null;
  }

  abort(): void {
    this.grab = null;
    if (this.state.hand?.dragged) this.cancel();
  }

  cursor(): string {
    const { hand, hoverPiece } = this.state;
    if (hand) return hand.source === 'move' ? 'grabbing' : 'copy';
    return hoverPiece ? 'grab' : '';
  }

  private setDown(hand: Hand, at: FreeAt): void {
    const roomId = this.deps.roomId();
    const key = hand.from;
    if (hand.source === 'move' && key) {
      const was = this.decor.placeOf(key)?.at;
      if (was && sameAt(was, at)) {
        this.select(key);
        return;
      }
      this.change(
        () => ({ call: () => window.crew.roomStyle.move({ roomId, from: key, at }), label: `Moved the ${nameOf(hand.item)}`, select: key }),
        true,
      );
      return;
    }
    this.change(
      () => ({
        call: () => window.crew.roomStyle.place({ roomId, at, item: hand.item, variant: hand.variant }),
        label: `Put down the ${nameOf(hand.item)}`,
        select: 'new',
      }),
      true,
    );
  }

  click(x: number, y: number): boolean {
    if (this.swallowClick) {
      // the end of a drag that came back to where it began
      this.swallowClick = false;
      return true;
    }
    this.pointerStore.set({ x, y });
    this.refreshAim();
    const { hand, aim, nowhere } = this.state;
    if (hand) {
      if (this.settingDown) return true;
      if (!aim) {
        // pointing at nothing the piece can stand on: it says why, and nothing else in the scene
        // hears the click
        if (nowhere) this.say(nowhere);
        return true;
      }
      if (!aim.verdict.ok) {
        this.say(aim.verdict.text);
        return true;
      }
      if (hand.source !== 'shop') {
        this.setDown(hand, aim.at);
        return true;
      }
      // a piece of the shop: the confirm shows the price (and what it does), then it is bought and
      // put down
      const item = itemOf(hand.item);
      if (!item) return true;
      const short = priceOf(item, hand.variant) - this.deps.beans();
      if (short > 0) {
        this.say(`${formatBeans(short)} more Beans for this one.`);
        return true;
      }
      this.pendingBefore = this.deps.style().decor;
      const world = this.decor.world;
      const arr = this.decor.arrangement;
      const where = world && arr ? placeLabel(world, arr, aim.at).replace(/^On /, 'on ') : 'here';
      purchaseFlow.ask(decorPurchase(this.deps.roomId(), null, where, item, hand.variant, 0, null, aim.at));
      return true;
    }
    const piece = this.deps.office.decorPieceAt(x, y);
    if (piece) {
      this.select(piece);
      return true;
    }
    if (this.state.selected) this.select(null);
    return false;
  }

  /** furniture that came with the room is not the user's to move */
  clickRoom(x: number, y: number): boolean {
    if (!this.deps.office.roomFurnitureAt(x, y)) return false;
    this.say('That came with the room, so it stays put.');
    return true;
  }

  onKey(event: KeyboardEvent): boolean {
    const t = event.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return false;
    // the confirm dialog is up: the keys are its own
    if (purchaseFlow.get().pending !== null) return false;
    const { hand, selected, undo, redo } = this.state;
    const key = event.key.toLowerCase();
    if (key === 'escape') return this.cancel();
    if (event.ctrlKey || event.metaKey) {
      if (key === 'z' && !event.shiftKey && undo) void this.undo();
      else if ((key === 'y' || (key === 'z' && event.shiftKey)) && redo) void this.redo();
      else if (key === 'd' && selected && !hand) this.another();
      else return false;
      return true;
    }
    if (key === 'r' && (hand || selected)) {
      this.rotate(event.shiftKey ? -1 : 1);
      return true;
    }
    if (!selected || hand) return false;
    if (key === 'delete' || key === 'backspace') {
      this.putAway();
      return true;
    }
    if (key === 'm') {
      this.startMove();
      return true;
    }
    const arrow = ARROWS[key];
    // (a row of tabs or swatches has the arrows while it has the focus)
    if (arrow && !t?.closest?.('[role="tablist"],[role="radiogroup"],[role="menu"]')) {
      this.nudge(arrow[0], arrow[1]);
      return true;
    }
    return false;
  }

  onStyle(): void {
    const s = this.state;
    const style = this.deps.style();
    const patch: Partial<DecorState> = {};
    if (s.hand) {
      const gone =
        (s.hand.source === 'owned' && !this.settingDown && (style.stash[stashKey(s.hand.item, s.hand.variant)] ?? 0) < 1) ||
        (s.hand.source === 'move' && !(s.hand.from && style.decor[s.hand.from]));
      if (gone) Object.assign(patch, { hand: null, aim: null, nowhere: null });
    }
    if (s.selected && !style.decor[s.selected]) patch.selected = null;
    // Somebody else changed the room (another window): what Undo and Redo hold is of a room that is
    // gone
    if (this.waiting === 0 && purchaseFlow.get().pending === null) {
      const now = this.past.at(-1)?.after ?? this.future.at(-1)?.before;
      if (now && !sameDecor(now, style.decor)) {
        this.past = [];
        this.future = [];
        Object.assign(patch, this.steps());
      }
    }
    if (Object.keys(patch).length > 0) this.store.set(patch);
    this.raw = null;
    this.refreshAim();
    this.sync();
  }

  // Run this after everything asked for before it.
  private enqueue(job: () => Promise<void>): Promise<void> {
    this.waiting++;
    this.queue = this.queue
      .then(() => (this.disposed ? undefined : job()))
      .catch(() => this.say(STYLE_ERROR_TEXT.unavailable))
      .finally(() => {
        this.waiting--;
      });
    return this.queue;
  }

  private change(make: () => Change | null, settingDown = false): void {
    if (settingDown) this.settingDown = true;
    void this.enqueue(async () => {
      try {
        const before = this.deps.style().decor;
        const c = make();
        if (!c) return;
        const r = await c.call();
        if (this.disposed) return;
        if (!r.ok) {
          if (settingDown) this.select(c.select === 'new' ? null : c.select);
          this.say(STYLE_ERROR_TEXT[r.code]);
          return;
        }
        this.show(r.style);
        const key = c.select === 'new' ? newKey(before, r.style.decor) : c.select;
        this.finish(before, r.style.decor, c.label, key, settingDown, c.run);
        if (settingDown && key) this.decor.land(key);
      } finally {
        if (settingDown) this.settingDown = false;
      }
    });
  }

  private show(style: RoomStyle): void {
    this.decor.apply(style.decor, style.level);
    this.raw = null;
  }

  private finish(before: Decor, after: Decor, label: string, select: string | null, letGo: boolean, run?: string): void {
    if (!sameDecor(before, after)) {
      const now = Date.now();
      const last = this.past.at(-1);
      if (run !== undefined && last && this.lastRun?.id === run && now - this.lastRun.at < NUDGE_RUN_MS)
        this.past[this.past.length - 1] = { ...last, after };
      else this.past.push({ before, after, label });
      if (this.past.length > UNDO_STEPS) this.past.shift();
      this.lastRun = run !== undefined ? { id: run, at: now } : null;
      this.future = [];
    }
    this.say(null);
    this.store.set(this.steps());
    // (a piece picked up while a turn or a nudge was on its way stays in hand)
    if (letGo || !this.state.hand) this.select(select && after[select] ? select : null);
    else this.sync();
  }

  // Work out what the pointer means now
  private refreshAim(): void {
    const s = this.state;
    const p = this.pointerStore.get();
    if (!p || this.settingDown) return;
    if (s.hand) {
      const item = itemOf(s.hand.item);
      const world = this.decor.world;
      const arr0 = this.decor.arrangement;
      if (!item || !world || !arr0) return;
      const arr = s.hand.source === 'move' && s.hand.from ? withoutPiece(arr0, s.hand.from) : arr0;
      const g = s.hand.dragged ? this.grab : null;
      const hit = aimAt(world, arr, item, this.deps.office.decorRay(p.x + (g?.dx ?? 0), p.y + (g?.dy ?? 0)), s.hand.turn);
      if ('none' in hit) {
        this.raw = null;
        if (s.aim !== null || s.nowhere !== PLACE_TEXT[hit.none] || s.hoverPiece !== null)
          this.store.set({ aim: null, nowhere: PLACE_TEXT[hit.none], hoverPiece: null });
        return;
      }
      let at = hit.aim.at;
      if (s.aim && this.raw && sameAt(this.raw, at) && s.nowhere === null && s.hoverPiece === null) return;
      this.raw = at;
      const style = this.deps.style();
      let verdict: Verdict = freeVerdictFor(style, s.hand.item, s.hand.variant, at, { moving: s.hand.source === 'move' ? s.hand.from : null });
      if (verdict.ok) {
        const shell = this.decor.wallShell();
        const geo = checkPlacement(world, arr, item, at, { shell });
        // almost there: it slides to the nearest place that takes it, and only says no when there
        // is none near
        const near = geo.ok ? null : slideToFit(world, arr, item, at, { shell });
        if (near) at = near;
        else if (!geo.ok) verdict = { ok: false, code: geo.code as Verdict['code'], text: geo.text };
      }
      this.store.set({ aim: { at, verdict }, nowhere: null, hoverPiece: null });
      return;
    }
    const piece = this.deps.office.decorPieceAt(p.x, p.y);
    if (piece !== s.hoverPiece || s.aim !== null || s.nowhere !== null)
      this.store.set({ hoverPiece: piece, aim: null, nowhere: null });
  }

  sync(): void {
    if (this.disposed) return;
    const s = this.state;
    const decor = this.decor;
    const hand = s.hand;
    if (hand) {
      const item = itemOf(hand.item);
      const kind = item ? freeKindOf(item) : 'floor';
      const world = decor.world;
      const arr = decor.arrangement;
      const aim = s.overPanel ? null : s.aim;
      const spot = item && world && arr && aim ? poseAt(world, arr, '', item, aim.at) : null;
      decor.setMarkers({ visible: true, selected: null, hover: null, guides: kind === 'wall' ? 'wall' : kind === 'top' ? null : 'floor' });
      decor.setGhost(item && spot && aim ? { item: item.id, variant: hand.variant, spot, ok: aim.verdict.ok } : null);
      // The piece is out of the room while its ghost is in it, and what stands on it with it.
      const from = hand.source === 'move' && spot ? hand.from : null;
      decor.setLifted(from ? [from, ...(arr?.onTop.get(from) ?? []).map((o) => o.key)] : []);
    } else {
      decor.setMarkers({ visible: true, selected: s.selected, hover: s.hoverPiece, guides: null });
      decor.setGhost(null);
      decor.setLifted([]);
    }
    this.deps.office.scene.wake();
  }

  /** The tab closed: nothing is previewed, nothing is lifted, nothing is listened to */
  dispose(): void {
    this.deps.office.setDecorTool(null);
    if (purchaseHooks.onDone) purchaseHooks.onDone = null;
    this.say(null);
    this.disposed = true;
    this.grab = null;
    const decor = this.decor;
    decor.setMarkers({ visible: false, selected: null, guides: null });
    decor.setGhost(null);
    decor.setLifted([]);
    this.store.reset();
    this.pointerStore.set(null);
    this.deps.office.scene.wake();
  }
}
