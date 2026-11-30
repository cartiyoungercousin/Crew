import { isExternalAgent, MAX_RENDERED_PER_ROOM, type AgentState, type VisualState } from '@shared/agent';
import {
  helperAgentState,
  helperKey,
  isHelperAgent,
  isLongRunning,
  parseHelperKey,
  pickPromoted,
  promotionCandidates,
  PROMOTED_LINGER_MS,
} from '@shared/helperAgents';
import { ownerAvatarId } from '@shared/ownerAvatar';
import { helperCharacterFor, helperPool } from './character/helperCast';
import { setHelperFaceFallback, setHelperLook } from './ui/helpers/helperNav';
import {
  bringIn as bringInSeat,
  emptySeatState,
  isWorkingVisual,
  planSeats,
  seatClassOf,
  type SeatAgent,
  type SeatClass,
  type SeatState,
} from '@shared/seatPlan';
import type { VrmFile } from '@shared/ipc';
import { agentsInRoom, roomOfAgent, type Room } from '@shared/rooms';
import {
  doorKey,
  doorLabels,
  doorTooltip,
  neighbourOn,
  roomRow,
  sideToward,
  type DoorSide,
  type RoomRow,
} from '@shared/roomRow';
import type { AppState } from '@shared/state';
import { deskShowing } from '@shared/overlay';
import { agentStore } from '../shared/agentStore';
import { handoffStore } from '../shared/handoffStore';
import { queueStore, waitingCount } from '../shared/queueStore';
import { limitContinueAt } from '@shared/queue/model';
import { limitContinuesNote } from '@shared/queue/text';
import { settingsStore } from '../shared/settingsStore';
import { beansStore } from '../shared/beans/beansStore';
import { jarFill } from '../shared/beans/jar';
import { GainFx } from './scene/GainFx';
import { CharacterActor, type MovementEnv } from './character/CharacterActor';
import { CharacterDirector } from './character/CharacterDirector';
import { exposeDebugHandle } from './character/debugHandle';
import { installHover } from './character/hover';
import { PresentationQueue } from './character/presentationQueue';
import { characterRegistry } from './character/registry';
import { HandoffAnimator } from './handoff/HandoffAnimator';
import { GagDirector } from './gags/GagDirector';
import { ActivityDirector } from './lively/ActivityDirector';
import { loadVrm, type LoadedVrm } from './character/VrmRig';
import { attentionOf } from '@shared/monitor';
import { spotAround, type Spot } from '@shared/focusSpots';
import { ApprovalBubble } from './scene/ApprovalBubble';
import { FocusVeil } from './scene/FocusVeil';
import { CaptionBubble } from './scene/CaptionBubble';
import { GuardBubble } from './scene/GuardBubble';
import { collisionIds, newCollisions } from './ui/screens/collisionText';
import { collisionStore, reviewStore } from '../shared/utilityStores';
import { ReactionDirector } from './character/reactionDirector';
import { modelChipText } from './scene/deskProps';
import { ModelChip } from './scene/ModelChip';
import { openScreen } from './ui/screens/screenState';
import { shortModel } from '@shared/sessionMonitor';
import { Raycaster, Vector2, Vector3 } from 'three';
import {
  DESK_FIRST_AT,
  DESK_SLIDE_DISTANCE,
  DESK_SLIDE_SECONDS,
  ENTRANCE_FIRST_AT,
  deskAt,
  introLights,
  introTimeoutSeconds,
  desksDoneAt,
} from './scene/roomIntro';
import { subscribeCaptions } from './voice/captions';
import { clampAnchor } from './scene/bubblePlacement';
import { chooseExpanded, type Obstacle, type StackItem } from './scene/bubbleStack';
import { chooseGuardAnchor } from './scene/guardPlacement';
import { declutter, hideOverlapping, labelPriority, type LabelBox } from './scene/declutter';
import { planLabel, type LabelPlan } from './scene/labelPlan';
import { Crowd } from './scene/crowd';
import { DOOR_SPOT } from './character/entrance';
import type { MailSlotSpot } from './handoff/ChuteAnimator';
import { EnvironmentKit } from './scene/environment';
import {
  layoutOffice,
  loungeSlot,
  type DeskSlot,
  type OfficeLayout,
  type Placement,
} from './scene/deskLayout';
import { DeskTray } from './scene/DeskTray';
import { DeskDocMark } from './scene/DeskDocMark';
import { deliverablesStore, unseenPerAgent } from '../shared/deliverablesStore';
import { NavGrid } from './scene/navGrid';
import { OfficeScene, type Projected } from './scene/OfficeScene';
import { ndcX } from './scene/screenPan';
import { SpotAllocator } from './scene/spots';
import { WhiteboardFx } from './scene/whiteboardFx';
import { OWNER_HOVER_ID, OwnerAvatarHost } from './avatar/OwnerAvatarHost';
import { roomStore, setCurrentRoomId } from '../shared/roomStores';
import { roomStyleStore, styleOfRoom } from '../shared/roomStyleStore';
import {
  reachableSpots,
  gridFor,
  standingSpots,
  withSideDoors,
  type SideDoorPlacement,
} from './scene/decorSlots';
import { classifyMove, entryPass, exitPass } from './scene/doorWalk';
import { RoomTrip } from './scene/roomTrip';
import { roomGrowth } from '@shared/roomStyle/levels';
import { V2_ITEMS } from '@shared/roomStyle/catalog';
import { verdictFor } from '@shared/roomStyle/placement';
import { aimAt, checkPlacement, fitNear, onRoomFurniture, toWorld, type Ray3 } from './scene/freePlace';
import { freeKindOf, type FreeAt } from '@shared/roomStyle/free';
import { OFFICE_ITEMS, itemOf, priceOf, variantOptions } from '@shared/roomStyle/shop';
import { PetHost } from './pet/PetHost';
import { OfficeProps, PROP_PREFIX } from './props/OfficeProps';
import { busiestDesk } from './pet/busiest';
import { emptyStyle, type RoomStyle } from '@shared/roomStyle/style';
import { activeTheme } from '@shared/roomStyle/themes';
import type { OffTrackAlert } from '@shared/offTrack';
import { OFF_TRACK_SHORT, alertOfAgent, alertOfHelper } from '@shared/offTrackView';
import { offTrackStore } from '../shared/offTrackStore';
import { bindSceneClock } from '../shared/sceneClockBinding';
import { MomentDirector } from './moments/MomentDirector';

const UTILITY_PREFIX = 'utility:';
/** Hover id of a side door (the pointer cursor shows; the tooltip says where it leads) */
const DOOR_PREFIX = 'door:';
const DESK_PROP_PREFIX = 'deskprop:';
const CHIP_LIFT = 0.45;
const _chipWorld = new Vector3();
const _chipAt: Projected = { x: 0, y: 0, visible: true };
const _jarWorld = new Vector3();
const _jarAt: Projected = { x: 0, y: 0, visible: true };
const _screenProbe = new Vector3();
const _screenOut: Projected = { x: 0, y: 0, visible: true };
const JAR_EDGE = 40;
// Furniture ids (Room.utility ids) that open a screen when clicked.
const CLICKABLE_UTILITIES: ReadonlySet<string> = new Set([
  'inbox',
  'review',
  'corkboard',
  'whiteboard',
  'bean-jar',
]);
/** How long a trigger-started run keeps its first agent at the whiteboard (the walk there */
const UNPIN_ERRAND_MS = 3800;
const DOOR_WALK_TIMEOUT_MS = 6000;
const DOOR_OPEN_WAIT_MS = 280;
// A noticed move (an agent whose room changed) is kept this long for the actor that walks it.
const MOVE_KEEP_MS = 12_000;
// The pretend tool that sends a character to the whiteboard (the planning walk, as for TodoWrite).
const UNPIN_TOOL = { toolUseId: 'workflow-unpin', tool: 'TodoWrite', kind: 'other' } as const;

export interface DecorTool {
  move(clientX: number, clientY: number): void;
  press(clientX: number, clientY: number): boolean;
  // the button of a `press` that was taken came up.
  release(clientX: number, clientY: number): void;
  abort(): void;
  // A click on the scene: true when the tool used it (nothing else in the scene then reacts).
  click(clientX: number, clientY: number): boolean;
  clickRoom(clientX: number, clientY: number): boolean;
  leave(): void;
  /** The pointer to show over the scene now ('' for the usual one) */
  cursor(): string;
}

export interface OfficeUiState {
  preview: VisualState | null;
  customRigs: ReadonlySet<string>;
  // The agents of this room that wait in the hallway (more than 16 characters
  hallway: readonly string[];
}

interface SeatPlace {
  tier: 'desk' | 'lounge';
  index: number;
}

/** A character gets up from a desk that is about to change hands */
const LEAVE_AWAY = 0.9;
const LEAVE_PATIENCE_MS = 3000;
// how long a desk takes to slide out toward the front (it slides in over DESK_SLIDE_SECONDS).
const DESK_OUT_SECONDS = 0.4;
const SEAT_RECHECK_MS = 1000;

export class OfficeController {
  readonly scene: OfficeScene;
  // The cards and alarm clocks pinned to the whiteboard on the wall (workflows, armed state, run
  // endings).
  readonly whiteboardFx: WhiteboardFx;
  // Agents sent to the whiteboard to unpin a card, and until when (performance.now()).
  private readonly errands = new Map<string, number>();
  onSelectAgent: ((agentId: string) => void) | null = null;

  private readonly actors = new Map<string, CharacterActor>();
  private readonly queues = new Map<string, PresentationQueue>();
  private readonly bubbles = new Map<string, ApprovalBubble>();
  private focusVeil: FocusVeil | null = null;
  private focusOn = false;
  private readonly focusHead = new Vector3();
  private readonly focusProjected: Projected = { x: 0, y: 0, visible: false };
  private readonly focusProjectedFeet: Projected = { x: 0, y: 0, visible: false };
  /** The speech caption over each character's head (shown while the narration line is spoken) */
  private readonly captions = new Map<string, CaptionBubble>();
  private unsubscribeCaptions: (() => void) | null = null;
  private readonly guardBubbles = new Map<string, GuardBubble>();
  // Collision ids already seen: a collision that is not in this set is new and makes its two agents
  // bump.
  private knownCollisions: Set<string> | null = null;
  private unsubscribeCollisions: (() => void) | null = null;
  onShiftSelectAgent: ((agentId: string) => void) | null = null;
  onUtilityClick: ((utilityId: string) => void) | null = null;
  onContextMenuAgent: ((agentId: string, x: number, y: number) => void) | null = null;
  private contextMenuListener: ((event: MouseEvent) => void) | null = null;
  private onDecorPiece: ((key: string, how: 'click' | 'menu') => void) | null = null;
  private host: HTMLElement | null = null;
  private readonly trays = new Map<string, DeskTray>();
  private readonly animator: HandoffAnimator;
  readonly owner: OwnerAvatarHost;
  readonly gags: GagDirector;
  // The lively office (office/lively/)
  readonly lively: ActivityDirector;
  readonly moments: MomentDirector;
  // Where the moments' soft sounds go (App.tsx wires the audio engine; null = silent).
  private momentSound: ((event: string, gain: number) => void) | null = null;
  // Gives agents their roster characters (random unused ones, saved) and makes actors wear them.
  private readonly director: CharacterDirector;
  readonly reactions: ReactionDirector;
  // Ember the fox: a guest of the room that naps on a desk. Never in the crowd; never read by an
  // agent.
  readonly pet: PetHost;
  readonly props: OfficeProps;
  private removeHover: (() => void) | null = null;
  private readonly vrmSettled = new Map<string, Promise<void>>();
  private unsubscribeHandoffs: (() => void) | null = null;
  private unsubscribeQueue: (() => void) | null = null;
  private readonly deskDocs = new Map<string, DeskDocMark>();
  private unsubscribeDeliverables: (() => void) | null = null;
  private unsubscribeOffTrack: (() => void) | null = null;
  private highlighted: string | null = null;
  private hoverTimer: number | null = null;
  private selectedId: string | null = null;
  private ringingId: string | null = null;
  private onCallId: string | null = null;
  private hoveredLabelId: string | null = null;
  // The character the pointer is on (for the model chip), or null.
  private pointerAgentId: string | null = null;
  private readonly modelChip: ModelChip;
  private readonly gainFx: GainFx;
  private readonly layerEl: HTMLElement;
  private unsubscribeBeans: (() => void)[] = [];
  private unsubscribeState: (() => void) | null = null;
  private houseShown = false;
  private dashboardShown = false;
  private readonly listeners = new Set<() => void>();
  private ui: OfficeUiState = { preview: null, customRigs: new Set(), hallway: [] };
  private unsubscribe: (() => void) | null = null;
  private readonly project = (
    world: Parameters<OfficeScene['project']>[0],
    out: Projected,
  ): void => {
    this.scene.project(world, out);
  };
  private unsubscribeRemovals: (() => void) | null = null;
  private unsubscribeLoaded: (() => void) | null = null;
  private crowd: Crowd;
  private spots: SpotAllocator;
  // ---- helpers with a desk of their own (shared/helperAgents.ts)
  private readonly helperStates = new Map<string, AgentState>();
  // The character each helper was given (kept for as long as the window runs, so a helper keeps its
  // face).
  private readonly helperChars = new Map<string, string>();
  private readonly helperLinger = new Map<string, { until: number; ok: boolean }>();
  private helperSignature = '';
  private helperCheckAt = 0;
  private unsubscribeStyle: (() => void) | null = null;
  private decorTool: DecorTool | null = null;
  private decorMove: ((event: PointerEvent) => void) | null = null;
  private readonly pickRay = new Raycaster();
  private readonly pickNdc = new Vector2();
  private decorLeave: (() => void) | null = null;
  private navGrid: NavGrid | null = null;
  // The room the adopted style belongs to, and whether a level up is waiting to show its new floor.
  private styleRoom: string | null | undefined = undefined;
  private revealPending = false;
  /** How the shown room is dressed (Room panel) */
  private roomStyle: RoomStyle = emptyStyle();
  private styleApplied: RoomStyle | null = null;
  private builtGrowth = '0:0';
  private layoutVersion = 0;
  private readonly layoutListeners = new Set<() => void>();
  readonly subscribeLayout = (listener: () => void): (() => void) => {
    this.layoutListeners.add(listener);
    return () => {
      this.layoutListeners.delete(listener);
    };
  };
  readonly getLayoutVersion = (): number => this.layoutVersion;
  // ---- who sits where (shared/seatPlan.ts): desks, the lounge and the hallway
  private readonly seatStates = new Map<string, SeatState>();
  private seatState: SeatState = emptySeatState();
  private seatRoom: string | undefined;
  private readonly activeAt = new Map<string, number>();
  private readonly seatClasses = new Map<string, SeatClass>();
  /** Where the plan wants each drawn agent, and where each actor is set up now */
  private readonly seatTarget = new Map<string, SeatPlace>();
  private readonly seatPlaced = new Map<string, SeatPlace>();
  private readonly placedSlots = new Map<string, DeskSlot>();
  private deskHolder: (string | null)[] = [];
  private readonly leaving = new Map<
    number,
    { id: string; seat: Placement; since: number; out: number }
  >();
  private readonly deskIn = new Map<string, number>();
  private readonly exiting = new Set<string>();
  private readonly drawnBefore = new Set<string>();
  /** Some agent could not take its place yet (its desk is still sliding out): look again next frame */
  private seatsPending = false;
  private pendingFrames = 0;
  private nextSeatCheck = 0;
  private layoutDesks = -1;
  /** The agent list changed since the last sync(); the next frame rebuilds the room */
  private dirty = false;
  private disposed = false;
  private reducedMotion = false;
  private unsubscribeSettings: (() => void) | null = null;
  private unsubscribeMedia: (() => void) | null = null;
  private roomView: {
    current: string | null;
    rooms: readonly Pick<Room, 'id' | 'folder' | 'name'>[];
  } = {
    current: null,
    rooms: [],
  };
  private builtDoorKey = '';
  private onDoorClick: ((roomId: string, side: DoorSide) => void) | null = null;
  setDoorHandler(handler: ((roomId: string, side: DoorSide) => void) | null): void {
    this.onDoorClick = handler;
  }
  // the chip that says "Go to <Project>" while the pointer is on a door.
  private readonly doorTip: ModelChip;
  private hoveredDoor: DoorSide | null = null;
  private readonly _doorWorld = new Vector3();
  private readonly _doorAt: Projected = { x: 0, y: 0, visible: true };
  private readonly trip: RoomTrip;
  // Which room each of my agents was last seen in (any room)
  private readonly agentRoom = new Map<string, string | null>();
  private readonly moves = new Map<
    string,
    { from: string | null; to: string | null; at: number }
  >();
  readonly swapProbe = { syncMs: 0, rebuildMs: 0, setLayoutMs: 0, styleMs: 0 };
  private readonly leavers = new Set<string>();
  private readonly doorHolds: Record<DoorSide, number> = { left: 0, right: 0 };
  private pendingIntro: string[] | null = null;
  // The "empty room" animation in progress (lights, desks sliding in, the crew walking in).
  private intro: { ids: string[]; startedAt: number | null; skipped: boolean } | null = null;
  private introDone: (() => void) | null = null;

  constructor(host: HTMLElement, labelLayer: HTMLElement) {
    this.host = host;
    // the sky follows the user's setting, and the very first launch opens at golden hour
    // (sceneClock.ts)
    bindSceneClock();
    this.scene = new OfficeScene(host, labelLayer, settingsStore.get('graphics.quality'));
    this.whiteboardFx = new WhiteboardFx(this.scene, host);
    this.modelChip = new ModelChip(labelLayer);
    this.doorTip = new ModelChip(labelLayer);
    this.doorTip.element.classList.add('door-tip');
    this.layerEl = labelLayer;
    this.trip = new RoomTrip({
      scene: this.scene,
      layer: labelLayer,
      rooms: () => this.roomView.rooms,
      currentRoom: () => this.roomView.current,
      swap: (roomId) => {
        setCurrentRoomId(roomId);
        this.swapRoomNow(roomId, roomStore.get());
      },
      reducedMotion: () => this.reducedMotion,
      roomReady: () => this.actorsReady(),
    });
    this.gainFx = new GainFx({
      layer: labelLayer,
      agentPoint: (id) => this.gainAnchor(id),
      jarPoint: () => this.jarAnchor(),
      onLand: () => this.scene.pulseBeanJar(),
      reducedMotion: () => this.reducedMotion,
    });
    const world = this.buildWorld(this.scene.layout);
    this.crowd = world.crowd;
    this.spots = world.spots;
    this.owner = new OwnerAvatarHost({
      scene: this.scene,
      actorOf: (id) => this.actors.get(id) ?? null,
      slotOf: (id) => this.slotOf(id),
      busyAgents: () =>
        agentStore
          .getAll()
          .filter((a) => a.busy)
          .map((a) => a.config.id),
    });
    this.animator = new HandoffAnimator({
      scene: this.scene.scene,
      actors: this.actors,
      carrierFor: (handoff) => this.owner.carrierFor(handoff),
      trays: this.trays,
      slotOf: (id) => this.slotOf(id),
      mail: () => this.mailSlot(),
      isBusy: (id) => agentStore.getAgent(id)?.busy ?? false,
      highFive: (carrierId, receiverId, commit) =>
        commit
          ? this.reactions.highFive(carrierId, receiverId)
          : this.reactions.canHighFive(carrierId, receiverId),
      arrived: (handoffId) => {
        void window.crew.handoffArrived(handoffId).catch((error) => {
          console.warn('[crew] handoffArrived failed', error);
        });
      },
    });
    this.gags = new GagDirector({
      scene: this.scene.scene,
      actors: this.actors,
      slotOf: (id) => this.slotOf(id),
      agent: (id) => agentStore.getAgent(id),
      reducedMotion: () => this.reducedMotion,
      focus: () => this.focusOn,
      officeBusy: () =>
        this.animator.describe().length > 0 ||
        this.owner.active ||
        !!this.intro ||
        !!this.pendingIntro,
      bubbleOpen: () => this.hoveredLabelId !== null,
    });
    this.lively = new ActivityDirector({
      actors: this.actors,
      slotOf: (id) => this.slotOf(id),
      agent: (id) => agentStore.getAgent(id),
      layout: () => this.scene.layout,
      grid: () => this.navGrid,
      spots: () => this.spots,
      reducedMotion: () => this.reducedMotion,
      focus: () => this.focusOn,
      watched: () => {
        const mode = this.scene.frameMode;
        if (mode === 'full' || mode === 'steady') return true;
        if (mode !== 'reduced') return false;
        for (const actor of this.actors.values()) if (isWorkingVisual(actor.visualNow)) return true;
        return false;
      },
      stageBusy: () => !!this.intro || !!this.pendingIntro || this.dirty,
      trafficBusy: () =>
        this.animator.describe().length > 0 ||
        this.owner.active ||
        this.trip.active ||
        this.scene.sideDoors.animating ||
        this.exiting.size > 0 ||
        this.leaving.size > 0,
      hour: () => this.scene.currentHour(),
      onScreen: (x, z) => this.onScreen(x, z),
    });
    this.moments = new MomentDirector({
      parent: this.scene.scene,
      actor: (id) => this.actors.get(id) ?? null,
      actors: () => this.actors.values(),
      door: () => this.scene.layout.door,
      reducedMotion: () => this.reducedMotion,
      focus: () => this.focusOn,
      stageBusy: () => !!this.intro || !!this.pendingIntro || this.trip.active,
      inIntro: (id) => !!this.intro?.ids.includes(id) || !!this.pendingIntro?.includes(id),
      sound: (event, gain) => this.momentSound?.(event, gain),
      nowMs: () => performance.now(),
    });
    // a helper's panel and tile show the face it would wear at a desk, even while it is a mini
    setHelperFaceFallback((helperId) => helperCharacterFor(helperId));
    this.director = new CharacterDirector(characterRegistry, {
      actor: (id) => this.actors.get(id) ?? null,
      agents: () => agentStore.getAll(),
      windowOnly: () => [...this.helperStates.values()],
      hasCustomRig: (id) => this.ui.customRigs.has(id),
      settled: (id) => this.vrmSettled.get(id) ?? Promise.resolve(),
      save: async (id, characterId, source) => {
        const result = await window.crew.setAgentCharacter(id, characterId, source);
        if (!result.ok) throw new Error(result.error);
      },
      now: () => performance.now(),
    });
    this.reactions = new ReactionDirector({
      actor: (id) => this.actors.get(id) ?? null,
      agent: (id) => agentStore.getAgent(id) ?? null,
      agents: () => agentStore.getAll(),
      reducedMotion: () => this.reducedMotion,
      focus: () => this.focusOn,
      nowMs: () => Date.now(),
      wake: () => this.scene.wake(),
      reviews: (listener) => {
        reviewStore.start();
        return reviewStore.subscribe(() => listener(reviewStore.get()));
      },
    });
    this.pet = new PetHost({
      scene: this.scene,
      deskGroup: (index) => this.scene.desks.get(this.deskHolder[index] ?? '')?.group ?? null,
      busiest: () => this.busiestDesk(),
      reducedMotion: () => this.reducedMotion,
    });
    this.props = new OfficeProps({
      scene: this.scene,
      layer: labelLayer,
      project: this.project,
      decorItem: (key) => this.roomStyle.decor[key]?.item ?? null,
      fetchCoffee: () => this.lively.tryRun('coffee'),
      reducedMotion: () => this.reducedMotion,
      wake: () => this.scene.wake(),
    });
    this.removeHover = installHover(
      this.scene.renderer.domElement,
      (x, y) =>
        this.agentAt(x, y) ??
        (this.owner.hit(x, y) ? OWNER_HOVER_ID : null) ??
        this.trafficLightAt(x, y) ??
        this.clickableUtilityAt(x, y) ??
        this.propAt(x, y) ??
        this.doorAt(x, y),
      (id) => this.hoverAgent(id),
    );
    this.scene.onFrame = (dt, now) => this.frame(dt, now);
    // A calm office (everyone idle, nothing moving) renders at a few fps; any activity wakes it up
    this.scene.isActive = () => this.isBusy();
    this.scene.onClick = (x, y, shiftKey) => {
      // the Room panel's Decorate tab
      if (this.decorTool?.click(x, y)) return;
      const id = this.agentAt(x, y);
      if (!id) {
        if (this.decorTool?.clickRoom(x, y)) return;
        const light = this.trafficLightAt(x, y);
        if (light) {
          openScreen('testOutput', { agentId: light.slice(DESK_PROP_PREFIX.length) });
          return;
        }
        const utility = this.clickableUtilityAt(x, y);
        if (utility) {
          this.onUtilityClick?.(utility.slice(UTILITY_PREFIX.length));
          return;
        }
        // the little things that answer a click
        const piece = this.decorTool ? null : this.decorPieceAt(x, y);
        const used = !this.decorTool && this.props.click(x, y);
        if (piece) this.onDecorPiece?.(piece, 'click');
        if (used || piece) return;
        const door = this.doorAt(x, y);
        if (door) {
          const side = door.slice(DOOR_PREFIX.length) as DoorSide;
          const next = neighbourOn(this.doorRow(), side);
          if (next) this.onDoorClick?.(next.id, side);
        }
        return;
      }
      this.actors.get(id)?.pulse();
      if (shiftKey) this.onShiftSelectAgent?.(id);
      else this.onSelectAgent?.(id);
    };
    // Right-click on a character: the app shows a small menu (Rename..., Change role..., Open
    // chat).
    this.contextMenuListener = (event: MouseEvent) => {
      const id = this.agentAt(event.clientX, event.clientY);
      if (!id) {
        // ... and on one of the user's own pieces: straight to editing it
        const piece = this.decorTool ? null : this.decorPieceAt(event.clientX, event.clientY);
        if (!piece || !this.onDecorPiece) return;
        event.preventDefault();
        this.onDecorPiece(piece, 'menu');
        return;
      }
      event.preventDefault();
      this.onContextMenuAgent?.(id, event.clientX, event.clientY);
    };
    host.addEventListener('contextmenu', this.contextMenuListener);
    this.scene.onDoubleClick = (x, y) => {
      const id = this.agentAt(x, y);
      const actor = id ? this.actors.get(id) : null;
      if (actor) this.scene.focusOn(actor.headWorld);
    };
  }

  start(): void {
    settingsStore.start();
    this.watchSettings();
    void EnvironmentKit.load()
      .catch((error: unknown) => {
        console.warn('[crew] could not load the environment kit; using placeholders', error);
        return EnvironmentKit.empty();
      })
      .then((kit) => {
        if (this.disposed) return;
        if (kit.missing.length > 0) console.warn('[crew] missing models:', kit.missing.join(', '));
        this.scene.setKit(kit);
        this.begin();
      });
  }

  private watchSettings(): void {
    let lastQuality = settingsStore.get('graphics.quality');
    const apply = (): void => {
      // Only a real change of the setting lifts the renderer's automatic quality step-down.
      const quality = settingsStore.get('graphics.quality');
      if (quality !== lastQuality) {
        lastQuality = quality;
        this.scene.setQuality(quality);
      }
      const mode = settingsStore.get('ui.reducedMotion');
      const os = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      this.setReducedMotion(mode === 'on' || (mode === 'system' && os));
    };
    apply();
    this.unsubscribeSettings = settingsStore.subscribeChanges(apply);
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    media?.addEventListener('change', apply);
    this.unsubscribeMedia = () => media?.removeEventListener('change', apply);
  }

  private setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    this.scene.reducedMotion = on;
    for (const actor of this.actors.values()) actor.reducedMotion = on;
    this.owner.setReducedMotion(on);
  }

  private begin(): void {
    agentStore.start();
    // the agents in the first snapshot (or already there when the office opened) were restored, not
    // hired
    this.unsubscribeLoaded = agentStore.onLoaded((ids) => this.moments.start(ids));
    this.watchBeans();
    this.sync();
    for (const agent of agentStore.getAll()) this.handleAgent(agent);
    this.unsubscribe = agentStore.subscribeEvents((agent, event) => {
      this.handleAgent(agent);
      if (event?.type === 'guard_block') this.showGuardBlock(agent.config.id, event.payload.reason);
    });
    // Two agents editing one file: the two characters bump once when the collision first appears
    collisionStore.start();
    this.unsubscribeCollisions = collisionStore.subscribe(() => this.onCollisions());
    this.unsubscribeRemovals = agentStore.subscribeRemovals((id) => {
      this.moments.noteRemoved(id);
      this.reactions.forget(id);
      this.lively.forget(id);
      this.dirty = true;
    });
    // How the room is dressed: the level widens the floor (a rebuild), the decor is swapped in
    // without one
    roomStyleStore.start();
    this.unsubscribeStyle = roomStyleStore.subscribe(() => {
      if (this.disposed) return;
      this.dirty = true; // sync() adopts the new style
      this.scene.wake();
    });
    // Handoffs: main broadcasts the whole list on every change; the animator plays the new ones
    handoffStore.start();
    this.animator.handleHandoffs(handoffStore.getAll());
    this.unsubscribeHandoffs = handoffStore.subscribeChanges((list) => {
      if (this.disposed) return;
      this.scene.wake();
      this.animator.handleHandoffs(list);
    });
    // The message queue: how many messages wait for each agent shows as a badge on its desk.
    queueStore.start();
    this.unsubscribeQueue = queueStore.subscribe(() => this.applyQueued());
    // Deliverables: a page mark over the desk of an agent that made something the user has not
    // looked at yet
    deliverablesStore.start();
    this.unsubscribeDeliverables = deliverablesStore.subscribe(() => this.applyDeliverableMarks());
    // Off track: an agent that looks stuck gets a small amber "?" and a few words on its label
    // (read only).
    offTrackStore.start();
    this.unsubscribeOffTrack = offTrackStore.subscribe(() => this.scene.wake());
    // Narration captions: the speech code says who is talking, the bubble follows that head.
    this.unsubscribeCaptions = subscribeCaptions((agentId, caption) => {
      this.captions.get(agentId)?.setCaption(caption);
    });
    // the desk-mode strip being on screen drops the office to the reduced frame rate.
    void window.crew
      .getState()
      .then((state) => this.applyState(state))
      .catch(() => undefined);
    this.unsubscribeState = window.crew.onStateChanged((state) => this.applyState(state));
    this.owner.start();
    this.scene.start();
    void this.director.start();
    exposeDebugHandle(this, characterRegistry);
  }

  // The desk badges say how many messages are queued for each agent (read only; the queue lives in
  // main)
  private applyQueued(): void {
    if (this.disposed) return;
    const agents = queueStore.get().agents;
    for (const [id, tray] of this.trays) {
      tray.setQueued(waitingCount(agents.find((a) => a.agentId === id) ?? null));
    }
    this.scene.wake();
  }

  private applyDeliverableMarks(): void {
    if (this.disposed) return;
    const unseen = unseenPerAgent();
    for (const [id, mark] of this.deskDocs) mark.setCount(unseen.get(id) ?? 0);
    this.scene.wake();
  }

  // A guard rule stopped something this agent tried: the bubble over its head says so for a few
  // seconds
  private showGuardBlock(agentId: string, reason: string): void {
    this.guardBubbles.get(agentId)?.stepIn(reason);
    this.scene.wake();
  }

  /** The collision list changed: the two characters of every NEW collision bump toward each other */
  private onCollisions(): void {
    if (this.disposed) return;
    const state = collisionStore.get();
    const previous = this.knownCollisions;
    this.knownCollisions = collisionIds(state.collisions);
    if (previous === null) return;
    for (const collision of newCollisions(previous, state.collisions)) {
      const [a, b] = collision.agents.map((id) => this.actors.get(id));
      if (!a || !b) continue;
      const posA = new Vector3();
      const posB = new Vector3();
      const at = { x: 0, z: 0, yaw: 0 };
      a.floor(at);
      posA.set(at.x, 0, at.z);
      b.floor(at);
      posB.set(at.x, 0, at.z);
      a.bump(posB);
      b.bump(posA);
    }
    this.scene.wake();
  }

  private windowClosed = false;

  private applyState(state: AppState): void {
    // buddies the user hid for an hour are not on screen
    this.scene.setOverlayVisible(deskShowing(state));
    this.scene.setWindowHidden(state.officeHidden);
    this.windowClosed = state.officeClosed ?? false;
    this.houseShown = state.viewMode === 'house';
    this.syncPaused();
  }

  setDashboardShown(shown: boolean): void {
    this.dashboardShown = shown;
    this.syncPaused();
  }

  // The office is paused while either Crew House or the Dashboard covers it.
  private syncPaused(): void {
    this.scene.setPaused(this.houseShown || this.dashboardShown);
  }

  // The caption currently shown over an agent's head ('' when none). For automated checks.
  captionOf(agentId: string): string {
    return this.captions.get(agentId)?.text ?? '';
  }

  setFocusMode(on: boolean): void {
    if (on === this.focusOn) return;
    this.focusOn = on;
    this.focusVeil ??= new FocusVeil(this.scene.labelLayer);
    this.focusVeil.setActive(on);
    if (!on) for (const actor of this.actors.values()) actor.label.element.dataset.dim = 'false';
    else this.updateFocus();
    this.scene.wake();
  }

  private updateFocus(): void {
    const veil = this.focusVeil;
    if (!veil) return;
    const spots: Spot[] = [];
    for (const [id, actor] of this.actors) {
      const agent = agentStore.getAgent(id);
      const needs = agent !== undefined && attentionOf(agent) !== null;
      actor.label.element.dataset.dim = needs ? 'false' : 'true';
      if (!needs) continue;
      this.focusHead.copy(actor.headWorld);
      this.scene.project(this.focusHead, this.focusProjected);
      this.focusHead.y = 0;
      this.scene.project(this.focusHead, this.focusProjectedFeet);
      spots.push(spotAround(this.focusProjected, this.focusProjectedFeet));
    }
    veil.setSpots(spots);
  }

  setCalls(ringingId: string | null, onCallId: string | null): void {
    this.ringingId = ringingId;
    this.onCallId = onCallId;
    for (const [id, actor] of this.actors) {
      actor.setRinging(id === ringingId);
      actor.setOnCall(id === onCallId);
    }
    this.scene.wake();
  }

  setSelected(agentId: string | null): void {
    this.selectedId = agentId;
    for (const [id, actor] of this.actors) actor.setSelected(id === agentId);
    this.scene.wake();
  }

  private hoverAgent(agentId: string | null): void {
    this.hoverDoor(agentId !== null && agentId.startsWith(DOOR_PREFIX) ? agentId : null);
    this.owner.setHover(agentId === OWNER_HOVER_ID);
    this.props.setHover(agentId !== null && agentId.startsWith(PROP_PREFIX) ? agentId : null);
    for (const [id, actor] of this.actors) actor.setHover(id === agentId);
    this.pointerAgentId = agentId !== null && this.actors.has(agentId) ? agentId : null;
    this.syncModelChip();
    if (agentId) this.scene.wake();
  }

  /** The model chip shows for the hovered character when its model is known */
  private syncModelChip(): void {
    const id = this.pointerAgentId;
    const model = id ? (agentStore.getAgent(id)?.model ?? null) : null;
    this.modelChip.setText(modelChipText(model, shortModel));
    this.modelChip.setHovered(id !== null);
  }

  private trafficLightAt(clientX: number, clientY: number): string | null {
    const targets = [...this.scene.desks.values()].flatMap((d) => d.info.pickTargets);
    const hit = this.scene.pick(clientX, clientY, targets);
    const id = hit?.userData.agentId;
    return typeof id === 'string' ? `${DESK_PROP_PREFIX}${id}` : null;
  }

  private watchBeans(): void {
    beansStore.start();
    let lastBeans = -1;
    const follow = (): void => {
      const state = beansStore.getSnapshot();
      if (!state.ready || state.wallet.beans === lastBeans) return;
      lastBeans = state.wallet.beans;
      this.scene.setBeanFill(jarFill(state.wallet.beans));
    };
    follow();
    this.unsubscribeBeans = [
      beansStore.subscribe(follow),
      beansStore.subscribeArrivals((plan) => {
        // A paused (the house shows) or hidden office draws nothing: nobody would see it, and the
        // beans would pile up.
        if (this.scene.isPaused || this.scene.isWindowHidden || this.scene.inDeskMode) return;
        this.gainFx.arrive(plan, performance.now());
        this.scene.wake();
      }),
    ];
  }

  // Where an agent's name label is (label-layer px) for the floating number, or null off screen.
  private gainAnchor(agentId: string): { x: number; y: number } | null {
    const actor = this.actors.get(agentId);
    if (!actor) return null;
    const p = actor.labelPoint;
    const w = this.scene.viewWidth;
    const h = this.scene.viewHeight;
    if (!(p.x >= -20 && p.x <= w + 20 && p.y >= -20 && p.y <= h + 20)) return null;
    return { x: Math.min(w - 24, Math.max(24, p.x)), y: Math.max(40, p.y) };
  }

  private jarAnchor(): { x: number; y: number } | null {
    const w = this.scene.viewWidth;
    const h = this.scene.viewHeight;
    const hasJar = this.scene.beanJarMouth(_jarWorld);
    if (hasJar) {
      this.project(_jarWorld, _jarAt);
      const inView =
        _jarAt.visible &&
        _jarAt.x > JAR_EDGE &&
        _jarAt.x < w - JAR_EDGE &&
        _jarAt.y > JAR_EDGE &&
        _jarAt.y < h - JAR_EDGE;
      if (inView) return { x: _jarAt.x, y: _jarAt.y };
    }
    const chip = this.chipAnchor();
    if (chip) return chip;
    if (!hasJar) return null;
    return {
      x: Math.min(w - 12, Math.max(12, _jarAt.x)),
      y: Math.min(h - 12, Math.max(12, _jarAt.y)),
    };
  }

  private chipAnchor(): { x: number; y: number } | null {
    const icon = document.querySelector('.wallet-chip[data-variant="toolbar"] .icon');
    const layer = this.layerEl;
    if (!icon || !layer) return null;
    const r = icon.getBoundingClientRect();
    const l = layer.getBoundingClientRect();
    if (r.width === 0) return null;
    return { x: r.left - l.left + r.width / 2, y: r.top - l.top + r.height / 2 };
  }

  private isBusy(): boolean {
    if (this.gainFx.active || this.scene.beanJarGlowing) return true;
    if (this.trip.active || this.scene.sideDoors.animating) return true;
    if (this.dirty || this.intro || this.pendingIntro || this.animator.describe().length > 0)
      return true;
    // (what the lively office makes a character do does not count
    for (const actor of this.actors.values()) if (actor.activeForFrameRate) return true;
    if (this.owner.active || this.gags.active || this.props.animating || this.moments.active)
      return true;
    for (const tray of this.trays.values()) if (tray.animating) return true;
    for (const desk of this.scene.desks.values())
      if (desk.info.animating || desk.cues.animating) return true;
    return this.whiteboardFx.animating;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getUiState = (): OfficeUiState => this.ui;

  private setUi(patch: Partial<OfficeUiState>): void {
    this.ui = { ...this.ui, ...patch };
    for (const l of this.listeners) l();
  }

  get fps(): number {
    return this.scene.fps;
  }

  private buildWorld(layout: OfficeLayout): { crowd: Crowd; spots: SpotAllocator } {
    const grid = new NavGrid({
      width: layout.width,
      depth: layout.depth,
      obstacles: layout.obstacles,
    });
    this.navGrid = grid;
    return { crowd: new Crowd(grid), spots: new SpotAllocator(layout, grid) };
  }

  private sync(): void {
    if (this.disposed) return;
    this.noteMoves();
    this.startDoorExits();
    const inRoom = agentsInRoom(agentStore.getAll(), this.roomView.rooms, this.roomView.current);
    for (const id of this.leavers) {
      const agent = this.agentById(id);
      if (agent && !inRoom.includes(agent)) inRoom.push(agent);
    }
    inRoom.push(...this.promoteHelpers(inRoom));
    const key = this.roomView.current ?? '';
    // more floor (a level up) is a new room plan: rebuild it whole, like a first look
    if (this.adoptStyle()) this.layoutDesks = -1;
    // a neighbour appeared or went (a project was added or removed): the wall needs a door, or does
    // not
    const labels = doorLabels(this.doorRow());
    if (doorKey(labels) !== this.builtDoorKey) this.layoutDesks = -1;
    this.scene.setDoorLabels(labels);
    if (key !== this.seatRoom) {
      // another room: whatever moment was playing belonged to the old one (a departure ghost, a
      // hire unpacking)
      this.moments.roomChanged();
      if (this.seatRoom !== undefined) this.seatStates.set(this.seatRoom, this.seatState);
      this.seatState = this.seatStates.get(key) ?? emptySeatState();
      this.seatRoom = key;
      this.layoutDesks = -1; // another room: rebuild it whole, like a first look
    }
    const plan = planSeats(
      this.seatState,
      inRoom.map((a) => this.seatAgentOf(a)),
      Date.now(),
    );
    this.seatState = plan.state;
    this.seatStates.set(key, plan.state);
    const hallway = plan.state.hallway;
    if (
      hallway.length !== this.ui.hallway.length ||
      hallway.some((id, i) => id !== this.ui.hallway[i])
    ) {
      this.setUi({ hallway: [...hallway] });
    }

    this.seatTarget.clear();
    plan.state.desks.forEach((id, index) => this.seatTarget.set(id, { tier: 'desk', index }));
    plan.state.lounge.forEach((id, index) => {
      if (id !== null) this.seatTarget.set(id, { tier: 'lounge', index });
    });
    const tRebuild = performance.now();
    if (plan.state.desks.length !== this.layoutDesks) this.rebuildRoom(plan.state.desks, inRoom);
    else this.reconcileSeats(inRoom);
    // departure ghosts walk in the crowd of the room as it is now; a new hire's desk is packed
    // before anyone sees it
    this.moments.attach(this.crowd, this.spots);
    const tStyle = performance.now();
    this.swapProbe.rebuildMs = tStyle - tRebuild;
    this.applyStyle();
    this.swapProbe.styleMs = performance.now() - tStyle;
    this.startPendingIntro();
  }

  private adoptStyle(): boolean {
    const before = this.roomStyle;
    const room = this.roomView.current;
    this.roomStyle = styleOfRoom(roomStyleStore.getSnapshot(), room);
    const g = roomGrowth(this.roomStyle.level);
    const grew = `${g.x}:${g.z}` !== this.builtGrowth;
    // the same room went up a level that gave it floor: show the new floor once it is built
    if (grew && room === this.styleRoom && this.roomStyle.level > before.level)
      this.revealPending = true;
    this.styleRoom = room;
    return grew;
  }

  setDecorTool(tool: DecorTool | null): void {
    const el = this.scene.renderer.domElement;
    if (this.decorMove) el.removeEventListener('pointermove', this.decorMove);
    if (this.decorLeave) el.removeEventListener('pointerleave', this.decorLeave);
    this.decorDrag?.abort();
    this.decorDrag = null;
    this.decorMove = this.decorLeave = null;
    this.decorTool = tool;
    this.showDecorCursor('');
    if (!tool) return;
    this.decorMove = (event) => {
      tool.move(event.clientX, event.clientY);
      this.showDecorCursor(tool.cursor());
    };
    this.decorLeave = () => tool.leave();
    el.addEventListener('pointermove', this.decorMove);
    el.addEventListener('pointerleave', this.decorLeave);
    let held: number | null = null;
    // The press is heard before the camera's own listener on the same canvas (capture)
    const down = (event: PointerEvent): void => {
      if (event.button !== 0 || held !== null || !tool.press(event.clientX, event.clientY)) return;
      held = event.pointerId;
      this.scene.setPanEnabled(false);
      // (the drag goes on over the panels, and is heard when it ends there)
      el.setPointerCapture(event.pointerId);
    };
    const letGo = (event: PointerEvent): void => {
      if (event.pointerId !== held) return;
      held = null;
      this.scene.setPanEnabled(true);
      if (event.type === 'pointerup') tool.release(event.clientX, event.clientY);
      else tool.abort();
      this.showDecorCursor(tool.cursor());
    };
    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointerup', letGo, true);
    el.addEventListener('pointercancel', letGo, true);
    this.decorDrag = {
      abort: () => {
        el.removeEventListener('pointerdown', down, true);
        el.removeEventListener('pointerup', letGo, true);
        el.removeEventListener('pointercancel', letGo, true);
        if (held !== null) this.scene.setPanEnabled(true);
        held = null;
      },
    };
  }

  /** hear a click or a right-click on one of the user's pieces while nothing is being edited */
  listenDecorPiece(listener: (key: string, how: 'click' | 'menu') => void): () => void {
    this.onDecorPiece = listener;
    return () => {
      if (this.onDecorPiece === listener) this.onDecorPiece = null;
    };
  }

  private showDecorCursor(cursor: string): void {
    if (cursor === this.decorCursor) return;
    this.decorCursor = cursor;
    this.scene.renderer.domElement.style.cursor = cursor;
  }
  private decorCursor = '';
  private decorDrag: { abort(): void } | null = null;

  decorRay(clientX: number, clientY: number): Ray3 {
    const rect = this.scene.renderer.domElement.getBoundingClientRect();
    this.pickNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    );
    this.pickRay.setFromCamera(this.pickNdc, this.scene.camera);
    const { origin, direction } = this.pickRay.ray;
    return {
      ox: origin.x,
      oy: origin.y,
      oz: origin.z,
      dx: direction.x,
      dy: direction.y,
      dz: direction.z,
    };
  }

  decorPieceAt(clientX: number, clientY: number): string | null {
    const rect = this.scene.renderer.domElement.getBoundingClientRect();
    this.pickNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    );
    this.pickRay.setFromCamera(this.pickNdc, this.scene.camera);
    return this.scene.decor.pickPlaced(this.pickRay);
  }

  decorViewScale(): number {
    return this.scene.viewScale();
  }

  shopDebug(): {
    id: string;
    v2: boolean;
    name: string;
    category: string;
    kinds: string[];
    role: string;
    minLevel: number;
    price: number;
    variants: (string | null)[];
  }[] {
    const added = new Set(V2_ITEMS.map((i) => i.id));
    return OFFICE_ITEMS.filter((i) => !i.retired).map((i) => ({
      id: i.id,
      v2: added.has(i.id),
      name: i.name,
      category: i.category,
      kinds: [...i.kinds],
      role: i.role,
      minLevel: i.minLevel,
      price: i.price,
      variants: variantOptions(i).map((v) => v.id),
    }));
  }

  /** Debug hook: may this piece go in that spot of the shown room now, and if not, why? */
  shopVerdict(slot: string, item: string, variant: string | null): { ok: boolean; text: string } {
    const v = verdictFor(this.roomStyle, slot, item, variant);
    return { ok: v.ok, text: v.text };
  }

  freeSpots(itemId: string, step = 0.5): FreeAt[] {
    const item = itemOf(itemId);
    const decor = this.scene.decor;
    const world = decor.world;
    const arr = decor.arrangement;
    if (!item || !world || !arr) return [];
    const shell = decor.wallShell();
    const out: FreeAt[] = [];
    const seen = new Set<string>();
    const above = (x: number, y: number, z: number): Ray3 => ({
      ox: x,
      oy: y + 5,
      oz: z,
      dx: 0,
      dy: -1,
      dz: 0,
    });
    const take = (ray: Ray3): void => {
      const r = aimAt(world, arr, item, ray, 0);
      if (!('aim' in r)) return;
      const key = JSON.stringify(r.aim.at);
      if (seen.has(key) || !checkPlacement(world, arr, item, r.aim.at, { shell }).ok) return;
      seen.add(key);
      out.push(r.aim.at);
    };
    const kind = freeKindOf(item);
    if (kind === 'floor') {
      for (let x = 0.2; x < world.width; x += step)
        for (let z = 0.2; z < world.depth; z += step) take(above(x, 0, z));
    } else if (kind === 'wall') {
      for (let a = 0.4; a < Math.max(world.width, world.depth); a += step)
        for (const y of [1.3, 1.7, 2.1]) {
          if (a < world.width) take({ ox: a + 0, oy: y + 0.001, oz: 6, dx: 0, dy: 0, dz: -1 });
          if (a < world.depth) take({ ox: 6, oy: y + 0.001, oz: a, dx: -1, dy: 0, dz: 0 });
        }
    } else {
      for (const s of [...world.surfaces, ...arr.tops.values()])
        for (let lx = -s.hw; lx <= s.hw; lx += 0.1)
          for (let lz = -s.hd; lz <= s.hd; lz += 0.1) {
            const w = toWorld(s, lx, lz);
            take(above(w.x, s.y, w.z));
          }
    }
    return out;
  }

  // debug hook for the capture scripts
  freeNear(itemId: string, at: FreeAt, radius = 0.8): FreeAt | null {
    const item = itemOf(itemId);
    const decor = this.scene.decor;
    const world = decor.world;
    const arr = decor.arrangement;
    if (!item || !world || !arr) return null;
    return fitNear(world, arr, item, at, radius, { shell: decor.wallShell() });
  }

  freeAudit(): { shown: number; hidden: number; lost: number } {
    const decor = this.scene.decor;
    const world = decor.world;
    if (!world) return { shown: 0, hidden: 0, lost: 0 };
    const layout = this.scene.layout;
    const after = reachableSpots(
      gridFor(layout, decor.floorRects()),
      layout,
      standingSpots(layout),
    );
    return {
      shown: decor.stats().items,
      hidden: decor.hidden.length,
      lost: world.baseline.filter((was, i) => was && !after[i]).length,
    };
  }

  /** Is the pointer on furniture that came with the room (it is not the user's to move)? */
  roomFurnitureAt(clientX: number, clientY: number): boolean {
    const world = this.scene.decor.world;
    return world !== null && onRoomFurniture(world, this.decorRay(clientX, clientY));
  }

  screenOf(x: number, y: number, z: number): { x: number; y: number } {
    const rect = this.scene.renderer.domElement.getBoundingClientRect();
    const at: Projected = { x: 0, y: 0, visible: true };
    this.scene.project(new Vector3(x, y, z), at);
    return { x: at.x + rect.left, y: at.y + rect.top };
  }

  shopPrice(item: string, variant: string | null): number {
    const i = itemOf(item);
    return i ? priceOf(i, variant) : 0;
  }

  /** Give the scene's decor the room's style when it changed. Builds only the items that changed. */
  private applyStyle(): void {
    // the gold nameplate (Level 10) carries the room's name, which can change without the style
    // changing
    this.scene.extras.setRoomName(
      roomStore.get().find((r) => r.id === this.roomView.current)?.name ?? '',
    );
    if (this.styleApplied === this.roomStyle) return;
    this.styleApplied = this.roomStyle;
    // the room wears the theme of its level (or the one the user picked): a swap of colours and
    // textures, no rebuild
    this.scene.setTheme(activeTheme(this.roomStyle));
    this.scene.decor.apply(this.roomStyle.decor, this.roomStyle.level);
    // A piece on the floor is something to walk around
    this.navGrid?.setObstacles([...this.scene.layout.obstacles, ...this.scene.decor.floorRects()]);
    this.scene.extras.apply({
      level: this.roomStyle.level,
      view: this.roomStyle.view,
      mood: this.roomStyle.mood,
    });
  }


  private continuesNote(id: string): string | null {
    const view = queueStore.get().agents.find((a) => a.agentId === id);
    const at = view ? limitContinueAt(view.items) : null;
    return at === null ? null : limitContinuesNote(at, Date.now());
  }

  private offTrackFor(id: string): OffTrackAlert | null {
    const alerts = offTrackStore.get();
    if (alerts.length === 0) return null;
    const helper = this.agentById(id)?.config.helper;
    if (helper) return alertOfHelper(alerts, helper.leadId, helper.helperId);
    return (
      alertOfAgent(alerts, id) ??
      alerts.find(
        (a) =>
          a.agentId === id &&
          a.helperId !== undefined &&
          !this.helperStates.has(helperKey(a.agentId, a.helperId)),
      ) ??
      null
    );
  }

  private agentById(id: string): AgentState | undefined {
    return agentStore.getAgent(id) ?? this.helperStates.get(id);
  }

  private promoteHelpers(inRoom: readonly AgentState[]): AgentState[] {
    const now = Date.now();
    const leads = inRoom.filter((a) => !isHelperAgent(a));
    const byLead = new Map(leads.map((l) => [l.config.id, l]));
    // the ones that just finished keep their place while they linger
    const lingering: AgentState[] = [];
    for (const key of new Set([...this.helperStates.keys(), ...this.helperLinger.keys()])) {
      const parsed = parseHelperKey(key);
      const lead = parsed ? byLead.get(parsed.leadId) : undefined;
      if (!parsed || !lead) {
        this.helperLinger.delete(key);
        continue;
      }
      if (lead.subagents.some((s) => s.id === parsed.helperId)) continue; // still running
      const ended = lead.finishedSubagents?.find((s) => s.id === parsed.helperId);
      let linger = this.helperLinger.get(key);
      if (!linger && ended && this.helperStates.has(key)) {
        linger = { until: now + PROMOTED_LINGER_MS, ok: ended.ok };
        this.helperLinger.set(key, linger);
      }
      if (!linger || !ended || linger.until <= now) {
        this.helperLinger.delete(key);
        continue;
      }
      const character = this.helperChars.get(key);
      if (character && !lingering.some((s) => s.config.id === key)) {
        lingering.push(helperAgentState(lead, ended, character, { ok: linger.ok }));
      }
    }
    const capacity = Math.max(0, MAX_RENDERED_PER_ROOM - inRoom.length - lingering.length);
    const picked = pickPromoted(
      promotionCandidates(leads, now),
      capacity,
      new Set(this.helperStates.keys()),
    );
    // faces: stable per helper, and the first one nobody in the room wears
    const used = new Map<string, number>();
    const wear = (id: string | null | undefined) => {
      if (id) used.set(id, (used.get(id) ?? 0) + 1);
    };
    wear(ownerAvatarId(settingsStore.get('owner.avatar')));
    for (const a of inRoom) wear(a.config.characterId);
    for (const s of lingering) wear(s.config.characterId);
    const pool = helperPool();
    const states: AgentState[] = [...lingering];
    for (const key of picked) {
      const parsed = parseHelperKey(key);
      const lead = parsed ? byLead.get(parsed.leadId) : undefined;
      const info = lead?.subagents.find((s) => s.id === parsed?.helperId);
      if (!parsed || !lead || !info) continue;
      let character = this.helperChars.get(key);
      if (!character || !characterRegistry.get(character)) {
        character = helperCharacterFor(parsed.helperId, used, pool) ?? undefined;
        if (!character) continue; // the roster has not loaded: try again on the next pass
        this.helperChars.set(key, character);
      }
      wear(character);
      setHelperLook(key, character);
      states.push(helperAgentState(lead, info, character));
    }
    const keep = new Set(states.map((s) => s.config.id));
    const before = [...this.helperStates.keys()].join('|');
    for (const key of [...this.helperStates.keys()]) {
      if (keep.has(key)) continue;
      this.helperStates.delete(key);
      this.reactions.forget(key);
      this.lively.forget(key);
    }
    for (const s of states) this.helperStates.set(s.config.id, s);
    this.helperSignature = this.helperSignatureOf(leads, now);
    if ([...this.helperStates.keys()].join('|') !== before) {
      // a helper got (or gave up) its own desk: its mini goes (or comes back)
      for (const lead of leads) {
        const actor = this.actors.get(lead.config.id);
        if (actor) this.syncMinis(actor, lead);
      }
    }
    return states;
  }

  private helperSignatureOf(leads: readonly AgentState[], now: number): string {
    const parts: string[] = [];
    for (const c of promotionCandidates(leads, now)) parts.push(c.key);
    for (const [key, l] of this.helperLinger) parts.push(`${key}~${l.until > now ? 1 : 0}`);
    return parts.join('|');
  }

  private followHelpers(lead: AgentState): void {
    if (isHelperAgent(lead)) return;
    for (const [key, state] of this.helperStates) {
      const parsed = parseHelperKey(key);
      if (!parsed || parsed.leadId !== lead.config.id) continue;
      const info = lead.subagents.find((s) => s.id === parsed.helperId);
      if (!info) {
        this.dirty = true; // it finished: linger, then leave
        continue;
      }
      if (this.helperLinger.has(key)) continue;
      const next = helperAgentState(lead, info, state.config.characterId ?? '');
      this.helperStates.set(key, next);
      this.handleAgent(next);
    }
    if (
      lead.subagents.some(
        (s) =>
          isLongRunning(s, Date.now()) && !this.helperStates.has(helperKey(lead.config.id, s.id)),
      )
    ) {
      this.dirty = true;
    }
  }

  private checkHelpers(now: number): void {
    if (now < this.helperCheckAt) return;
    this.helperCheckAt = now + 2000;
    const inRoom = agentsInRoom(agentStore.getAll(), this.roomView.rooms, this.roomView.current);
    if (this.helperSignatureOf(inRoom, Date.now()) !== this.helperSignature) this.dirty = true;
  }

  private seatAgentOf(agent: AgentState): SeatAgent {
    const id = agent.config.id;
    return {
      id,
      cls: this.seatClassFor(agent),
      lastActive: this.activeAt.get(id) ?? 0,
    };
  }

  private seatClassFor(agent: AgentState): SeatClass {
    // A helper never needs the user itself (its lead asks): working, or the lowest rank.
    if (isHelperAgent(agent)) return isWorkingVisual(agent.visual) ? 'working' : 'terminal';
    return seatClassOf({
      needsYou: attentionOf(agent) !== null,
      working: isWorkingVisual(agent.visual),
      external: isExternalAgent(agent),
    });
  }

  private rebuildRoom(deskIds: readonly string[], inRoom: readonly AgentState[]): void {
    // The room is about to change: end every handoff run first (nobody keeps a stale crowd)
    this.animator.interrupt();
    this.gags.abort();
    this.lively.reset(); // every trip is over: the new room plan seats everybody
    this.props.reset();
    for (const id of [...this.actors.keys()]) if (!this.seatTarget.has(id)) this.removeActor(id);
    this.exiting.clear();
    this.leaving.clear();
    this.deskIn.clear();
    this.seatsPending = false;

    const grow = roomGrowth(this.roomStyle.level);
    this.builtGrowth = `${grow.x}:${grow.z}`;
    const row = this.doorRow();
    const sides = (['left', 'right'] as const).filter((side) => neighbourOn(row, side) !== null);
    this.builtDoorKey = doorKey(doorLabels(row));
    const layout = withSideDoors(
      layoutOffice(deskIds.length, { grow, doorBay: row.right !== null }),
      sides,
    );
    const lounged = [...this.seatTarget.entries()]
      .filter(([, place]) => place.tier === 'lounge')
      .map(([id]) => id);
    const t0 = performance.now();
    this.scene.setLayout(layout, deskIds, lounged);
    this.swapProbe.setLayoutMs = performance.now() - t0;
    this.styleApplied = null;
    this.layoutVersion++;
    for (const listener of [...this.layoutListeners]) listener();
    const world = this.buildWorld(layout);
    this.crowd = world.crowd;
    this.spots = world.spots;
    this.layoutDesks = deskIds.length;
    this.deskHolder = layout.slots.map((_, i) => deskIds[i] ?? null);
    this.owner.attach(layout, world.crowd);
    this.pet.attach(layout, this.navGrid!, world.crowd);
    this.seatPlaced.clear();
    this.placedSlots.clear();

    const byId = new Map(inRoom.map((a) => [a.config.id, a]));
    for (const [id, place] of this.seatTarget) {
      const agent = byId.get(id);
      const slot = this.slotAt(layout, place);
      if (!agent || !slot) continue;
      const env: MovementEnv = { layout, crowd: world.crowd, spots: world.spots, slot };
      const existing = this.actors.get(id);
      if (existing) existing.setEnv(env);
      else {
        this.createActor(agent, env);
        this.prepareDoorEntrance(id);
      }
      this.seatPlaced.set(id, place);
      this.placedSlots.set(id, slot);
    }
    this.scene.refreshLamps();
    if (this.revealPending) {
      this.revealPending = false;
      this.scene.revealFloor();
    }
  }

  // The slot of a place in this layout: a desk's, or a lounge place dressed as one.
  private slotAt(layout: OfficeLayout, place: SeatPlace): DeskSlot | null {
    if (place.tier === 'desk') return layout.slots[place.index] ?? null;
    const spot = layout.lounge[place.index];
    return spot ? loungeSlot(spot) : null;
  }

  private envFor(slot: DeskSlot): MovementEnv {
    return { layout: this.scene.layout, crowd: this.crowd, spots: this.spots, slot };
  }

  private reconcileSeats(inRoom: readonly AgentState[]): void {
    const byId = new Map(inRoom.map((a) => [a.config.id, a]));
    const layout = this.scene.layout;
    this.seatsPending = false;
    // Out: an agent that left the room, or went to the hallway
    for (const id of [...this.actors.keys()]) {
      if (this.seatTarget.has(id)) {
        if (this.exiting.delete(id)) {
          // wanted back before it reached the door: it walks back to its seat, and its desk stays
          this.returnToDesk(id);
          const at = this.deskHolder.indexOf(id);
          const slot = at >= 0 ? layout.slots[at] : undefined;
          if (at >= 0 && slot && this.leaving.get(at)?.id === id) {
            this.leaving.delete(at);
            this.scene.deskFor(id).group.position.z = slot.transform.z;
          }
        }
        continue;
      }
      if (byId.has(id)) this.beginExit(id);
      else this.dropActor(id);
    }
    // Lounge places first: they free desks (the one who gets up leaves before its desk goes)..
    for (const [id, want] of this.seatTarget) {
      const agent = byId.get(id);
      if (agent && want.tier === 'lounge') this.seatAt(agent, want);
    }
    // ...then desks
    for (const [id, want] of this.seatTarget) {
      const agent = byId.get(id);
      if (agent && want.tier === 'desk') this.seatAt(agent, want);
    }
  }

  private seatAt(agent: AgentState, want: SeatPlace): void {
    const id = agent.config.id;
    const have = this.seatPlaced.get(id);
    const actor = this.actors.get(id);
    if (actor && have && have.tier === want.tier && have.index === want.index) return;
    const layout = this.scene.layout;
    const slot = this.slotAt(layout, want);
    if (!slot) return;

    if (want.tier === 'desk') {
      const holder = this.deskHolder[want.index];
      if (holder !== null && holder !== id) {
        this.seatsPending = true; // somebody's desk is still here: it slides out first
        return;
      }
      this.deskHolder[want.index] = id;
      if (have?.tier === 'desk' && have.index !== want.index) this.beginLeaving(have.index, id);
      this.scene.seatDesk(id, want.index);
      if (!this.reducedMotion && !this.intro && !this.pendingIntro) {
        const at = layout.slots[want.index];
        if (at) this.scene.deskFor(id).group.position.z = at.transform.z + DESK_SLIDE_DISTANCE;
        this.deskIn.set(id, 0);
      }
      this.scene.refreshLamps();
    } else if (have?.tier === 'desk') {
      this.beginLeaving(have.index, id);
    }

    if (actor) {
      this.animator.interrupt(); // a handoff run holds its characters by their seats
      this.gags.abort(); // so does a gag
      actor.setEnv(this.envFor(slot));
      // setEnv only retargets; this makes it walk now, through the crowd (it gets up from its chair
      // first).
      actor.beginTask();
      actor.endTask();
    } else {
      if (this.drawnBefore.has(id)) this.director.forgetShown(id); // back from the hallway: through the door
      this.createActor(agent, this.envFor(slot));
      this.prepareDoorEntrance(id);
    }
    this.seatPlaced.set(id, want);
    this.placedSlots.set(id, slot);
    this.scene.wake();
  }

  // the agent at desk `index` is leaving it: the desk stays until the character is away, then
  // slides out.
  private beginLeaving(index: number, id: string): void {
    if (this.deskHolder[index] !== id) return;
    const slot = this.scene.layout.slots[index];
    if (!slot) return;
    this.leaving.set(index, {
      id,
      seat: { x: slot.seat.x, z: slot.seat.z, yaw: slot.seat.yaw },
      since: performance.now(),
      out: -1,
    });
    this.deskIn.delete(id);
  }

  private beginExit(id: string): void {
    if (this.exiting.has(id)) return;
    this.exiting.add(id);
    const have = this.seatPlaced.get(id);
    if (have?.tier === 'desk') this.beginLeaving(have.index, id);
    void this.walkOutOfDoor(id).then(() => {
      if (this.disposed || !this.exiting.has(id) || this.seatTarget.has(id)) return;
      this.exiting.delete(id);
      this.dropActor(id);
      this.seatsPending = true;
    });
  }

  private dropActor(id: string): void {
    const at = this.deskHolder.indexOf(id);
    if (at >= 0) {
      this.deskHolder[at] = null;
      this.leaving.delete(at);
    }
    this.deskIn.delete(id);
    this.removeActor(id);
    this.scene.releaseDesk(id);
    this.seatPlaced.delete(id);
    this.placedSlots.delete(id);
    this.scene.refreshLamps();
  }

  private stepSeats(dt: number, nowMs: number): void {
    const layout = this.scene.layout;
    for (const [index, move] of this.leaving) {
      const slot = layout.slots[index];
      const actor = this.actors.get(move.id);
      const desk = this.scene.desks.get(move.id);
      if (move.out < 0) {
        let away = !actor || !desk || this.reducedMotion;
        if (actor) {
          const spot = { x: 0, z: 0, yaw: 0 };
          actor.floor(spot);
          away ||= Math.hypot(spot.x - move.seat.x, spot.z - move.seat.z) > LEAVE_AWAY;
        }
        if (away || nowMs - move.since > LEAVE_PATIENCE_MS) move.out = 0;
      } else {
        move.out += dt;
        const u = Math.min(1, move.out / DESK_OUT_SECONDS);
        if (desk && slot) desk.group.position.z = slot.transform.z + u * u * DESK_SLIDE_DISTANCE;
        if (u >= 1 || !desk || !slot) {
          this.leaving.delete(index);
          if (this.deskHolder[index] === move.id) this.deskHolder[index] = null;
          if (this.actors.has(move.id)) this.scene.seatDesk(move.id, null);
          else this.scene.releaseDesk(move.id);
          this.scene.refreshLamps();
          this.seatsPending = true;
        }
      }
      this.scene.wake();
    }
    for (const [id, t] of this.deskIn) {
      const desk = this.scene.desks.get(id);
      const index = this.deskHolder.indexOf(id);
      const slot = index >= 0 ? layout.slots[index] : undefined;
      if (!desk || !slot) {
        this.deskIn.delete(id);
        continue;
      }
      const u = Math.min(1, (t + dt) / DESK_SLIDE_SECONDS);
      desk.group.position.z = slot.transform.z + (1 - u) ** 3 * DESK_SLIDE_DISTANCE;
      if (u >= 1) {
        desk.group.position.z = slot.transform.z;
        this.deskIn.delete(id);
      } else this.deskIn.set(id, t + dt);
      this.scene.wake();
    }
    // The plan is looked at again now and then while somebody waits: a dwell can run out without
    // any event
    if (nowMs >= this.nextSeatCheck) {
      this.nextSeatCheck = nowMs + SEAT_RECHECK_MS;
      const state = this.seatState;
      if (state.hallway.length > 0 || state.lounge.some((x) => x !== null)) this.dirty = true;
    }
    if (this.seatsPending && this.leaving.size === 0) {
      // Something could not be seated and nothing is on its way out: look again, and rebuild if it
      // never clears
      if (++this.pendingFrames > 90) {
        this.pendingFrames = 0;
        this.layoutDesks = -1;
      }
      this.dirty = true;
    } else {
      this.pendingFrames = 0;
    }
  }

  private busiestDesk(): number | null {
    const candidates: { desk: number; score: number; activeAt: number }[] = [];
    for (const [id, place] of this.seatPlaced) {
      if (place.tier !== 'desk') continue;
      const agent = this.agentById(id);
      if (!agent) continue;
      candidates.push({
        desk: place.index,
        score: isWorkingVisual(agent.visual) ? 2 : agent.busy ? 1 : 0,
        activeAt: this.activeAt.get(id) ?? 0,
      });
    }
    return busiestDesk(candidates);
  }

  describeSeats(): {
    desks: string[];
    lounge: (string | null)[];
    hallway: string[];
    drawn: number;
    pending: boolean;
  } {
    const { desks, lounge, hallway } = this.seatState;
    return {
      desks: [...desks],
      lounge: [...lounge],
      hallway: [...hallway],
      drawn: this.actors.size,
      pending: this.seatsPending || this.leaving.size > 0,
    };
  }

  bringIn(agentId: string): boolean {
    const inRoom = agentsInRoom(agentStore.getAll(), this.roomView.rooms, this.roomView.current);
    const result = bringInSeat(
      this.seatState,
      inRoom.map((a) => this.seatAgentOf(a)),
      agentId,
      Date.now(),
    );
    if (!result) return false;
    this.seatState = result.state;
    this.dirty = true;
    this.scene.wake();
    return true;
  }

  walkOutOfDoor(agentId: string, toRoomId: string | null = null): Promise<void> {
    const actor = this.actors.get(agentId);
    if (!actor || this.reducedMotion || !actor.isShown || this.intro) return Promise.resolve();
    const side = sideToward(this.roomView.rooms, this.roomView.current, toRoomId);
    const door = side ? this.scene.sideDoors.placementOf(side) : null;
    const spot = door ? door.stand : DOOR_SPOT;
    actor.beginTask();
    actor.taskGoTo(spot);
    this.moments.carryOut(agentId); // packing up for the other room: the box goes with it
    this.scene.wake();
    return this.waitAt(actor, spot, DOOR_WALK_TIMEOUT_MS).then(() => {
      if (side && door) this.holdDoor(side, 4000);
    });
  }

  returnToDesk(agentId: string): void {
    this.moments.cancelCarry(agentId);
    this.actors.get(agentId)?.endTask();
    this.scene.wake();
  }

  private waitAt(actor: CharacterActor, spot: Placement, timeoutMs: number): Promise<void> {
    const at = { x: 0, z: 0, yaw: 0 };
    return new Promise((resolve) => {
      const started = performance.now();
      const poll = window.setInterval(() => {
        actor.floor(at);
        const close = Math.hypot(at.x - spot.x, at.z - spot.z) < 0.35;
        if (close || this.disposed || performance.now() - started > timeoutMs) {
          window.clearInterval(poll);
          resolve();
        }
      }, 80);
    });
  }

  /** Keep a side door open for this long (several walkers in a row share it */
  private holdDoor(side: DoorSide, ms: number): void {
    this.doorHolds[side]++;
    this.scene.sideDoors.hold(side, true);
    this.scene.wake();
    window.setTimeout(() => {
      if (this.disposed) return;
      if (--this.doorHolds[side] <= 0) {
        this.doorHolds[side] = 0;
        this.scene.sideDoors.hold(side, false);
        this.scene.wake();
      }
    }, ms);
  }

  private noteMoves(): void {
    const rooms = this.roomView.rooms;
    const now = performance.now();
    for (const agent of agentStore.getAll()) {
      const id = agent.config.id;
      const room = roomOfAgent(agent, rooms);
      const before = this.agentRoom.get(id);
      if (before !== undefined && before !== room)
        this.moves.set(id, { from: before, to: room, at: now });
      this.agentRoom.set(id, room);
    }
    for (const [id, move] of this.moves) if (now - move.at > MOVE_KEEP_MS) this.moves.delete(id);
  }

  private startDoorExits(): void {
    for (const [id, move] of [...this.moves]) {
      const actor = this.actors.get(id);
      if (this.leavers.has(id) || !actor) continue;
      const kind = classifyMove(this.roomView.rooms, this.roomView.current, move.from, move.to);
      if (kind?.kind !== 'leave') continue;
      const door = this.scene.sideDoors.placementOf(kind.side);
      this.moves.delete(id);
      if (!door || this.reducedMotion || this.intro || this.trip.active || !actor.isShown) continue;
      this.leavers.add(id);
      void this.walkThroughDoor(actor, door, kind.side).then(() => {
        this.leavers.delete(id);
        this.dirty = true; // the room is planned without it now
        this.scene.wake();
      });
    }
  }

  private async walkThroughDoor(
    actor: CharacterActor,
    door: SideDoorPlacement,
    side: DoorSide,
  ): Promise<void> {
    actor.beginTask();
    actor.taskGoTo(door.stand);
    this.moments.carryOut(actor.agentId); // its box goes to the other room with it
    this.scene.wake();
    await this.waitAt(actor, door.stand, DOOR_WALK_TIMEOUT_MS);
    if (this.disposed) return;
    const pass = exitPass(door);
    this.holdDoor(side, 1000 * pass.seconds + 900);
    await new Promise<void>((resolve) => window.setTimeout(resolve, DOOR_OPEN_WAIT_MS));
    if (this.disposed) return;
    await new Promise<void>((resolve) => {
      // (a pass that never ends, say the character was removed, gives up on its own)
      const giveUp = window.setTimeout(resolve, 1000 * pass.seconds + 2000);
      actor.beginDoorPass(pass, () => {
        window.clearTimeout(giveUp);
        resolve();
      });
      this.scene.wake();
    });
  }

  private prepareDoorEntrance(id: string): void {
    const move = this.moves.get(id);
    const actor = this.actors.get(id);
    if (!move || !actor || this.reducedMotion || this.intro || this.trip.active) return;
    const kind = classifyMove(this.roomView.rooms, this.roomView.current, move.from, move.to);
    if (kind?.kind !== 'arrive') return;
    const door = this.scene.sideDoors.placementOf(kind.side);
    if (!door) return;
    this.moves.delete(id);
    this.director.forgetShown(id); // its character walks in (not a pop-in at the seat)
    const pass = entryPass(door);
    actor.setEntranceDoor({
      stand: door.stand,
      pass,
      onStart: () => this.holdDoor(kind.side, 1000 * pass.seconds + 900),
    });
    this.moments.noteArrivingByDoor(id); // it carries its box in and unpacks at its new desk
  }

  markArriving(agentId: string): void {
    this.director.forgetShown(agentId);
    this.moments.noteArrivingByDoor(agentId);
  }

  setMomentSound(play: ((event: string, gain: number) => void) | null): void {
    this.momentSound = play;
  }

  /** Show this room (null: no rooms, everyone). The next frame rebuilds the office for its agents. */
  setRoomView(
    current: string | null,
    rooms: readonly Pick<Room, 'id' | 'folder' | 'name'>[],
  ): void {
    this.roomView = { current, rooms };
    this.dirty = true;
  }

  swapRoomNow(
    current: string | null,
    rooms: readonly Pick<Room, 'id' | 'folder' | 'name'>[],
  ): void {
    this.roomView = { current, rooms };
    this.dirty = false;
    const t0 = performance.now();
    this.sync();
    this.swapProbe.syncMs = performance.now() - t0;
    this.scene.wake();
  }

  setPinnedNotes(texts: readonly string[] | null): void {
    this.scene.setCorkNotes(texts);
  }

  /** The tag on the corkboard saying an agent read CLAUDE.md (from the CLI's own report), or null */
  setCorkTag(tag: string | null): void {
    this.scene.setCorkTag(tag);
  }

  setIntroDoneHandler(handler: (() => void) | null): void {
    this.introDone = handler;
  }

  beginRoomIntro(agentIds: readonly string[]): void {
    this.pendingIntro = [...agentIds];
    this.dirty = true;
  }

  private startPendingIntro(): void {
    const ids = this.pendingIntro;
    if (!ids || this.intro) return;
    // Wait until every desk of the crew is in the scene (the agents may still be arriving).
    if (!ids.every((id) => this.scene.desks.has(id))) return;
    this.pendingIntro = null;
    const skipped = this.reducedMotion;
    this.intro = { ids, startedAt: null, skipped };
    if (skipped) {
      this.scene.setRoomLights(1);
      this.director.holdEntrances(0);
      return;
    }
    this.scene.setRoomLights(introLights(0));
    for (const id of ids) {
      const desk = this.scene.desks.get(id);
      if (desk) desk.group.visible = false;
    }
    this.director.holdEntrances(ENTRANCE_FIRST_AT * 1000);
  }

  private updateIntro(): void {
    const intro = this.intro;
    if (!intro) return;
    // The wall clock, like the director's walk-in timer: a hitch (a model loading) delays a frame,
    // not the story
    if (intro.startedAt === null) {
      intro.startedAt = performance.now();
      if (!intro.skipped) this.director.holdEntrances(ENTRANCE_FIRST_AT * 1000);
    }
    const t = (performance.now() - intro.startedAt) / 1000;
    if (!intro.skipped) {
      this.scene.setRoomLights(introLights(t));
      intro.ids.forEach((id, index) => {
        const desk = this.scene.desks.get(id);
        const slot = this.slotOf(id);
        if (!desk || !slot) return;
        const state = deskAt(t, index);
        // A desk is never later than the character that sits at it
        const arrived = this.actors.get(id)?.isShown === true;
        desk.group.visible = state.visible || arrived;
        desk.group.position.z = slot.transform.z + (arrived ? 0 : state.offsetZ);
      });
      this.scene.wake();
    }
    // Everyone is at (or nearly at) their chair: the welcome is over
    const seated = intro.ids.every((id) => {
      const actor = this.actors.get(id);
      return !actor || (actor.isShown && actor.distanceToSeat() < 0.6);
    });
    const desksHome = intro.skipped || t >= desksDoneAt(intro.ids.length);
    const timedOut = t >= introTimeoutSeconds(intro.ids.length);
    if ((desksHome && seated && t > DESK_FIRST_AT) || timedOut) this.endIntro();
  }

  private endIntro(): void {
    const intro = this.intro;
    if (!intro) return;
    this.scene.setRoomLights(1);
    intro.ids.forEach((id) => {
      const desk = this.scene.desks.get(id);
      const slot = this.slotOf(id);
      if (desk) desk.group.visible = true;
      if (desk && slot) desk.group.position.z = slot.transform.z;
    });
    this.intro = null;
    this.introDone?.();
  }

  private createActor(agent: AgentState, env: MovementEnv): void {
    const id = agent.config.id;
    const desk = this.scene.deskFor(id);
    this.drawnBefore.add(id);
    const actor = new CharacterActor(
      agent.config,
      {
        parent: this.scene.scene,
        labelLayer: this.scene.labelLayer,
        desk,
        shadowTexture: this.scene.shadowTexture,
        characters: characterRegistry,
        warm: (root) => this.scene.warm(root),
      },
      env,
    );
    actor.hitbox.userData.agentId = id;
    actor.reducedMotion = this.reducedMotion;
    actor.setCharacter(null);
    actor.setSelected(id === this.selectedId);
    actor.setRinging(id === this.ringingId);
    actor.setOnCall(id === this.onCallId);
    actor.label.onClick = () => this.onSelectAgent?.(id);
    const helper = agent.config.helper;
    // A terminal session has a ">_" tag; a helper, its lead's ribbon
    actor.label.setBadge(isExternalAgent(agent) && !helper ? '>_' : null);
    if (helper) {
      actor.label.setLead({ name: helper.leadName, color: helper.leadColor });
      actor.label.setFullName(agent.taskTitle || null);
      actor.label.setHoverCard(
        [`${agent.config.name}`, `Helper of ${helper.leadName}`, agent.taskTitle]
          .filter((l, i, all) => l !== '' && all.indexOf(l) === i)
          .join('\n'),
      );
    }
    actor.label.onHover = (hovered) => this.setHovered(id, hovered);
    this.actors.set(id, actor);
    this.moments.actorCreated(id);
    desk.info.setAgentId(id);
    desk.info.onRedraw = () => this.scene.wake();
    const tray = new DeskTray(desk.group, this.scene.labelLayer, agent.config.color);
    this.trays.set(id, tray);
    const docMark = new DeskDocMark(this.scene.labelLayer);
    docMark.setCount(unseenPerAgent().get(id) ?? 0);
    this.deskDocs.set(id, docMark);
    tray.setQueued(waitingCount(queueStore.get().agents.find((a) => a.agentId === id) ?? null));
    this.queues.set(id, new PresentationQueue());
    this.captions.set(id, new CaptionBubble(this.scene.labelLayer, agent.config.color));
    this.guardBubbles.set(id, new GuardBubble(this.scene.labelLayer, agent.config.color));
    // A helper never has an approval of its own (its lead's is answered by the lead)
    const bubble = new ApprovalBubble(
      this.scene.labelLayer,
      agent.config.color,
      helper
        ? { allow: () => undefined, deny: () => undefined, more: () => this.onSelectAgent?.(id) }
        : {
            allow: (requestId) => void window.crew.answerApproval(id, requestId, 'allow_once'),
            deny: (requestId) => void window.crew.answerApproval(id, requestId, 'deny'),
            more: () => this.onSelectAgent?.(id),
          },
    );
    bubble.onHover = (hovered) => this.setHovered(id, hovered);
    this.bubbles.set(id, bubble);
    this.vrmSettled.set(id, helper ? Promise.resolve() : this.restoreSavedVrm(id));
    this.applyAgent(actor, agent);
    this.director.apply(agent);
  }

  private removeActor(id: string): void {
    this.captions.get(id)?.dispose();
    this.captions.delete(id);
    this.guardBubbles.get(id)?.dispose();
    this.guardBubbles.delete(id);
    this.trays.get(id)?.dispose();
    this.trays.delete(id);
    this.deskDocs.get(id)?.dispose();
    this.deskDocs.delete(id);
    this.bubbles.get(id)?.dispose();
    this.bubbles.delete(id);
    this.queues.delete(id);
    this.vrmSettled.delete(id);
    const actor = this.actors.get(id);
    this.actors.delete(id);
    // an agent that was just removed
    if (actor && !this.moments.takeDeparture(actor)) actor.dispose();
    this.seatClasses.delete(id);
    if (this.ui.customRigs.has(id)) {
      const next = new Set(this.ui.customRigs);
      next.delete(id);
      this.setUi({ customRigs: next });
    }
  }

  private handleAgent(agent: AgentState): void {
    if (this.disposed) return;
    this.followHelpers(agent);
    this.moments.observe(agent);
    this.reactions.observe(agent);
    const actor = this.actors.get(agent.config.id);
    // Working, needing the user or idle decides who has a desk when the room is crowded.
    const cls = this.seatClassFor(agent);
    if (cls === 'needs' || cls === 'working') this.activeAt.set(agent.config.id, Date.now());
    if (this.seatClasses.get(agent.config.id) !== cls) {
      this.seatClasses.set(agent.config.id, cls);
      if (
        this.seatTarget.has(agent.config.id) ||
        this.seatState.hallway.includes(agent.config.id)
      ) {
        this.dirty = true;
      }
    }
    if (!actor) {
      // A new agent of this room (or one waiting in the hallway): re-plan.
      if (agentsInRoom([agent], this.roomView.rooms, this.roomView.current).length > 0) {
        this.dirty = true;
      }
      return;
    }
    // The agent moved to another room: this room is rebuilt without it
    if (agentsInRoom([agent], this.roomView.rooms, this.roomView.current).length === 0) {
      this.dirty = true;
      return;
    }
    actor.setConfig(agent.config);
    this.trays.get(agent.config.id)?.setAccent(agent.config.color);
    this.captions.get(agent.config.id)?.setAccent(agent.config.color);
    this.guardBubbles.get(agent.config.id)?.setAccent(agent.config.color);
    this.applyAgent(actor, agent);
    this.director.apply(agent);
  }

  private applyAgent(actor: CharacterActor, agent: AgentState): void {
    const id = agent.config.id;
    const queue = this.queues.get(id);
    if (!queue) return;
    const shown = queue.push(
      { state: agent.visual, label: agent.label, activeTool: agent.activeTool },
      performance.now(),
    );
    if (shown && this.ui.preview === null && !this.errands.has(id)) {
      actor.setDisplay(shown.state, shown.label, shown.activeTool ?? null);
    }
    this.syncMinis(actor, agent);
    if (agent.config.helper) actor.label.setFullName(agent.taskTitle || null);
    (this.scene.desks.get(id) ?? this.scene.spareDesks.get(id))?.info.setAgent(agent);
    if (id === this.pointerAgentId) this.syncModelChip();
    this.bubbles.get(id)?.setApproval(agent.pendingApprovals);
    actor.label.setWaitSince(agent.pendingApprovals[0]?.ts ?? null);
    this.scene.wake();
  }

  // the minis next to a lead's desk: its helpers, except the ones that have a desk of their own.
  private syncMinis(actor: CharacterActor, agent: AgentState): void {
    const id = agent.config.id;
    actor.syncSubagents(
      this.helperStates.size === 0
        ? agent.subagents
        : agent.subagents.filter((s) => !this.helperStates.has(helperKey(id, s.id))),
    );
  }

  private frame(dt: number, now: number): void {
    this.checkHelpers(now);
    if (this.dirty) {
      this.dirty = false;
      this.sync();
    }
    // The trip through a door moves the camera, the door and the iris
    if (this.trip.active) this.trip.step(dt);
    this.stepSeats(dt, now);
    // Everyone moves first; then each actor reads its walker back and poses itself
    this.crowd.step(dt);
    if (this.intro) this.updateIntro();
    let globeBusy = false;
    for (const [id, actor] of this.actors) {
      const next = this.queues.get(id)?.tick(now);
      if (next && this.ui.preview === null && !this.errands.has(id)) {
        actor.setDisplay(next.state, next.label, next.activeTool ?? null);
      }
      actor.update(dt);
      if (actor.atGlobe) globeBusy = true;
      actor.projectLabels(this.project);
      this.trays.get(id)?.update(dt, this.project);
      const docMark = this.deskDocs.get(id);
      const tray = this.trays.get(id);
      if (docMark?.shown && tray) docMark.update(tray.group, this.project);
    }
    this.moments.update(dt);
    this.owner.update(dt, this.project);
    this.pet.update(dt);
    this.placeLabels(now);
    this.placeModelChip();
    this.placeDoorTip();
    this.props.update(dt);
    if (this.focusOn) this.updateFocus();
    // Handoff runs (after the actors, so folders follow this frame's positions).
    this.animator.update(dt);
    this.reactions.update();
    this.gags.update(dt);
    this.lively.update(dt);
    // The shared globe spins while anyone is at it
    this.scene.globe.setSpinning(globeBusy);
    this.scene.globe.update(dt);
    this.whiteboardFx.update(dt);
    this.gainFx.update(performance.now());
  }

  unpinErrand(agentId: string | null): void {
    if (this.disposed || agentId === null) return;
    const actor = this.actors.get(agentId);
    if (!actor) return;
    const until = performance.now() + UNPIN_ERRAND_MS;
    this.errands.set(agentId, until);
    actor.setDisplay('thinking', 'Unpinning a card', UNPIN_TOOL);
    window.setTimeout(() => {
      if (this.disposed || this.errands.get(agentId) !== until) return;
      this.errands.delete(agentId);
      // Back to what the agent is really doing.
      const shown = this.queues.get(agentId)?.shown;
      const current = this.actors.get(agentId);
      if (shown && current && this.ui.preview === null) {
        current.setDisplay(shown.state, shown.label, shown.activeTool ?? null);
      }
      this.scene.wake();
    }, UNPIN_ERRAND_MS);
    this.scene.wake();
  }

  private planFor(id: string): LabelPlan {
    const agent = this.agentById(id);
    const helperOf = agent?.config.helper;
    const strong =
      (agent !== undefined && attentionOf(agent) !== null) ||
      id === this.ringingId ||
      this.bubbles.get(id)?.shown === true;
    const engaged =
      id === this.selectedId || id === this.pointerAgentId || id === this.hoveredLabelId;
    const helpers = helperOf
      ? (this.agentById(helperOf.leadId)?.subagents.length ?? 1)
      : (agent?.subagents.length ?? 0);
    const offTrack = this.offTrackFor(id);
    return planLabel({
      helper: helperOf !== undefined,
      visual: agent?.visual ?? 'idle',
      text: this.actors.get(id)?.label.rawText ?? agent?.label ?? '',
      strong,
      engaged,
      helpers,
      offTrack: offTrack ? OFF_TRACK_SHORT[offTrack.kind] : null,
      continues: this.continuesNote(id),
    });
  }

  private placeLabels(nowMs: number): void {
    const viewport = { w: this.scene.viewWidth, h: this.scene.viewHeight };
    const entries: { id: string; box: LabelBox; ax: number; ay: number; quiet: boolean }[] = [];
    const wall = Date.now();
    for (const [id, actor] of this.actors) {
      const label = actor.label;
      label.tickWait(wall);
      const plan = this.planFor(id);
      label.applyPlan(plan);
      const alert = this.offTrackFor(id);
      const continues = this.continuesNote(id);
      label.setHoverCard(
        [alert ? `Looks off track: ${alert.reason}` : null, continues]
          .filter(Boolean)
          .join('\n') || null,
      );
      // the desk wears the same alert as a small prop (the label's amber words stay as they are)
      actor.setOffTrack(alert ? alert.kind : null);
      const raw = actor.labelPoint;
      const onScreen = raw.x >= 0 && raw.x <= viewport.w && raw.y >= 0 && raw.y <= viewport.h;
      label.setVisible(onScreen && plan.show);
      if (!onScreen || !plan.show) continue;
      const size = label.size();
      const anchor = clampAnchor(raw, size, viewport);
      const visual = this.agentById(id)?.visual ?? 'idle';
      entries.push({
        id,
        ax: anchor.x,
        ay: anchor.y,
        quiet: plan.fade,
        box: {
          id,
          x: anchor.x - size.w / 2,
          y: anchor.y - size.h,
          w: size.w,
          h: size.h,
          priority: labelPriority(visual, id === this.selectedId),
        },
      });
    }
    // Labels that are not quiet push each other apart (a leader line back to the character when one
    // is pushed far)
    const solid = entries.filter((e) => !e.quiet);
    const nudges = declutter(solid.map((e) => e.box));
    const final = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (const e of solid) {
      const y = e.ay + (nudges.get(e.id)?.dy ?? 0);
      this.actors.get(e.id)?.label.place(e.ax, y, e.ay);
      final.set(e.id, { x: e.ax, y, w: e.box.w, h: e.box.h });
    }
    const quiet = entries.filter((e) => e.quiet);
    const faded = hideOverlapping(
      quiet.map((e) => e.box),
      solid.map((e) => ({ ...e.box, y: (final.get(e.id)?.y ?? e.ay) - e.box.h })),
    );
    for (const e of quiet) {
      const label = this.actors.get(e.id)?.label;
      const gone = faded.has(e.id);
      label?.setFaded(gone);
      if (gone) continue;
      label?.place(e.ax, e.ay);
      final.set(e.id, { x: e.ax, y: e.ay, w: e.box.w, h: e.box.h });
    }
    for (const e of solid) this.actors.get(e.id)?.label.setFaded(false);
    const anchors = new Map<string, { x: number; y: number }>();
    const stack: StackItem[] = [];
    for (const [id, actor] of this.actors) {
      const bubble = this.bubbles.get(id);
      if (!bubble?.shown) continue;
      const placed = final.get(id);
      const raw = actor.labelPoint;
      const anchor = placed ? { x: placed.x, y: placed.y - placed.h - 2 } : { x: raw.x, y: raw.y };
      anchors.set(id, anchor);
      const rect = bubble.expandedRect(anchor, viewport);
      const since = bubble.since;
      if (rect && since !== null) {
        stack.push({
          id,
          rect,
          since,
          selected: id === this.selectedId || id === this.hoveredLabelId,
        });
      }
    }
    const labelsInTheWay: Obstacle[] = [...final].map(([id, f]) => ({
      id,
      rect: { x: f.x - f.w / 2, y: f.y - f.h, w: f.w, h: f.h },
    }));
    // One card at a time: the selected (or hovered) agent's, else the one that has waited longest.
    const expanded = chooseExpanded(stack, labelsInTheWay, 4, 1);
    if (expanded.size > 0) {
      const shownEntries = solid;
      const boxes: LabelBox[] = shownEntries.map((e) => ({
        ...e.box,
        priority: expanded.has(e.id) ? 1000 : e.box.priority,
      }));
      for (const b of boxes) {
        const f = final.get(b.id);
        if (f) b.y = f.y - f.h;
      }
      for (const item of stack) {
        if (expanded.has(item.id))
          boxes.push({ id: `card:${item.id}`, ...item.rect, priority: 1000 });
      }
      const again = declutter(boxes, { gap: 0 });
      for (const e of shownEntries) {
        const f = final.get(e.id);
        const dy = again.get(e.id)?.dy ?? 0;
        if (!f || expanded.has(e.id) || dy === 0) continue;
        f.y += dy;
        this.actors.get(e.id)?.label.place(e.ax, f.y, e.ay);
      }
    }
    for (const [id, anchor] of anchors) {
      const bubble = this.bubbles.get(id);
      if (!bubble) continue;
      const collapsed = !expanded.has(id);
      bubble.setCollapsed(collapsed);
      bubble.placeAt(anchor, viewport);
    }
    // A collapsed bubble hands over to its head label, which becomes the button
    for (const [id, actor] of this.actors) {
      const bubble = this.bubbles.get(id);
      actor.label.setClickable(!!bubble?.shown && bubble.isCollapsed);
      actor.label.setCardOpen(!!bubble?.shown && !bubble.isCollapsed);
    }
    // Narration captions: above the status label, or above an open approval card when one is up
    for (const [id, caption] of this.captions) {
      if (!caption.shown) continue;
      const placed = final.get(id);
      caption.setOnScreen(placed !== undefined);
      if (!placed) continue;
      const bubble = this.bubbles.get(id);
      const cardUp = !!bubble?.shown && !bubble.isCollapsed;
      caption.place(placed.x, placed.y - (cardUp ? 96 : 34));
    }
    // "Guard stepped in": above the label (and above an open approval card or a caption, when there
    // is one).
    for (const [id, guard] of this.guardBubbles) {
      if (!guard.shown) continue;
      const placed = final.get(id);
      const raw = this.actors.get(id)?.labelPoint;
      if (!raw) continue;
      const bubble = this.bubbles.get(id);
      const lift =
        (bubble?.shown && !bubble.isCollapsed ? 100 : 0) + (this.captions.get(id)?.shown ? 40 : 0);
      const above = placed
        ? { x: placed.x, y: placed.y - placed.h - 2 - lift }
        : { x: raw.x, y: raw.y };
      // above the label unless that would cover the character it is about: then beside the head
      // (guardPlacement.ts)
      const head = this.actors.get(id)?.headPoint;
      const anchor =
        head && head.visible
          ? chooseGuardAnchor({
              above,
              head,
              rectFor: (a) => guard.expandedRect(a, viewport),
              avoid: labelsInTheWay.filter((o) => o.id !== id).map((o) => o.rect),
              room: { left: head.x, right: viewport.w - head.x },
            })
          : above;
      guard.placeAt(anchor, viewport);
    }
    // The user's speech bubble: above its head, climbing clear of every agent's label.
    this.owner.placeLabels(
      [...final.values()].map((f) => ({ x: f.x - f.w / 2, y: f.y - f.h, w: f.w, h: f.h })),
      viewport,
    );
    // Thought bubbles: a crowd thinking at the whiteboard or the globe must not pile its clouds up
    const clouds: StackItem[] = [];
    for (const [id, actor] of this.actors) {
      actor.thought.setShown(actor.wantsThought);
      actor.thought.setSide(actor.thoughtPoint.side);
      const rect = actor.thought.fitsAbove(actor.thoughtPoint, viewport)
        ? actor.thought.expandedRect(actor.thoughtPoint, viewport)
        : null;
      if (rect) {
        clouds.push({
          id,
          rect,
          since: nowMs - actor.stateAgeSeconds * 1000,
          selected: id === this.selectedId,
        });
      }
    }
    const cloudsKept = chooseExpanded(clouds, labelsInTheWay);
    for (const actor of this.actors.values()) {
      actor.placeThought(viewport, !cloudsKept.has(actor.agentId));
    }
  }

  private placeModelChip(): void {
    const id = this.pointerAgentId;
    if (!id || !this.modelChip.shown) return;
    const desk = this.scene.desks.get(id);
    if (!desk) return;
    desk.monitor.group.getWorldPosition(_chipWorld);
    _chipWorld.y += CHIP_LIFT;
    this.project(_chipWorld, _chipAt);
    this.modelChip.setOnScreen(_chipAt.visible);
    this.modelChip.place(_chipAt.x, _chipAt.y);
  }

  /** Hover on a head label (or its open card) */
  setHovered(id: string, hovered: boolean): void {
    if (this.hoverTimer !== null) {
      window.clearTimeout(this.hoverTimer);
      this.hoverTimer = null;
    }
    if (hovered) {
      this.hoveredLabelId = id;
    } else if (this.hoveredLabelId === id) {
      this.hoverTimer = window.setTimeout(() => {
        this.hoverTimer = null;
        if (this.hoveredLabelId === id) this.hoveredLabelId = null;
      }, 250);
    }
    this.scene.wake();
  }

  private doorRow(): RoomRow {
    return roomRow(this.roomView.rooms, this.roomView.current);
  }

  private propAt(clientX: number, clientY: number): string | null {
    if (this.decorTool || this.trip.active || this.dashboardShown) return null;
    return this.props.hoverId(clientX, clientY);
  }

  // `door:<side>` when the pointer is on a side door that leads somewhere, else null (one raycast
  private doorAt(clientX: number, clientY: number): string | null {
    if (this.trip.active) return null; // the view is moving: nothing under the pointer is a door
    const side = this.scene.pickDoor(clientX, clientY);
    if (!side || !neighbourOn(this.doorRow(), side)) return null;
    return `${DOOR_PREFIX}${side}`;
  }

  private hoverDoor(id: string | null): void {
    const side = id === null ? null : (id.slice(DOOR_PREFIX.length) as DoorSide);
    if (side === this.hoveredDoor) return;
    this.hoveredDoor = side;
    this.scene.sideDoors.setHover(side);
    const name = side === null ? null : (neighbourOn(this.doorRow(), side)?.name ?? null);
    this.doorTip.setText(name === null ? null : doorTooltip(name));
    this.doorTip.setHovered(name !== null);
    this.scene.wake();
  }

  private placeDoorTip(): void {
    const side = this.hoveredDoor;
    if (side === null || !this.doorTip.shown) return;
    if (!this.scene.sideDoors.anchor(side, this._doorWorld)) {
      this.doorTip.setOnScreen(false);
      return;
    }
    this.project(this._doorWorld, this._doorAt);
    this.doorTip.setOnScreen(this._doorAt.visible);
    this.doorTip.place(this._doorAt.x, this._doorAt.y);
  }

  private actorsReady(): boolean {
    for (const actor of this.actors.values()) if (actor.waitingForCharacter) return false;
    return true;
  }

  // The shown room's side doors and their names, for automated checks and the tests.
  describeDoors(): {
    left: string | null;
    right: string | null;
    built: ('left' | 'right')[];
    index: number;
    count: number;
    open: { left: number; right: number };
  } {
    const row = this.doorRow();
    return {
      left: row.left?.name ?? null,
      right: row.right?.name ?? null,
      built: this.scene.layout.sideDoors.map((d) => d.side),
      index: row.index,
      count: row.count,
      open: {
        left: this.scene.sideDoors.openness('left'),
        right: this.scene.sideDoors.openness('right'),
      },
    };
  }

  goToRoom(roomId: string, afterSwap?: () => void): Promise<void> {
    this.hoverDoor(null);
    return this.trip.begin(roomId, afterSwap);
  }

  get tripping(): boolean {
    return this.trip.active;
  }

  private clickableUtilityAt(clientX: number, clientY: number): string | null {
    const hit = this.scene.pickUtility(clientX, clientY);
    return hit && CLICKABLE_UTILITIES.has(hit.id) ? `${UTILITY_PREFIX}${hit.id}` : null;
  }

  private agentAt(clientX: number, clientY: number): string | null {
    const targets = [...this.actors.values()].flatMap((a) => a.pickTargets);
    const hit = this.scene.pick(clientX, clientY, targets);
    const id = hit?.userData.agentId;
    return typeof id === 'string' ? id : null;
  }

  agentAtPoint(clientX: number, clientY: number): string | null {
    if (this.dashboardShown) return null;
    return this.agentAt(clientX, clientY);
  }

  highlightAgent(agentId: string | null): void {
    if (agentId === this.highlighted) return;
    if (this.highlighted) this.actors.get(this.highlighted)?.setHighlight(false);
    this.highlighted = agentId;
    if (agentId) this.actors.get(agentId)?.setHighlight(true);
  }

  private mailSlot(): MailSlotSpot | null {
    const layout = this.scene.layout;
    const item = layout.furniture.find((f) => f.kind === 'mailSlot');
    if (!item) return null;
    return {
      spot: layout.waypoints.mail,
      point: new Vector3(item.position.x, item.y ?? 1.1, item.position.z + 0.05),
    };
  }

  private onScreen(x: number, z: number): boolean {
    const w = this.layerEl.clientWidth;
    const h = this.layerEl.clientHeight;
    if (w < 50 || h < 50) return true;
    this.scene.project(_screenProbe.set(x, 0.9, z), _screenOut);
    return (
      _screenOut.visible &&
      _screenOut.x > w * 0.04 &&
      _screenOut.x < w * 0.96 &&
      _screenOut.y > h * 0.12 &&
      _screenOut.y < h * 0.92
    );
  }

  /** The place an agent sits at in the current layout: its desk, or its lounge place */
  private slotOf(agentId: string): DeskSlot | null {
    return this.placedSlots.get(agentId) ?? null;
  }

  /** Phases of the handoff runs in progress (for automated checks) */
  get handoffPhases(): string[] {
    return this.animator.describe();
  }

  focusAgent(agentId: string): void {
    const actor = this.actors.get(agentId);
    if (actor) this.scene.focusOn(actor.headWorld);
  }

  screenX(agentId: string): number | null {
    const actor = this.actors.get(agentId);
    const width = this.scene.viewWidth;
    if (!actor || width <= 0) return null;
    return ndcX(actor.headPoint.x, width);
  }

  isWindowHidden(): boolean {
    return this.scene.isWindowHidden;
  }

  // the window is closed to the tray, not just minimized: nothing on screen for the music to belong
  // to
  isWindowClosed(): boolean {
    return this.windowClosed;
  }

  // Desk mode for the audio engine: the strip is up and the office is unattended or hidden.
  isDeskMode(): boolean {
    return this.scene.inDeskMode;
  }

  isWalking(agentId: string): boolean {
    return this.actors.get(agentId)?.moving ?? false;
  }

  setPreview(state: VisualState | null): void {
    this.setUi({ preview: state });
    for (const [id, actor] of this.actors) {
      if (state !== null) {
        actor.setDisplay(state, `Preview: ${state.replace('_', ' ')}`, null);
      } else {
        const shown = this.queues.get(id)?.shown;
        if (shown) actor.setDisplay(shown.state, shown.label, shown.activeTool ?? null);
        else actor.setDisplay('idle', '', null);
      }
    }
  }

  parseVrm(file: VrmFile): Promise<LoadedVrm> {
    return loadVrm(file.data);
  }

  applyVrm(agentId: string, loaded: LoadedVrm): void {
    const actor = this.actors.get(agentId);
    if (!actor) {
      loaded.rig.dispose();
      return;
    }
    actor.setRig(loaded.rig, true);
    this.setUi({ customRigs: new Set(this.ui.customRigs).add(agentId) });
  }

  useDefaultCharacter(agentId: string): void {
    const actor = this.actors.get(agentId);
    if (!actor) return;
    const next = new Set(this.ui.customRigs);
    next.delete(agentId);
    this.setUi({ customRigs: next });
    const agent = agentStore.getAgent(agentId);
    if (agent && characterRegistry.get(agent.config.characterId)) {
      actor.forgetCharacter();
      this.director.apply(agent);
    } else {
      actor.setRig(actor.createDefaultRig(), false);
    }
  }

  rerollCharacter(agentId: string): Promise<string | null> {
    return this.director.reroll(agentId);
  }

  chooseCharacter(agentId: string, characterId: string): Promise<void> {
    return this.director.choose(agentId, characterId);
  }

  private async restoreSavedVrm(agentId: string): Promise<void> {
    try {
      const file = await window.crew.getSavedVrm(agentId);
      if (!file || this.disposed) return;
      const loaded = await loadVrm(file.data);
      if (this.disposed) {
        loaded.rig.dispose();
        return;
      }
      this.applyVrm(agentId, loaded);
    } catch (error) {
      console.warn('[crew] could not load the saved character; using the default one', error);
    }
  }

  hasCustomRig(agentId: string): boolean {
    return this.ui.customRigs.has(agentId);
  }

  dispose(): void {
    if (this.host && this.contextMenuListener) {
      this.host.removeEventListener('contextmenu', this.contextMenuListener);
    }
    this.disposed = true;
    this.unsubscribe?.();
    this.unsubscribeRemovals?.();
    this.unsubscribeLoaded?.();
    this.unsubscribeStyle?.();
    this.unsubscribeHandoffs?.();
    this.unsubscribeQueue?.();
    this.unsubscribeDeliverables?.();
    this.unsubscribeOffTrack?.();
    for (const mark of this.deskDocs.values()) mark.dispose();
    this.deskDocs.clear();
    this.unsubscribeCaptions?.();
    this.modelChip.dispose();
    this.doorTip.dispose();
    this.trip.dispose();
    for (const off of this.unsubscribeBeans) off();
    this.unsubscribeBeans = [];
    this.gainFx.dispose();
    this.focusVeil?.dispose();
    this.whiteboardFx.dispose();
    this.unsubscribeCollisions?.();
    for (const caption of this.captions.values()) caption.dispose();
    this.captions.clear();
    for (const guard of this.guardBubbles.values()) guard.dispose();
    this.guardBubbles.clear();
    this.unsubscribeState?.();
    this.unsubscribeSettings?.();
    this.unsubscribeMedia?.();
    this.removeHover?.();
    this.director.dispose();
    this.moments.dispose();
    this.reactions.dispose();
    this.gags.dispose();
    this.lively.dispose();
    this.props.dispose();
    this.pet.dispose();
    this.owner.dispose();
    this.animator.dispose();
    for (const tray of this.trays.values()) tray.dispose();
    this.trays.clear();
    for (const bubble of this.bubbles.values()) bubble.dispose();
    this.bubbles.clear();
    for (const actor of this.actors.values()) actor.dispose();
    this.actors.clear();
    this.scene.dispose();
  }
}
