import { Vector3 } from 'three';
import { houseResidents } from '@shared/agent';
import { tierRank, type TierId } from '@shared/home/blueprint';
import type { HomeLayout } from '@shared/home/layout';
import type { RoomNames } from '@shared/home/roomNames';
import { isTyping } from './typingTarget';
import {
  newestHouse,
  type HomeView,
  type MoveHouseResult,
  type UpgradeResult,
} from '@shared/home/ipc';
import { placeBots } from '@shared/home/bots';
import { openFriendStreet, type FriendStreetPort } from './friendsDoor';
import { FRIENDS_ENABLED } from '@shared/features';
import { welcomeHomeText } from './welcomeText';
import { COMING_SOON, takeAnnouncement } from '@shared/house/comingSoon';
import { generateCulDeSac, type Neighborhood } from '@shared/house/neighborhood';
import type { AppState } from '@shared/state';
import { agentStore } from '../shared/agentStore';
import { beansStore } from '../shared/beans/beansStore';
import { settingsStore } from '../shared/settingsStore';
import { toastStore } from '../office/ui/beans/toastStore';
import { EnvironmentKit } from '../office/scene/environment';
import { BUILD_SETTLE_MS, HouseScene } from './HouseScene';
import { OverviewCamera } from './camera/OverviewCamera';
import { catalogLookup } from './data/houseCatalog';
import { TERRAIN_Y } from './world/moduleIndex';
import { MAX_HOUSE_LAMPS } from './lighting/HouseLighting';
import {
  floorChoices,
  floorName,
  levelVisible,
  stepFocus,
  type FloorChoice,
  type Focus,
  type WallMode,
} from './world/cutaway';
import { FurnitureLibrary } from './world/FurnitureLibrary';
import { HouseWorld } from './world/HouseWorld';
import { ModuleLibrary } from './world/ModuleLibrary';
import { PresenceDirector } from './agents/PresenceDirector';
import * as actions from './build/homeActions';
import { BuildMode, type BuildHost } from './build/BuildMode';
import { BuildStore, type BuildFloor } from './build/BuildStore';
import { HouseGains } from './build/HouseGains';
import { levelY } from './world/plan';
import { WorkUsage, chooseNameplates, plateTransform } from './build/nameplates';
import {
  sequenceState,
  upgradeNote,
  upgradeSequence,
  upgradeToastTitle,
  type UpgradeSequence,
} from './build/upgradePlan';
import { boughtToast, TIER_NAMES, type DrawerTab } from './build/shop';
import {
  anchorById,
  upgradeAnchors,
  visibleAnchors,
  type AnchorView,
  type UpgradeAnchor,
} from './build/anchors';
import { UpgradeMarkers } from './world/UpgradeMarkers';
import { BoardGuide } from './board/BoardGuide';
import { boardObstacles, boardPlacement } from './board/boardPlacement';
import { boardFooter, boardRows, routeHint, type BoardAgentInput } from './board/boardRows';
import { pickChatAgent } from './chat/chatLogic';
import { PromptQueue, PromptWatcher, type PromptAgent, type PromptEvent } from './chat/prompts';
import { BoardScreen } from './board/BoardScreen';
import { BoardStore } from './board/BoardStore';
import { reviewStore } from '../shared/utilityStores';
import { HudStore } from './player/hud';
import { BotNeighborhood } from './neighborhood/BotNeighborhood';
import { Outdoors } from './world/Outdoors';
import { AgentDrives } from './driving/AgentDrives';
import { HousePlayer, type PlayerHost } from './player/HousePlayer';
import { Interior, type DeskState } from './interior/Interior';
import { tapestryWallPieces } from './world/castle/castlePlan';
import { Gadgets } from './gadgets/Gadgets';
import { openPhotoAlbum, photoAlbum } from './photos/PhotoAlbum';
import { snapshotView } from './toys/snapshot';
import { bindSceneClock } from '../shared/sceneClockBinding';

// The neighbourhood is generated from this seed: the same street every time on every install.
export const NEIGHBORHOOD_SEED = 'crew-house-v1';

export type PanelFocus = { kind: 'tier'; tier: TierId } | { kind: 'slot'; id: string };

export interface HouseUiState {
  ready: boolean;
  error: string | null;
  tier: string;
  choices: FloorChoice[];
  focus: Focus;
  yawIndex: number;
  wallMode: WallMode;
  waiting: number[];
  // Build mode is up (the build HUD replaces the walking HUD).
  building: boolean;
  panel: boolean;
  /** The option the panel opened on (from an upgrade marker), or null */
  panelFocus: PanelFocus | null;
  board: boolean;
  chat: boolean;
  chatAgent: string | null;
  // The chat prompt showing at the bottom of the screen ("Maya needs your OK"), or null.
  prompt: { agentId: string; kind: 'needs' | 'finished'; text: string } | null;
  /** The upgrade animation is running: input waits, a small note says so */
  upgrading: { title: string } | null;
  veil: number;
}

const WALL_MODES: WallMode[] = ['cutaway', 'down', 'up'];
const PAN_SPEED = 0.7;
const ORBIT_KEYS: Record<string, 1 | -1> = { q: 1, e: -1, '[': 1, ']': -1 };

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export class HouseController {
  readonly scene: HouseScene;
  readonly lib = new ModuleLibrary();
  readonly neighborhood: Neighborhood = placeBots(generateCulDeSac(NEIGHBORHOOD_SEED));
  private readonly baseNeighborhood: Neighborhood = placeBots(generateCulDeSac(NEIGHBORHOOD_SEED));
  friends: FriendStreetPort | null = null;
  world: HouseWorld | null = null;
  private disconnectAlbum: (() => void) | null = null;
  bots: BotNeighborhood | null = null;
  outdoors: Outdoors | null = null;
  director: PresenceDirector | null = null;
  readonly interior = new Interior();
  // The useful catalog pieces at run time: what E does on them and what moves on them (gadgets/).
  readonly gadgets = new Gadgets({
    container: () => this.host,
    rows: () => this.boardStore.getState().rows,
    night: () => this.scene.lighting.night,
    setHour: (hour) => this.scene.setHourOverride(hour),
    reduced: () => this.scene.reducedMotion,
  });
  private desks: Map<string, DeskState> = new Map();
  private deskClock = 0;
  player: HousePlayer | null = null;
  readonly hud = new HudStore();
  // Build mode's HUD store, and the mode itself (created with the scene).
  readonly buildStore = new BuildStore();
  build!: BuildMode;
  /** The floating +N over agents (first and third person) */
  private gains: HouseGains | null = null;
  private unsubscribeGains: (() => void) | null = null;
  // Where each agent works most (the nameplates), kept on this computer.
  private readonly usage = WorkUsage.from(readJson('crew.' + 'houseWorkUse'));
  private plateKey = '';
  private plateClock = 0;
  private sampleClock = 0;
  private saveClock = 0;
  // the upgrade markers floating where the house can grow (anchors.ts decides where; this draws
  // them)
  private readonly markers = new UpgradeMarkers();
  readonly boardStore = new BoardStore();
  private readonly boardScreen = new BoardScreen();
  private readonly guide = new BoardGuide();
  private guideAgent: { id: string; since: number } | null = null;
  private boardClock = 0;
  private guideClock = 0;
  /** Chat prompts: events from the agent state stream, one shown at a time (chat/prompts.ts) */
  private readonly promptWatcher = new PromptWatcher();
  private readonly prompts = new PromptQueue();
  private readonly stateSince = new Map<string, { visual: string; ts: number | null }>();
  private finishedSince = 0;
  private anchors: UpgradeAnchor[] = [];
  private shownKey = '';
  private unsubscribeWallet: (() => void) | null = null;
  private pendingUpgrade: {
    tier: TierId;
    reduced: boolean;
    result: UpgradeResult | null;
    fromOlder: boolean;
  } | null = null;
  private upgradeRun: {
    seq: UpgradeSequence;
    startedAt: number;
    tier: TierId;
    result: UpgradeResult | null;
  } | null = null;
  private readonly homeListeners = new Set<() => void>();
  private pendingFocus: number | null = null;
  // The user is moving into another house they own: the veil lifts and they stand at its gate once
  // it is built.
  private pendingMove: { tier: TierId; result: MoveHouseResult | null; built: boolean } | null =
    null;

  private furniture: FurnitureLibrary | null = null;
  private state: HouseUiState = {
    ready: false,
    error: null,
    tier: '',
    choices: [],
    focus: 0,
    yawIndex: 0,
    wallMode: 'cutaway',
    waiting: [],
    building: false,
    panel: false,
    panelFocus: null,
    board: false,
    chat: false,
    chatAgent: null,
    prompt: null,
    upgrading: null,
    veil: 0,
  };
  private readonly listeners = new Set<() => void>();
  private disposed = false;
  private view: HomeView | null = null;
  private building = false;
  private rebuildQueued = false;
  private framed = false;
  private readonly keys = new Set<string>();
  private unsubscribeHome: (() => void) | null = null;
  private unsubscribeSettings: (() => void) | null = null;
  private readonly cameraTarget = new Vector3();
  private frames = 0;
  private boardKey = '';
  private lampClock = 0;

  readonly drives = new AgentDrives({
    driving: () => this.player?.driving ?? null,
    idleAgents: () => this.director?.idleForDrive() ?? [],
    sendRider: (rider) => this.director?.sendRider(rider) ?? false,
    nameOf: (id) => this.director?.people().find((p) => p.id === id)?.name ?? 'Someone',
    tier: () => this.view?.tier ?? null,
    hour: () => this.scene.currentHour(),
    night: () => this.scene.lighting.night,
    reduced: () => this.scene.reducedMotion,
    toLot: (x, z) => this.world?.toLot(x, z) ?? { x, z },
    lotYaw: () => ((this.world?.lot.yaw ?? 0) * Math.PI) / 180,
    owner: () => {
      const p = this.player;
      if (!p?.handlesKeys()) return null;
      const f = p.local.feet;
      return { x: f.x, y: f.y, z: f.z, driving: p.driving.active };
    },
    camera: () => this.scene.camera,
    sees: (x, y, z) => this.player?.sees(x, y, z) ?? true,
    map: () => this.player?.mode === 'map',
    say: (title, text) => this.gadgets.note.show(title, text, 3),
    wake: () => this.scene.wake(),
  });

  private makePlayerHost(): PlayerHost {
    return {
      scene: this.scene,
      hud: this.hud,
      world: () => this.world,
      director: () => this.director,
      lib: () => this.lib,
      view: () => this.view,
      showMap: (level) => this.showMap(level),
      leaveMap: () => this.leaveMap(),
      openBuild: () => this.enterBuild(),
      togglePanel: () => this.setPanel(!this.state.panel),
      openShop: () => this.enterBuild({ tab: 'shop' }),
      anchors: () => this.anchorsInSight(),
      openAnchor: (id) => this.openAnchor(id),
      boardTarget: (level) => this.boardTargetFor(level),
      openBoard: () => this.setBoard(true),
      openChat: (id) => this.openChat(id),
      acceptPrompt: () => this.acceptPrompt(),
      bots: () => this.bots,
      friends: () => this.friends,
      openSay: () => this.openSay(),
      askToLeave: () => this.askNearestVisitorToLeave(),
      interior: () => this.interior,
      gadgets: () => this.gadgets,
      capture: () => this.capturePhoto(),
      snowing: () => !!this.outdoors?.enabled && this.outdoors.currentSeason() === 'winter',
    };
  }

  private capturePhoto(): HTMLCanvasElement | null {
    return snapshotView(this.scene.renderer, () => this.scene.post.render(0));
  }

  // which desks have an agent at them and what they are doing (the desk lamps follow it).
  private deskStates(): Map<string, DeskState> {
    const out = new Map<string, DeskState>();
    const director = this.director;
    if (!director) return out;
    const spots = director.spotList();
    for (const a of director.report()) {
      if (a.spot === null || a.walking) continue;
      const spot = spots[a.spot]?.spot;
      if (!spot || spot.kind !== 'work') continue;
      const st: DeskState =
        a.visual === 'needs_approval'
          ? 'needs'
          : a.visual === 'idle' || a.visual === 'done'
            ? 'seated'
            : 'work';
      const was = out.get(spot.itemUid);
      if (was !== 'needs') out.set(spot.itemUid, st === 'seated' && was === 'work' ? 'work' : st);
    }
    return out;
  }

  private makeBuildHost(): BuildHost {
    return {
      scene: this.scene,
      store: this.buildStore,
      world: () => this.world,
      director: () => this.director,
      furniture: () => this.furniture,
      view: () => this.view,
      floors: (roomNames) => this.buildFloors(roomNames),
      setFocus: (level) => this.setFocus(level),
      rebuild: (layout) => this.rebuildDraft(layout),
      agents: () => this.residents(),
      leave: (result) => this.leaveBuild(result),
    };
  }

  residents(): { id: string; name: string; color: string }[] {
    return houseResidents(agentStore.getAll()).map((a) => ({
      id: a.config.id,
      name: a.config.name,
      color: a.config.color,
    }));
  }

  constructor(
    private readonly host: HTMLElement,
    labelLayer: HTMLElement,
  ) {
    // the same sky as the office: the user's setting, and the first-launch golden hour
    // (sceneClock.ts)
    bindSceneClock();
    this.scene = new HouseScene(host, labelLayer, settingsStore.get('graphics.quality'));
    this.build = new BuildMode(this.makeBuildHost());
    this.scene.onFrame = (dt, now) => this.frame(dt, now);
    this.scene.onCamera = () => this.onCamera();
    this.scene.onDoubleClick = (x, y) => this.onDoubleClick(x, y);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    this.watchSettings();
    this.watchWindow();
  }

  getState = (): HouseUiState => this.state;

  // The home as main last told us (the House panel and the drawer read it).
  getHome = (): HomeView | null => this.view;

  subscribeHome = (listener: () => void): (() => void) => {
    this.homeListeners.add(listener);
    return () => this.homeListeners.delete(listener);
  };

  private emitHome(): void {
    for (const l of this.homeListeners) l();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private setState(patch: Partial<HouseUiState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  async start(): Promise<void> {
    // the street and the house are built while the loop runs: those frames do not count against the
    // graphics quality
    this.scene.holdQuality(Infinity);
    try {
      const kit = await EnvironmentKit.load().catch((error: unknown) => {
        console.warn('Crew House: could not load the furniture kit; items will be missing', error);
        return EnvironmentKit.empty();
      });
      if (this.disposed) return;
      this.furniture = new FurnitureLibrary(kit);
      this.world = new HouseWorld({
        lib: this.lib,
        furniture: this.furniture,
        neighborhood: this.neighborhood,
        catalog: catalogLookup,
      });
      this.world.reducedMotion = this.scene.reducedMotion;
      this.world.onChange = () => this.scene.lighting.invalidateShadows();
      // the furniture moved (build mode's draft)
      this.world.onFurniture = () => {
        if (this.world) this.interior.rebuild(this.world);
      };
      // E on the photo album on the coffee table: the photos tool's album opens
      this.interior.onAlbum = () => {
        openPhotoAlbum();
      };
      this.world.houseGroup.add(this.markers.group, this.guide.group);
      this.scene.onClick = (x, y) => this.onSceneClick(x, y);
      this.unsubscribeWallet = beansStore.subscribe(() => this.refreshAnchors());
      this.startGains();
      this.scene.scene.add(this.world.group);
      this.outdoors = new Outdoors(this.scene.scene);
      // a winter frost on the lawn, the garden's pumpkins or snowman
      this.outdoors.onSeason = (season) => this.world?.setSeason(season);
      this.scene.rig.setBounds({ x: -20, z: -62 }, { x: 184, z: 62 });
      this.scene.start();
      // friends who let me in take their lots BEFORE the street is built, so the first street is
      // the right one
      this.friends = openFriendStreet({
        scene: this.scene,
        world: this.world,
        lib: this.lib,
        furniture: this.furniture,
        catalog: catalogLookup,
        neighborhood: this.neighborhood,
        base: this.baseNeighborhood,
        bots: () => this.bots,
        rebuilt: () => this.friendsRebuilt(),
      });
      if (this.friends) {
        this.friends.onAskedToLeave = () => this.sendBackToStreet();
        try {
          await this.friends.prime();
        } catch (error) {
          console.warn('Crew House: friends could not be read', error);
        }
      }
      await this.world.buildStreet();
      if (this.disposed) return;
      await this.startBots();
      if (this.disposed) return;
      this.friends?.start();
      this.announceFriends();
      this.setState({});
      const view = await window.crew.getHome();
      if (this.disposed) return;
      this.unsubscribeHome = window.crew.onHomeChanged((v) => this.onHome(v));
      if (view) await this.applyHome(view);
      else this.setState({ ready: true, error: 'Your home is not available yet.' });
    } catch (error) {
      console.error('Crew House could not start', error);
      this.setState({ ready: true, error: error instanceof Error ? error.message : String(error) });
    } finally {
      // (applyHome released it after its own settle; a start that ended early releases it here)
      if (!this.building) this.scene.holdQuality(BUILD_SETTLE_MS);
    }
  }

  private announceFriends(): void {
    let storage: Storage;
    try {
      storage = window.localStorage;
    } catch {
      return;
    }
    if (!takeAnnouncement(storage, FRIENDS_ENABLED)) return;
    toastStore.notify({
      id: 'friends-houses-here',
      title: 'Friends’ houses are here',
      description: COMING_SOON.announce,
      reward: 0,
      icon: 'house',
      kicker: 'Your street',
    });
  }

  private async startBots(): Promise<void> {
    const world = this.world;
    const furniture = this.furniture;
    if (!world || !furniture) return;
    try {
      const bots = new BotNeighborhood({
        scene: this.scene,
        world,
        lib: this.lib,
        furniture,
        neighborhood: this.neighborhood,
        catalog: catalogLookup,
        takenCharacters: () => [
          ...agentStore
            .getAll()
            .flatMap((a) => (a.config.characterId ? [a.config.characterId] : [])),
          ...(settingsStore.get('owner.avatar') ? [settingsStore.get('owner.avatar')] : ['theo']),
        ],
      });
      bots.onPanel = (open) => this.player?.freeze(open);
      await bots.build();
      if (this.disposed) {
        bots.dispose();
        return;
      }
      this.bots = bots;
      bots.setVisible(this.visible);
      this.setState({});
    } catch (error) {
      console.error('Crew House: the bot street could not be built', error);
    }
  }

  private onHome(view: HomeView): void {
    this.view = view;
    this.emitHome();
    // While the user builds, the draft is on screen
    if (this.build.isActive) {
      this.build.onHomeChanged(view);
      return;
    }
    if (this.building) {
      this.rebuildQueued = true;
      return;
    }
    void this.applyHome(view);
  }

  private async applyHome(view: HomeView, opts: { instant?: boolean } = {}): Promise<void> {
    const world = this.world;
    if (!world || this.disposed) return;
    this.building = true;
    // building frames are slow on purpose
    this.scene.holdQuality(Infinity);
    this.view = view;
    this.emitHome();
    // an upgrade the user confirmed: the new house rises instead of simply appearing
    const upgrading = this.pendingUpgrade !== null && this.pendingUpgrade.tier === view.tier;
    try {
      const first = !this.framed;
      const t0 = performance.now();
      await world.buildHouse({ blueprint: view.blueprint, layout: view.layout });
      if (this.disposed) return;
      this.disconnectAlbum ??= photoAlbum().connect({
        sink: this.interior,
        where: () =>
          this.player
            ? {
                level: this.player.local.level,
                x: this.player.local.feet.x,
                z: this.player.local.feet.z,
              }
            : null,
        canOpen: () =>
          this.visible &&
          !this.build.isActive &&
          !this.upgradeRun &&
          !this.state.panel &&
          !this.state.chat &&
          !this.state.board,
        onOpenChange: (open) => {
          this.player?.freeze(open);
          this.scene.wake();
        },
      });
      console.info(`Crew House built in ${Math.round(performance.now() - t0)} ms`, world.stats());
      const levels = world.plan?.levels ?? [0];
      const choices = floorChoices(levels, world.roomNames());
      // Keep the floor the user was on when it still exists (an upgrade adds floors), else the
      // ground floor
      const focus: Focus =
        levels.includes(world.focus === 'all' ? 0 : (world.focus as number)) ||
        world.focus === 'all'
          ? world.focus
          : 0;
      world.setFocus(focus);
      this.scene.rig.setFocusLevel(focus, world.topLevel);
      this.scene.lighting.setShadowBox(world.houseBox(2));
      this.bots?.onHome();
      if (first) {
        this.frameHouse(true);
        this.framed = true;
        this.scene.rig.snap();
      }
      this.syncWorldView();
      this.setState({ ready: true, error: null, tier: view.blueprint.name, choices, focus });
      this.director?.onHome(view, world, { walkIn: upgrading, instant: opts.instant ?? true });
      if (!this.director) {
        this.director = new PresenceDirector(this, this.scene, world);
        this.director.onHome(view, world);
      }
      // The user: first person on the sidewalk (or at the front door), the map on Tab
      const firstTime = !this.player;
      this.player ??= new HousePlayer(this.makePlayerHost());
      this.player.setReducedMotion(this.scene.reducedMotion);
      this.player.onHome(view, world);
      if (firstTime) this.player.enter('first');
      if (upgrading) this.startUpgradeAnimation();
      else if (this.pendingMove && !this.pendingMove.built && this.pendingMove.tier === view.tier)
        this.finishMove(view, world);
      else if (this.pendingFocus !== null) {
        const level = this.pendingFocus;
        this.pendingFocus = null;
        if (this.player.mode !== 'map') this.player.setMode('map');
        if (choices.some((c) => c.focus === level)) this.setFocus(level);
      }
      void this.refreshNameplates(true);
      this.refreshAnchors();
      this.hangBoard(view);
      this.scene.wake();
      void this.scene.warm();
    } finally {
      this.building = false;
      this.scene.holdQuality(BUILD_SETTLE_MS);
      if (this.rebuildQueued && this.view) {
        this.rebuildQueued = false;
        void this.applyHome(this.view);
      }
    }
  }

  private friendsRebuilt(): void {
    const view = this.view;
    const world = this.world;
    if (!view || !world || !this.player || this.disposed) return;
    this.player.onHome(view, world);
    this.scene.wake();
  }

  openSay(): void {
    const friends = this.friends;
    if (!friends || !this.visible || this.build.isActive || this.state.panel || this.state.chat)
      return;
    if (!friends.store.getState().online) {
      friends.notify('Nobody to talk to: sign in under Settings > Friends first.');
      return;
    }
    friends.store.set({ sayOpen: true });
    this.player?.freeze(true);
  }

  closeSay(): void {
    this.friends?.store.set({ sayOpen: false });
    this.player?.freeze(false);
  }

  askNearestVisitorToLeave(): void {
    const friends = this.friends;
    if (!friends) return;
    const first = friends.store.getState().visitors[0];
    if (first) void friends.askToLeave(first.userId);
  }

  /** "Back to my street" (the menu's button) and the host's "Ask to leave" */
  sendBackToStreet(): void {
    const friends = this.friends;
    const guest = friends?.store.getState().guestOf;
    const player = this.player;
    if (!friends || !guest || !player) return;
    const out = friends.gateOutside(guest.userId);
    if (!out) return;
    player.local.teleport(out.x, TERRAIN_Y, out.z, out.yaw, 0.03);
  }

  // The floors the user can build on, top first (rooms by `roomNames`, build mode's draft names,
  // when given).
  private buildFloors(roomNames?: Readonly<RoomNames>): BuildFloor[] {
    const world = this.world;
    if (!world?.plan) return [];
    return floorChoices(world.plan.levels, world.roomNames(roomNames))
      .filter((c): c is typeof c & { focus: number } => typeof c.focus === 'number')
      .map((c) => ({ level: c.focus, label: c.label, name: floorName(c.focus), note: c.note }));
  }

  enterBuild(opts: { tab?: DrawerTab; level?: number } = {}): void {
    const world = this.world;
    const player = this.player;
    if (
      !world ||
      !player ||
      !this.view ||
      this.build.isActive ||
      this.upgradeRun ||
      // (an upgrade on its way, before the new house rises, too)
      this.pendingUpgrade ||
      this.pendingMove ||
      this.state.panel ||
      this.state.chat
    )
      return;
    if (!this.visible) return;
    // a friend's house is read only: no build mode and no shop while I am a guest
    if (this.friends?.onFriendLot()) {
      this.friends.notify(
        'You are a guest here: you can look around, but building and the shop are for your own house.',
      );
      return;
    }
    const fromMap = player.mode === 'map' && typeof world.focus === 'number' ? world.focus : null;
    const level = player.beginBuild();
    this.setState({ building: true });
    if (!this.build.enter(opts.level ?? fromMap ?? level)) {
      player.endBuild();
      this.setState({ building: false });
      return;
    }
    if (opts.tab) this.buildStore.set({ drawerTab: opts.tab });
  }

  private leaveBuild(result: { saved: boolean; revision?: number; changed: boolean }): void {
    const world = this.world;
    // build mode's heavy frames may have stepped the graphics down
    this.scene.restoreQuality();
    this.player?.endBuild();
    this.setState({ building: false });
    if (world) world.setWallMode(this.state.wallMode);
    const view = this.view;
    if (!view) return;
    // Saved: main broadcasts the new home (it may still be on its way); thrown away: the saved
    // house is drawn again.
    const current = result.saved ? view.layout.revision >= (result.revision ?? 0) : result.changed;
    if (current) void this.applyHome(view, { instant: false });
  }

  /** Paint changes the architecture */
  private async rebuildDraft(layout: HomeLayout): Promise<void> {
    const world = this.world;
    const view = this.view;
    if (!world || !view) return;
    await world.buildHouse({ blueprint: view.blueprint, layout });
    this.interior.rebuild(world);
    this.director?.onHome({ ...view, layout }, world, { instant: true });
    this.scene.lighting.setShadowBox(world.houseBox(2));
    this.scene.lighting.invalidateShadows();
    this.scene.wake();
  }

  setPanel(open: boolean, focus: PanelFocus | null = null): void {
    // my house's upgrades are not for a friend's house
    if (open && this.friends?.onFriendLot()) return;
    if (open === this.state.panel) {
      if (open && focus) this.setState({ panelFocus: focus });
      return;
    }
    if (open && (this.build.isActive || this.upgradeRun || !this.view || this.state.chat)) return;
    this.setState({ panel: open, panelFocus: open ? focus : null });
    this.player?.freeze(open);
    this.scene.wake();
  }

  async upgradeTo(tier: TierId): Promise<UpgradeResult> {
    const view = this.view;
    if (!view || this.upgradeRun || this.pendingUpgrade) return { ok: false, code: 'unavailable' };
    // (the ladder goes on from the newest house owned
    if (tierRank(tier) !== tierRank(newestHouse(view)) + 1) return { ok: false, code: 'not_next' };
    if (this.pendingMove) return { ok: false, code: 'unavailable' };
    const reduced = this.scene.reducedMotion;
    this.pendingUpgrade = {
      tier,
      reduced,
      result: null,
      fromOlder: view.tier !== newestHouse(view),
    };
    this.setPanel(false);
    if (this.player && this.player.mode !== 'map') this.player.setMode('map');
    this.setState({
      upgrading: { title: `Upgrading to ${TIER_NAMES[tier]}` },
      veil: reduced ? 1 : 0,
    });
    const result = await actions.upgradeTier(tier);
    if (!result.ok) {
      this.pendingUpgrade = null;
      this.setState({ upgrading: null, veil: 0 });
      return result;
    }
    if (this.pendingUpgrade) this.pendingUpgrade.result = result;
    else {
      const run = this.runningUpgrade();
      if (run) run.result = result;
    }
    return result;
  }

  async moveTo(tier: TierId): Promise<MoveHouseResult> {
    const view = this.view;
    if (!view || this.upgradeRun || this.pendingUpgrade || this.pendingMove || this.build.isActive)
      return { ok: false, code: 'unavailable' };
    if (tier === view.tier) return { ok: false, code: 'here' };
    if (!view.houses.some((h) => h.tier === tier)) return { ok: false, code: 'not_owned' };
    const move = { tier, result: null as MoveHouseResult | null, built: false };
    this.pendingMove = move;
    this.setState({ veil: 1 });
    const result = await actions.moveHouse(tier);
    if (!result.ok) {
      this.pendingMove = null;
      this.setState({ veil: 0 });
      return result;
    }
    move.result = result;
    this.setPanel(false);
    this.welcomeHome();
    // (should the rebuild never come, the veil does not stay up)
    window.setTimeout(() => {
      if (this.pendingMove !== move) return;
      this.pendingMove = null;
      this.setState({ veil: 0 });
    }, 15_000);
    return result;
  }

  // The house moved into is built: the user stands at its gate, the veil lifts.
  private finishMove(view: HomeView, world: HouseWorld): void {
    const move = this.pendingMove;
    if (!move) return;
    move.built = true;
    this.player?.spawn(view, world, false);
    if (this.player?.mode === 'map') this.frameHouse(false);
    window.setTimeout(() => this.setState({ veil: 0 }), 180);
    this.welcomeHome();
  }

  private welcomeHome(): void {
    const move = this.pendingMove;
    if (!move?.built || !move.result?.ok) return;
    this.pendingMove = null;
    toastStore.notify({
      id: `moved-${move.tier}-${Date.now()}`,
      title: `Welcome home to the ${TIER_NAMES[move.tier]}`,
      description: welcomeHomeText(move.result),
      reward: 0,
      icon: 'house',
      kicker: 'House',
    });
  }

  // A room or a Skyscraper floor was bought (the panel confirmed it)
  async buyExpansion(slotId: string, level: number): Promise<UpgradeResult> {
    const result = await actions.buyExpansion(slotId);
    if (result.ok) {
      this.pendingFocus = level;
      toastStore.notify({
        id: `expansion-${slotId}-${Date.now()}`,
        title: 'Your house grew',
        description:
          result.gifts > 0
            ? `${result.gifts} piece${result.gifts === 1 ? '' : 's'} came with it.`
            : 'It is ready to furnish.',
        reward: 0,
        icon: 'house',
        kicker: 'House',
      });
    }
    return result;
  }

  /** the upgrade animation in progress, if any (read through a method */
  private runningUpgrade(): { result: UpgradeResult | null } | null {
    return this.upgradeRun;
  }

  private startUpgradeAnimation(): void {
    const world = this.world;
    const pending = this.pendingUpgrade;
    this.pendingUpgrade = null;
    if (!world?.plan || !pending) return;
    const seq = upgradeSequence(world.plan.levels, pending.reduced);
    this.setFocus('all');
    this.frameHouse(false);
    // bought from an older house
    const view = this.view;
    if (pending.fromOlder && view) this.player?.spawn(view, world, false);
    if (!pending.reduced) world.beginRise();
    this.upgradeRun = {
      seq,
      startedAt: performance.now(),
      tier: pending.tier,
      result: pending.result,
    };
    this.setState({ upgrading: { title: `Building your ${TIER_NAMES[pending.tier]}` } });
    if (pending.reduced) window.setTimeout(() => this.setState({ veil: 0 }), 180);
    this.scene.wake();
  }

  private tickUpgrade(now: number): void {
    const run = this.upgradeRun;
    const world = this.world;
    if (!run || !world) return;
    const st = sequenceState(run.seq, (now - run.startedAt) / 1000);
    if (!run.seq.reduced)
      world.setRise({ levels: st.levels, roof: st.roof, furniture: st.furniture });
    if (st.agents && this.director?.holding) this.director.releaseAgents(true);
    this.scene.keepAttended = true;
    this.scene.wake();
    if (st.done) this.finishUpgrade();
  }

  private finishUpgrade(): void {
    const run = this.upgradeRun;
    this.upgradeRun = null;
    this.scene.keepAttended = false;
    this.world?.endRise();
    this.director?.releaseAgents(true);
    this.setState({ upgrading: null, veil: 0 });
    if (run) {
      toastStore.notify({
        id: `upgrade-${run.tier}-${Date.now()}`,
        title: upgradeToastTitle(run.tier),
        description: run.result?.ok
          ? upgradeNote(run.result.toInventory, run.result.gifts)
          : 'Welcome home.',
        reward: 0,
        icon: 'house',
        kicker: 'House',
      });
    }
    this.scene.wake();
  }

  announceBought(item: Parameters<typeof boughtToast>[0], uid: string): void {
    const t = boughtToast(item);
    toastStore.notify({
      id: `bought-${uid}`,
      title: t.title,
      description: t.description,
      reward: 0,
      icon: 'house',
      kicker: 'House',
    });
  }

  private startGains(): void {
    this.gains = new HouseGains({
      layer: this.scene.labelLayer,
      reducedMotion: () => this.scene.reducedMotion,
      eye: () => {
        const p = this.player;
        if (!p || !p.isActive || p.mode === 'map' || p.isBuilding) return null;
        const e = p.local.eye(new Vector3());
        return { x: e.x, y: e.y, z: e.z, level: p.local.level };
      },
      head: (id) => {
        const a = this.director?.people().find((q) => q.id === id);
        return a ? { x: a.x, y: a.y + 1.75, z: a.z, level: a.level, visible: a.visible } : null;
      },
      project: (x, y, z) => {
        const out = { x: 0, y: 0, visible: false };
        this.scene.project(this.cameraTarget.set(x, y, z), out);
        return out;
      },
      lineOfSight: (from, to) =>
        this.player?.collision?.lineOfSight(
          new Vector3(from.x, from.y, from.z),
          new Vector3(to.x, to.y, to.z),
        ) ?? true,
    });
    beansStore.startArrivals();
    this.unsubscribeGains = beansStore.subscribeArrivals((plan) => {
      this.gains?.arrive(plan, performance.now());
      this.scene.wake();
    });
  }

  private tickExtras(dt: number, now: number): void {
    this.tickMarkers(now);
    this.tickBoard(dt, now);
    this.gains?.update(now);
    if (this.gains?.active) this.scene.wake();
    this.plateClock += dt;
    this.sampleClock += dt;
    this.saveClock += dt;
    if (this.sampleClock > 5) {
      this.sampleClock = 0;
      for (const s of this.director?.seatedAtWork() ?? []) this.usage.record(s.agentId, s.itemUid);
    }
    if (this.plateClock > 2) {
      this.plateClock = 0;
      void this.refreshNameplates();
    }
    if (this.saveClock > 30) {
      this.saveClock = 0;
      this.persistUsage();
    }
  }

  private refreshAnchors(): void {
    const view = this.view;
    if (!view) return;
    const snap = beansStore.getSnapshot();
    const wallet = snap.ready ? snap.wallet : view.wallet;
    this.anchors = upgradeAnchors({ ...view, wallet });
    this.markers.set(this.anchors);
    this.shownKey = '';
  }

  private anchorView(): AnchorView | null {
    const world = this.world;
    const player = this.player;
    if (!world || !player || !player.isActive || this.build.isActive || this.upgradeRun)
      return null;
    if (player.mode === 'map') return { mode: 'map', focus: world.focus };
    return { mode: 'walk', level: player.local.level, outside: world.player?.outside ?? false };
  }

  private tickMarkers(now: number): void {
    const view = this.anchorView();
    const shown = view ? visibleAnchors(this.anchors, view) : [];
    const key = shown.map((a) => a.id).join('|');
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.markers.setShown(new Set(shown.map((a) => a.id)));
    }
    if (shown.length === 0) return;
    // from the map's height the marker is drawn larger so it stays a readable size
    const scale = this.scene.isOverview ? Math.max(1, this.scene.rig.currentViewHeight / 15) : 1;
    this.markers.update(now, this.scene.reducedMotion || !this.scene.keepAttended, scale);
  }

  // The markers in sight, in world metres (the crosshair of the walking player reads them).
  private anchorsInSight(): {
    id: string;
    x: number;
    y: number;
    z: number;
    level: number;
    prompt: string;
  }[] {
    const world = this.world;
    const view = this.anchorView();
    if (!world || !view) return [];
    return visibleAnchors(this.anchors, view).map((a) => {
      const w = world.toWorld(a.x, a.z);
      return {
        id: a.id,
        x: w.x,
        y: levelY(a.level) + a.y,
        z: w.z,
        level: a.level,
        prompt: a.prompt,
      };
    });
  }

  private hangBoard(view: HomeView): void {
    const world = this.world;
    const root = world?.levelRoot(0);
    if (!world || !root) return;
    const obstacles = boardObstacles(
      view.blueprint,
      view.layout.rooms.flatMap((r) => r.items),
      catalogLookup,
    );
    this.boardScreen.place(boardPlacement(view.blueprint, obstacles), 0);
    root.add(this.boardScreen.group);
    this.boardClock = 1;
    // dress the rooms (interior/): the board and the castle's tapestries are wall pieces the
    // pictures keep clear of
    const spot = this.boardScreen.placed;
    this.interior.rebuild(world, [
      ...(spot
        ? [
            {
              roomId: spot.roomId,
              level: 0,
              x: spot.x,
              z: spot.z,
              yaw: (spot.rot * Math.PI) / 180,
              width: spot.width,
            },
          ]
        : []),
      ...(world.castle ? tapestryWallPieces(view.blueprint, world.castle.plan) : []),
    ]);
  }

  private boardTargetFor(
    level: number,
  ): { x: number; z: number; y0: number; y1: number; hx: number; yaw: number } | null {
    const world = this.world;
    const spot = this.boardScreen.placed;
    if (!world || !spot || level !== 0 || !this.boardScreen.group.visible) return null;
    const yaw = (spot.rot * Math.PI) / 180;
    const w = world.toWorld(spot.x + Math.sin(yaw) * 0.3, spot.z + Math.cos(yaw) * 0.3);
    return {
      x: w.x,
      z: w.z,
      y0: spot.mountY - 0.2,
      y1: spot.mountY + spot.height + 0.2,
      hx: spot.width / 2 + 0.2,
      yaw: yaw + (world.lot.yaw * Math.PI) / 180,
    };
  }

  private currentBoard(now: number): { rows: ReturnType<typeof boardRows>; footer: string } {
    const wall = Date.now();
    const places = this.director?.whereabouts() ?? new Map();
    // agents that are out (at the cafe, on a walk): listed like everybody, with where they are
    const away = this.director?.outAgents() ?? new Map();
    const inputs: BoardAgentInput[] = houseResidents(agentStore.getAll()).map((a) => {
      const prev = this.stateSince.get(a.config.id);
      if (!prev || prev.visual !== a.visual) {
        if (prev && a.visual === 'done') this.finishedSince++;
        this.stateSince.set(a.config.id, {
          visual: a.visual,
          ts: prev || a.visual !== 'done' ? wall : null,
        });
      }
      return {
        id: a.config.id,
        name: a.config.name,
        color: a.config.color,
        visual: a.visual,
        label: a.label,
        taskTitle: a.taskTitle,
        approval: a.pendingApprovals[0] ?? null,
        since: this.stateSince.get(a.config.id)?.ts ?? null,
        out: away.get(a.config.id) ?? null,
        place: away.has(a.config.id) ? null : (places.get(a.config.id) ?? null),
      };
    });
    let reviews = 0;
    try {
      reviews = reviewStore.getSnapshot().filter((r) => r.status === 'pending').length;
    } catch {
      // the review list is not loaded yet
    }
    return {
      rows: boardRows(inputs, wall),
      footer: boardFooter({
        beansToday: beansStore.earnedToday(),
        finishedSince: this.finishedSince,
        reviewsWaiting: reviews,
      }),
    };
    void now;
  }

  private tickBoard(dt: number, now: number): void {
    this.boardClock += dt;
    this.guideClock += dt;
    if (this.boardClock >= 0.25) {
      this.boardClock = 0;
      const { rows, footer } = this.currentBoard(now);
      const key = JSON.stringify([
        rows.map((r) => [
          r.id,
          r.status,
          r.headline,
          r.since,
          r.where,
          r.out,
          r.request?.requestId ?? null,
        ]),
        footer,
      ]);
      if (key !== this.boardKey) {
        this.boardKey = key;
        this.boardStore.set({ rows, footer });
      }
      this.boardScreen.update(
        rows,
        footer,
        this.view?.blueprint.name ?? '',
        this.scene.lighting.night,
      );
      this.tickPrompts();
    }
    if (this.guideAgent && this.guideClock >= 0.5) {
      this.guideClock = 0;
      this.refreshGuide();
    }
  }

  callHome(agentId: string): void {
    const result = this.director?.callHome(agentId) ?? {
      ok: false,
      message: 'The house is not ready yet.',
    };
    this.showNote(result.message);
  }

  private noteTimer: ReturnType<typeof setTimeout> | null = null;
  private showNote(text: string): void {
    this.boardStore.set({ note: text });
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => {
      this.noteTimer = null;
      this.boardStore.set({ note: null });
    }, 5000);
  }

  guideTo(agentId: string | null): void {
    if (agentId === null) {
      this.guideAgent = null;
      this.guide.set(null);
      this.boardStore.set({ guide: null });
      return;
    }
    // somebody who is out has no spot in the house to walk to
    const away = this.boardStore.getState().rows.find((r) => r.id === agentId && r.out !== null);
    if (away) {
      this.showNote(`${away.name} is out. Call them home to see them here.`);
      return;
    }
    this.guideAgent = { id: agentId, since: performance.now() };
    this.setBoard(false);
    this.refreshGuide();
    this.scene.wake();
  }

  private refreshGuide(): void {
    const run = this.guideAgent;
    const player = this.player;
    const world = this.world;
    if (!run || !player || !world) return;
    const feet = player.local.feet;
    const lot = world.toLot(feet.x, feet.z);
    const from = { level: player.local.level, x: lot.x, z: lot.z };
    const route = this.director?.routeTo(run.id, from) ?? null;
    const row = this.boardStore.getState().rows.find((r) => r.id === run.id);
    const name = row?.name ?? 'the agent';
    // close enough to talk
    const first = route?.points[0];
    const last = route?.points[route.points.length - 1];
    const arrived =
      !!route &&
      route.toLevel === from.level &&
      (!first || !last || Math.hypot(last.x - first.x, last.z - first.z) < 1.6);
    if (!route || arrived || performance.now() - run.since > 30000) {
      this.guideTo(null);
      return;
    }
    this.guide.set(route.points);
    this.boardStore.set({
      guide: {
        agentId: run.id,
        text: routeHint({
          name,
          where: row?.where ?? '',
          fromLevel: from.level,
          toLevel: route.toLevel,
          firstConnector: route.firstConnector,
        }),
      },
    });
  }

  setBoard(open: boolean): void {
    // the board shows MY house's agents: nothing to open while I am a guest
    if (open && this.friends?.onFriendLot()) return;
    if (open === this.state.board) return;
    if (
      open &&
      (this.build.isActive || this.upgradeRun || this.state.panel || this.state.chat || !this.view)
    )
      return;
    this.setState({ board: open });
    this.boardStore.set({ open });
    this.player?.freeze(open);
    this.scene.wake();
  }

  openChat(agentId?: string): void {
    if (!this.view || !this.visible || this.build.isActive || this.upgradeRun || this.state.panel)
      return;
    const rows = this.boardStore.getState().rows;
    const next =
      rows.length === 0 && agentId
        ? agentId
        : pickChatAgent(rows, agentId ?? null, this.state.chatAgent);
    if (this.state.board) this.setBoard(false);
    this.prompts.dismiss();
    const wasOpen = this.state.chat;
    this.setState({ chat: true, chatAgent: next, prompt: null });
    if (!wasOpen) this.player?.freeze(true);
    this.scene.wake();
  }

  closeChat(): void {
    if (!this.state.chat) return;
    this.setState({ chat: false });
    this.player?.freeze(false);
    this.scene.wake();
  }

  acceptPrompt(): boolean {
    if (!this.state.prompt) return false;
    const event = this.prompts.accept();
    this.setState({ prompt: null });
    if (!event) return false;
    this.openChat(event.agentId);
    return true;
  }

  private tickPrompts(): void {
    const residents = houseResidents(agentStore.getAll());
    const agents = residents.map<PromptAgent>((a) => ({
      id: a.config.id,
      name: a.config.name,
      visual: a.visual,
      requestId: a.pendingApprovals[0]?.requestId ?? null,
      taskTitle: a.taskTitle,
    }));
    const now = Date.now();
    for (const event of this.promptWatcher.observe(agents, now)) this.prompts.offer(event);
    const quiet =
      !this.visible ||
      this.build.isActive ||
      !!this.upgradeRun ||
      this.state.chat ||
      this.state.panel ||
      this.state.board;
    const shown = quiet
      ? null
      : this.prompts.tick(now, (event: PromptEvent) =>
          event.kind === 'finished'
            ? true
            : residents.some(
                (a) =>
                  a.config.id === event.agentId &&
                  a.pendingApprovals.some((p) => p.requestId === event.requestId),
              ),
        );
    const prev = this.state.prompt;
    if (!shown) {
      if (prev) this.setState({ prompt: null });
    } else if (!prev || prev.text !== shown.text || prev.agentId !== shown.agentId) {
      this.setState({ prompt: { agentId: shown.agentId, kind: shown.kind, text: shown.text } });
    }
  }

  openAnchor(id: string): void {
    const a = anchorById(this.anchors, id);
    if (!a) return;
    if (a.target.kind === 'decor') {
      this.enterBuild({ level: a.target.level });
      return;
    }
    this.setPanel(
      true,
      a.target.kind === 'tier'
        ? { kind: 'tier', tier: a.target.tier }
        : { kind: 'slot', id: a.target.slotId },
    );
  }

  private onSceneClick(x: number, y: number): void {
    if (this.player?.mode !== 'map' || this.build.isActive || this.upgradeRun || this.state.panel)
      return;
    const id = this.markers.anchorIdOf(this.scene.pick(x, y, this.markers.pickables()));
    if (id) this.openAnchor(id);
  }

  private persistUsage(): void {
    try {
      window.localStorage.setItem('crew.' + 'houseWorkUse', JSON.stringify(this.usage.toJSON()));
    } catch {
      // private window: the counts last until the house closes
    }
  }

  private async refreshNameplates(force = false): Promise<void> {
    const world = this.world;
    const director = this.director;
    const view = this.view;
    if (!world || !director || !view || world.rising) return;
    const agents = this.residents();
    const specs = chooseNameplates(agents, view.pins, this.usage, director.workSeats());
    const key = specs
      .map((s) => `${s.agentId}:${s.seat.itemUid}:${s.seat.slot}:${s.color}`)
      .join('|');
    if (!force && key === this.plateKey) return;
    this.plateKey = key;
    await world.setNameplates(
      specs.map((s) => ({ ...plateTransform(s.seat), level: s.seat.level, color: s.color })),
    );
    this.scene.wake();
  }

  get rig(): OverviewCamera {
    return this.scene.rig;
  }

  frameHouse(instant = false): void {
    const world = this.world;
    if (!world) return;
    // Frame the focused floor's slice of the house, not the whole tower
    this.scene.rig.frame(world.focusBox(world.focus, 2), instant, 1.02);
    this.scene.rig.setFocusLevel(world.focus, world.topLevel);
  }

  // frame the whole street.
  frameStreet(): void {
    this.scene.rig.frame({ minX: -10, maxX: 180, minY: -1, maxY: 12, minZ: -60, maxZ: 60 });
  }

  setFocus(focus: Focus): void {
    const world = this.world;
    if (!world) return;
    world.setFocus(focus);
    this.scene.rig.setFocusLevel(focus, world.topLevel);
    this.setState({ focus });
    this.director?.onFocus();
    this.updateLamps();
    this.scene.wake();
  }

  stepFloor(dir: 1 | -1): void {
    const next = stepFocus(this.state.focus, this.state.choices, dir);
    if (next !== this.state.focus) this.setFocus(next);
  }

  /** Tab: the cutaway of the floor the player is on, as a map with "you are here" */
  showMap(level: number): void {
    const world = this.world;
    if (!world) return;
    world.setPlayerView(null);
    this.scene.rig.reducedMotion = this.scene.reducedMotion;
    const choices = this.state.choices;
    const focus: Focus = choices.some((c) => c.focus === level) ? level : 0;
    this.setFocus(focus);
    this.frameHouse(true);
    this.scene.rig.snap();
    this.syncWorldView();
    this.updateLamps();
  }

  /** Back from the map: the player's view takes the floors over again */
  leaveMap(): void {
    this.world?.setViewHeight(0);
    this.scene.wake();
  }

  orbit(dir: 1 | -1): void {
    this.scene.rig.orbit(dir);
    this.syncWorldView();
    this.scene.wake();
  }

  cycleWallMode(): void {
    const world = this.world;
    if (!world) return;
    const next =
      WALL_MODES[(WALL_MODES.indexOf(world.wallMode) + 1) % WALL_MODES.length] ?? 'cutaway';
    world.setWallMode(next);
    this.setState({ wallMode: next });
    this.scene.wake();
  }

  private syncWorldView(): void {
    const world = this.world;
    if (!world) return;
    world.setYawIndex(((this.scene.rig.step % 4) + 4) % 4);
    this.setState({ yawIndex: this.scene.rig.step });
  }

  private onCamera(): void {
    if (!this.scene.isOverview) return;
    this.world?.setViewHeight(this.scene.rig.currentViewHeight);
    this.director?.onCamera();
  }

  private onDoubleClick(x: number, y: number): void {
    this.director?.onDoubleClick(x, y);
  }

  readonly timing = { world: 0, player: 0, director: 0 };

  private frame(dt: number, now: number): void {
    this.frames++;
    const t0 = performance.now();
    const world = this.world;
    if (this.keys.size > 0) this.panFromKeys(dt);
    this.lampClock += dt;
    if (this.lampClock > 0.6) {
      this.lampClock = 0;
      this.updateLamps();
    }
    if (world) {
      // the garden gates open for the user as they walk up to them
      world.viewer = this.player?.handlesKeys() ? this.player.local.feet : null;
      const moving = world.update(dt);
      const night = this.scene.lighting.night;
      world.setNight(night);
      world.setLampGlow(night);
      if (moving) this.scene.lighting.invalidateShadows();
    }
    const t1 = performance.now();
    this.player?.update(dt, now);
    if (this.bots && this.player)
      this.bots.update(dt, this.player.botProbe(), this.scene.reducedMotion);
    if (this.friends && this.player)
      this.friends.update(
        dt,
        this.scene.lighting.night,
        {
          snapshot: this.player.local.snapshot(),
          pitch: this.player.local.pitch,
          reduced: this.scene.reducedMotion,
          active: this.visible,
        },
        (id, closed) => this.player?.collision?.setGate(id, closed),
      );
    const outdoors = this.outdoors;
    if (outdoors) {
      // the horizon and the season's life belong to walking: the map floats the plate in the office
      // backdrop instead
      const walking = !this.scene.isOverview;
      outdoors.setEnabled(walking);
      outdoors.indoor = this.world?.indoorBoxes ?? [];
      if (walking)
        outdoors.update(
          dt,
          this.scene.currentHour(),
          this.scene.lighting.night,
          this.scene.camera.position,
          this.scene.reducedMotion,
        );
    }
    const t2 = performance.now();
    // (before the agents: the riders sit where the cars are now)
    this.drives.update(dt, !this.build.isActive && !this.upgradeRun && !this.director?.holding);
    this.director?.update(dt, now);
    this.deskClock += dt;
    if (this.deskClock > 0.5) {
      this.deskClock = 0;
      this.desks = this.deskStates();
    }
    const eye = this.player?.handlesKeys() ? this.player.local.feet : null;
    this.interior.update(dt, {
      night: this.scene.lighting.night,
      player: eye
        ? { x: eye.x, y: eye.y + 1.6, z: eye.z, level: this.player?.local.level ?? 0 }
        : null,
      desks: this.desks,
      reduced: this.scene.reducedMotion,
      fine: this.scene.budgetQuality === 'high',
    });
    this.gadgets.sync(world);
    this.gadgets.update(dt, {
      player:
        eye && this.player
          ? {
              x: eye.x,
              y: eye.y,
              z: eye.z,
              level: this.player.local.level,
              mode: this.player.local.mode,
            }
          : null,
      night: this.scene.lighting.night,
      reduced: this.scene.reducedMotion,
    });
    this.build.update(dt);
    this.tickUpgrade(now);
    this.tickExtras(dt, now);
    const t3 = performance.now();
    const k = 0.05;
    this.timing.world += (t1 - t0 - this.timing.world) * k;
    this.timing.player += (t2 - t1 - this.timing.player) * k;
    this.timing.director += (t3 - t2 - this.timing.director) * k;
  }

  private updateLamps(): void {
    const world = this.world;
    const plan = world?.plan;
    if (!world || !plan) return;
    const walking = this.player?.handlesKeys() ?? false;
    if (!walking && this.scene.lighting.night < 0.05) {
      this.scene.lighting.setLamps([]);
      return;
    }
    if (walking && this.player) {
      const feet = this.player.local.feet;
      const near = [
        ...this.player.lampPositions(),
        ...(this.scene.lighting.night > 0.05
          ? (this.world?.streetLamps() ?? this.neighborhood.lamps.map((l) => l.at)).map((l) => ({
              x: l.x,
              y: 3.3,
              z: l.z,
            }))
          : []),
      ]
        .sort(
          (a, b) => Math.hypot(a.x - feet.x, a.z - feet.z) - Math.hypot(b.x - feet.x, b.z - feet.z),
        )
        .slice(0, MAX_HOUSE_LAMPS);
      this.scene.lighting.setLamps(near);
      return;
    }
    const t = this.scene.rig.targetPoint;
    const street = (this.world?.streetLamps() ?? this.neighborhood.lamps.map((l) => l.at)).map(
      (l) => ({ x: l.x, y: 3.3, z: l.z }),
    );
    const lamps = [
      // the lamps the user bought that are on (floor, table, wall, and the garden posts)
      ...this.gadgets
        .litLamps()
        .filter((l) => l.outdoor || (levelVisible(l.level, world.focus) && world.focus !== 'all'))
        .map((l) => ({ x: l.x, y: l.y, z: l.z })),
      // the pendants of the floors showing, and the sconces, lanterns and canopies of the facade
      ...world
        .lightSources()
        // (no shadows: a pendant of the closed house would light the facade through the wall)
        .filter(
          (l) =>
            levelVisible(l.level, world.focus) &&
            ((l.kind !== 'pendant' && l.kind !== 'chandelier') || world.focus !== 'all'),
        )
        .map((l) => ({ x: l.x, y: l.y, z: l.z })),
      ...street,
    ]
      .sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z))
      .slice(0, MAX_HOUSE_LAMPS);
    this.scene.lighting.setLamps(lamps);
  }

  private panFromKeys(dt: number): void {
    const speed = this.scene.rig.currentViewHeight * PAN_SPEED * dt;
    let side = 0;
    let forward = 0;
    if (this.keys.has('arrowleft') || this.keys.has('a')) side -= speed;
    if (this.keys.has('arrowright') || this.keys.has('d')) side += speed;
    if (this.keys.has('arrowup') || this.keys.has('w')) forward += speed;
    if (this.keys.has('arrowdown') || this.keys.has('s')) forward -= speed;
    if (side !== 0 || forward !== 0) this.scene.rig.panKeys(side, forward);
  }

  private typing(e: KeyboardEvent): boolean {
    return isTyping(e);
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (this.disposed || this.typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (!this.visible || this.build.isActive || this.upgradeRun || this.state.panel) return;
    if (this.state.chat || this.state.board) return;
    if (this.player?.handlesKeys()) return;
    if (k === 'pageup') this.stepFloor(1);
    else if (k === 'pagedown') this.stepFloor(-1);
    else if (k === 'home') this.setFocus('all');
    else if (k === 'b') this.enterBuild();
    else if (k === 'p') this.enterBuild({ tab: 'shop' });
    else if (k === 'n') this.setBoard(true);
    else if (k === 'enter') this.openChat();
    else if (k === 'f') {
      if (!this.acceptPrompt()) return;
    } else if (k === 'h') this.setPanel(true);
    else if (k in ORBIT_KEYS) this.orbit(ORBIT_KEYS[k] as 1 | -1);
    else if (k === 'r' || k === '0') this.frameHouse();
    else if (k === 'v') this.frameStreet();
    else if (k === 't') this.cycleWallMode();
    else if (k === '+' || k === '=') this.scene.rig.zoom(0.8);
    else if (k === '-' || k === '_') this.scene.rig.zoom(1.25);
    else if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's'].includes(k)) {
      this.keys.add(k);
      this.scene.wake();
      e.preventDefault();
      return;
    } else return;
    e.preventDefault();
    this.scene.wake();
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key.toLowerCase());
  };

  private readonly handleBlur = (): void => {
    this.keys.clear();
  };

  private visible = true;
  /** The app window (AppState): minimized or closed, and closed to the tray */
  private windowHidden = false;
  private windowClosed = false;
  private unsubscribeApp: (() => void) | null = null;

  private watchWindow(): void {
    this.unsubscribeApp = window.crew.onStateChanged((state) => this.onAppState(state));
  }

  private onAppState(state: Pick<AppState, 'officeHidden' | 'officeClosed'>): void {
    const closed = state.officeClosed ?? false;
    if (state.officeHidden === this.windowHidden && closed === this.windowClosed) return;
    this.windowHidden = state.officeHidden;
    this.windowClosed = closed;
    this.syncShown();
  }

  private syncShown(): void {
    const away = !this.visible || this.windowHidden;
    const quiet = !this.visible || this.windowClosed;
    this.scene.setHidden(away);
    this.interior.hush(away, quiet);
    this.gadgets.hush(away, quiet);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.syncShown();
    if (visible) this.scene.start();
    this.director?.setVisible(visible);
    this.player?.setVisible(visible);
    this.bots?.setVisible(visible);
    this.friends?.suspend(visible);
    this.build.setVisible(visible);
    this.gadgets.setVisible(visible);
    if (!visible) this.keys.clear();
  }

  private watchSettings(): void {
    let last = settingsStore.get('graphics.quality');
    const apply = (): void => {
      const q = settingsStore.get('graphics.quality');
      if (q !== last) {
        last = q;
        this.scene.setQuality(q);
      }
      const mode = settingsStore.get('ui.reducedMotion');
      const os = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      const reduced = mode === 'on' || (mode === 'system' && os);
      this.scene.reducedMotion = reduced;
      this.scene.rig.reducedMotion = reduced;
      if (this.world) this.world.reducedMotion = reduced;
      this.player?.setReducedMotion(reduced);
    };
    apply();
    this.unsubscribeSettings = settingsStore.subscribeChanges(apply);
  }

  boardStand(distance: number): { x: number; z: number; facing: number } | null {
    const t = this.boardTargetFor(0);
    if (!t) return null;
    // `yaw` is the direction the screen faces (into the room); stand out in front of it and look
    // back at it
    return {
      x: t.x + Math.sin(t.yaw) * (distance - 0.3),
      z: t.z + Math.cos(t.yaw) * (distance - 0.3),
      facing: t.yaw + Math.PI,
    };
  }

  setHour(hour: number | null): void {
    this.scene.setHourOverride(hour);
  }

  dispose(): void {
    this.disposed = true;
    this.disconnectAlbum?.();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.unsubscribeHome?.();
    this.unsubscribeSettings?.();
    this.unsubscribeApp?.();
    this.unsubscribeGains?.();
    this.unsubscribeWallet?.();
    this.friends?.dispose();
    this.friends = null;
    this.bots?.dispose();
    this.bots = null;
    this.outdoors?.dispose();
    this.outdoors = null;
    this.markers.dispose();
    this.boardScreen.dispose();
    this.guide.dispose();
    this.gains?.dispose();
    this.gains = null;
    this.build.dispose();
    this.persistUsage();
    this.player?.dispose();
    this.interior.dispose();
    this.gadgets.dispose();
    this.player = null;
    this.director?.dispose();
    this.world?.dispose();
    this.lib.dispose();
    this.scene.dispose();
    this.listeners.clear();
    this.host.replaceChildren();
    this.cameraTarget.set(0, 0, 0);
  }
}
