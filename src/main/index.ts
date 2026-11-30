// main process entry point. It owns the app state, both windows, the hotkey and the database.

import {
  app,
  dialog,
  nativeImage,
  nativeTheme,
  Notification,
  powerMonitor,
  screen,
  session,
  shell,
  type BrowserWindow,
} from 'electron';
import { installAppMenu } from './appMenu';
import { installQuitGuard, type QuitGuard } from './quitGuard';
import { isLive } from '@shared/queue/types';
import { parseUiMode, windowLook, type UiMode } from '@shared/uiMode';
import { mkdirSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { ExternalDiscoverySummary } from '@shared/external';
import { EngineSessionMonitor } from './external/engines/EngineSessionMonitor';
import { pathToFileURL } from 'node:url';
import { ApprovalServer } from './approvals/ApprovalServer';
import { hookExec, removeStaleHookSettings, type HookExec } from './approvals/hookSettings';
import { writeHookLauncher } from './approvals/hookLauncher';
import { AgentManager } from './agents/AgentManager';
import { removeEndpointFile, endpointPath, writeEndpointFile } from './external/endpointFile';
import { externalHookCommand, resolveSettingsPath } from './external/claudeSettings';
import { ExternalHooksInstaller } from './external/hookInstaller';
import { MAX_SESSION_ALIASES } from '@shared/external';
import { HOUSE_ENABLED } from '@shared/features';
import { shimPath, writeShim } from './external/hookShim';
import { ExternalSessionManager } from './external/ExternalSessionManager';
import { ExternalSessionServer } from './external/ExternalSessionServer';
import { TranscriptTailer } from './external/TranscriptTailer';
import { HelperTranscripts } from './external/helperTranscript';
import { EMPTY_HELPER_TRANSCRIPT, findHelper, type HelperTranscript } from '@shared/helperAgents';
import { AgentDefinitions } from './external/agentDefs';
import { DiscoveryService } from './external/DiscoveryService';
import { TranscriptWatcher } from './external/TranscriptWatcher';
import { autoConnectFolders } from '@shared/connectChats';
import { findRoomForFolder, roomOfAgent } from '@shared/rooms';
import { SessionCatalogService } from './external/SessionCatalogService';
import { describeTranscript, folderContains } from './external/transcriptDiscovery';
import { EngineWatchers } from './external/engines/engineWatch';
import { transcriptRoot } from './external/transcriptPath';
import { checkClaudeSetup } from './agents/cli/setupCheck';
import { desktopDataDirsHere } from './agents/cli/locateClaude';
import { ensureShellPath, missingFromShellPath, shellPathAnswered } from './agents/cli/shellPath';
import { realScheduler } from './agents/Scheduler';
import { HandoffService } from './handoff/HandoffService';
import { createLiveRegistry, liveStatusMap } from './handoff/liveRegistry';
import { runFile } from './agents/cli/runFile';
import { HANDOFF_DESKTOP_ENABLED } from '@shared/sessionHandoff';
import { UsageMeter } from './agents/UsageMeter';
import { assetRoots, installAssetProtocol, registerAssetScheme } from './assets/assetProtocol';
import { appState } from './appState';
import { hookScriptPath } from './packagedPaths';
import { applyStoreUserData, isStoreEdition } from './storeFlavor';
import { applyLoginItem, wasOpenedAtLogin } from './loginItem';
import { DOWNLOAD_PAGE_URL, electronFetcher, lookForNewerVersion } from './versionCheck';
import { openFolder } from './openFolder';
import { AttentionBadge, AttentionWatch, dotBitmap } from './attention';
import { canHideToTray, createCrewTray, noticeOnce, trayModel, type CrewTray } from './tray';
import { nextNeeds } from '@shared/nextNeeds';
import { DoneWatch, openAgentFolder } from './doneWatch';
import { HotkeyManager, toggleMute, unregisterAllHotkeys } from './hotkey';
import { QuickChatReplies } from './quickChat/QuickChatReplies';
import { QuickChatWindow } from './quickChat/QuickChatWindow';
import { wrapQuickChatWindow } from './quickChat/quickChatElectron';
import { registerQuickStartIpc, sendQuickChatReply } from './quickChat/quickChatIpc';
import { defaultProjectParent } from './scratch/projectParent';
import { ScratchService } from './scratch/ScratchService';
import { callNoticeKey, showAgentNotification, showCallNotification } from './callNotification';
import { NoticeGate, noticePlace } from './noticeGate';
import { CallService } from './calls/CallService';
import { callsDevEnabled, registerCallsDevIpc } from './callsDev';
import { CollisionMonitor } from './collisions/CollisionMonitor';
import { TimelineRecorder } from './timeline/TimelineRecorder';
import { OffTrackService } from './offTrack/OffTrackService';
import { RunRecorder } from './runs/RunRecorder';
import { setGuardEvaluator } from './approvals/guard';
import { GuardService } from './guard/GuardService';
import { ReviewService } from './review/review';
import { TaskService } from './tasks/tasks';
import { createDevFakeGhFromEnv } from './github/devFakeGh';
import { GithubIntake } from './github/GithubIntake';
import { realCommandRunner } from './github/ghRunner';
import { PullRequestService } from './github/PullRequestService';
import type { GithubServices } from './github/services';
import { GithubStore } from './github/store';
import { NotesService } from './rooms/NotesService';
import { ProjectCreator } from './rooms/ProjectCreator';
import { RoomService } from './rooms/RoomService';
import { TemplateService } from './rooms/TemplateService';
import { isDisallowedWorkspace } from '@shared/paths';
import { MAX_AGENTS_PER_ROOM } from '@shared/agent';
import { comparablePath } from '@shared/paths';
import { currentBranch, repoRoot } from './git/git';
import { loadCatalog } from './home/catalogStore';
import { EconomyService } from './home/EconomyService';
import { agentCharacterId, bundledRosterIds } from './characterIds';
import { HomeService } from './home/HomeService';
import { Ledger } from './home/ledger';
import { RankService } from './home/RankService';
import { RoomStyleService } from './roomStyle/RoomStyleService';
import { broadcastRoomStyle, registerRoomStyleIpc } from './roomStyle/roomStyleIpc';
import { WrappedService } from './wrapped/WrappedService';
import { registerWrappedIpc, type WrappedIpcDeps } from './wrapped/wrappedIpc';
import { registerModulesIpc } from './modules/modulesIpc';
import { seedWrappedHistory, wrappedDevEnv } from './wrapped/wrappedDev';
import { registerHistoryExportIpc } from './historyExport/historyExportIpc';
import { DeliverableService } from './deliverables/DeliverableService';
import {
  broadcastDeliverables,
  broadcastNewDeliverables,
  registerDeliverablesIpc,
} from './deliverables/deliverablesIpc';
import { installDeliverableProtocol } from './deliverables/deliverableProtocol';
import { DeliverableRequestService } from './deliverableRequests/DeliverableRequestService';
import {
  broadcastDeliverableRequests,
  broadcastOverdueRequests,
  registerDeliverableRequestsIpc,
} from './deliverableRequests/deliverableRequestsIpc';
import { getHomeState } from './storage/home';
import { SnapshotService } from './git/snapshots';
import { StorageService } from './storage/StorageService';
import type { StorageFolderKey } from '@shared/storage';
import { prepareIsolatedWorkspace } from './git/worktrees';
import { HandoffEngine } from './handoffs/HandoffEngine';
import { QueueService, ownerPresent } from './queue/QueueService';
import { pathKey } from './handoffs/fileTracker';
import { Narrator } from './narration/Narrator';
import { extractZip } from './voice/extractZip';
import { installPermissionHandlers } from './voice/permissions';
import { STORE_VOICE_MESSAGE, VoiceSetup } from './voice/VoiceSetup';
import { Whisper } from './voice/whisper';
import { WorkflowRunner } from './workflows/WorkflowRunner';
import { workspaceLimited } from './workflows/usageLimited';
import { TriggerDispatcher } from './workflows/TriggerDispatcher';
import { TriggerSources } from './workflows/triggerSources';
import { runStage } from './workflows/stageExecutor';
import { makeFactsProvider } from './workflows/runFacts';
import { recapText } from './storage/workflows';
import type { Call } from '@shared/calls';
import { templateById } from '@shared/workflowGallery';
import { allowedCheckCommands } from '@shared/workflowCheck';
import { DEFAULT_GLOBAL_QUIET } from '@shared/workflowArming';
import { realFileOps, realWatch } from './handoffs/handoffFs';
import {
  broadcastAgentEvent,
  broadcastAgentsChanged,
  broadcastAgentUpdated,
  broadcastCollisions,
  broadcastGuardRules,
  broadcastHandoffs,
  broadcastQueue,
  broadcastHome,
  broadcastLedger,
  broadcastRank,
  broadcastNarration,
  broadcastAutomation,
  broadcastReviews,
  broadcastOffTrack,
  broadcastRooms,
  broadcastNotes,
  broadcastAgentTemplates,
  broadcastWorkflowNotice,
  broadcastScreenLock,
  broadcastSettings,
  broadcastSnapshots,
  broadcastState,
  broadcastTasks,
  broadcastGithub,
  broadcastVoiceStatus,
  broadcastWallet,
  broadcastWorkflowRuns,
  registerIpc,
  sendOverlayCursor,
  sendCallOpen,
  sendSelectAgent,
  sendOverlayForeground,
} from './ipc';
import { log, logError } from './log';
import { initLogging, type Logging } from './logging';
import { summarizeCli, type AppInfo } from '@shared/appInfo';
import { watchScreenLock } from './powerEvents';
import { SettingsService } from './settings';
import { registerFeedbackIpc } from './feedback/feedbackIpc';
import { registerMusicIpc } from './music/musicIpc';
import { testCommandFor } from '@shared/settings';
import { openStorage, type Db } from './storage';
import {
  SETTING_CLAUDE_CLI_PATH,
  SETTING_ENGINE_PATH,
  getSetting,
  getSessionId,
  getVrmPath,
} from './storage/agents';
import {
  OTHER_ENGINES,
  engineLabel,
  engineOf,
  type EngineStatusMap,
  type OtherEngineKind,
} from '@shared/engines';
import { checkEngineSetup } from './agents/engines/setup';
import { readOwnLimits } from './agents/engines/codexOwnLimits';
import type { EngineLaunch } from './agents/engines/launch';
import type { CliStatus } from '@shared/state';
import { CursorFeed } from './cursorFeed';
import type { ViewMode } from '@shared/home/ipc';
import {
  effectiveDeskVisible,
  isSnoozed,
  snoozeUntil,
  type HideMode,
  type Rect,
} from '@shared/overlay';
import { ForegroundWatcher, type ForegroundState } from './fullscreen';
import {
  OverlayManager,
  createOfficeWindow,
  StripManager,
  createQuickChatWindow,
  focusWindow,
  setOverlayFocus,
  watchWindowHidden,
} from './windows';

let officeWindow: BrowserWindow | null = null;
let overlays: OverlayManager | null = null;
let strip: StripManager | null = null;
// Which interface the windows draw (settings `ui.mode`)
let uiMode: UiMode = 'crew';
let db: Db | null = null;
let manager: AgentManager | null = null;
let handoffs: HandoffEngine | null = null;
let queue: QueueService | null = null;
let sessionHandoff: HandoffService | null = null;
const liveRegistry = createLiveRegistry();
let screenLocked = false;
let workflows: WorkflowRunner | null = null;
let dispatcher: TriggerDispatcher | null = null;
let triggerSources: TriggerSources | null = null;
let narrator: Narrator | null = null;
let snapshots: SnapshotService | null = null;
const STARTUP_CLEANUP_DELAY_MS = 3 * 60 * 1000;
let storageService: StorageService | null = null;
let collisions: CollisionMonitor | null = null;
let calls: CallService | null = null;
let doneWatch: DoneWatch | null = null;
let guard: GuardService | null = null;
let reviews: ReviewService | null = null;
let tasks: TaskService | null = null;
let github: GithubServices | null = null;
let timeline: TimelineRecorder | null = null;
let offTrack: OffTrackService | null = null;
let runs: RunRecorder | null = null;
let deliverables: DeliverableService | null = null;
let deliverableRequests: DeliverableRequestService | null = null;
let rooms: RoomService | null = null;
let quickChat: QuickChatWindow | null = null;
let quickReplies: QuickChatReplies | null = null;
let scratch: ScratchService | null = null;
let projects: ProjectCreator | null = null;
let notes: NotesService | null = null;
let agentTemplates: TemplateService | null = null;
let ledger: Ledger | null = null;
let economy: EconomyService | null = null;
let ranks: RankService | null = null;
let home: HomeService | null = null;
let roomStyle: RoomStyleService | null = null;
let wrapped: WrappedService | null = null;
let approvalServer: ApprovalServer | null = null;
let cursorFeed: CursorFeed | null = null;
let externalServer: ExternalSessionServer | null = null;
let externalSessions: ExternalSessionManager | null = null;
let transcriptTailer: TranscriptTailer | null = null;
// Reads helpers' own transcripts for their read-only panels (only when a window asks).
let helperTranscripts: HelperTranscripts | null = null;
let discovery: DiscoveryService | null = null;
let transcriptWatcher: TranscriptWatcher | null = null;
let engineWatchers: EngineWatchers | null = null;
/** Codex terminal sessions, read-only (external/engines/EngineSessionMonitor.ts) */
let engineMonitor: EngineSessionMonitor | null = null;
let sessionCatalog: SessionCatalogService | null = null;
let hooksInstaller: ExternalHooksInstaller | null = null;
let endpointFile: string | null = null;
let logging: Logging | null = null;
let foreground: ForegroundWatcher | null = null;
let snoozeTimer: NodeJS.Timeout | null = null;
let fullscreenDisplays = new Set<number>();
// The last foreground-window rectangle (physical px), so each overlay can be told where it is.
let lastForeground: ForegroundState['window'] = null;

let cliCheck: Promise<CliStatus> | null = null;

function checkCli(options: { refreshPath?: boolean } = {}): Promise<CliStatus> {
  const pathReady = ensureShellPath({ refresh: options.refreshPath === true });
  void checkEngines();
  cliCheck ??= pathReady
    .then(() => checkClaudeSetup({ override: db ? getSetting(db, SETTING_CLAUDE_CLI_PATH) : null }))
    .then((checked) => {
      // found, but would `claude` alone work in the user's terminal?
      const notOnPath =
        checked.installed && checked.path ? missingFromShellPath(checked.path) : null;
      const status: CliStatus = notOnPath ? { ...checked, notOnPath } : checked;
      appState.set({ cliStatus: status });
      log(
        `claude CLI: ${status.installed ? `${status.version ?? '?'} at ${status.path}` : 'not found'}, ` +
          `logged in: ${status.loggedIn}${status.error ? ` (${status.error})` : ''}` +
          (notOnPath ? ` (${notOnPath.dir} is not on the ${notOnPath.shell} PATH)` : ''),
      );
      if (!status.installed) {
        // so "not found" can be worked out from the log alone: where Crew looked, and with which
        // PATH
        log(
          `claude CLI: looked in ${status.checked?.length ?? 0} places ` +
            `(home ${homedir()}, login shell PATH ${process.platform === 'win32' ? 'not needed' : shellPathAnswered() ? 'read' : 'not read'})`,
        );
        for (const c of status.checked ?? []) {
          log(`claude CLI:   ${c.found ? 'found   ' : 'nothing '} ${c.place}`);
        }
        log(`claude CLI: PATH = ${process.env.PATH ?? ''}`);
      }
      return status;
    })
    .finally(() => {
      cliCheck = null;
    });
  return cliCheck;
}

function discoverySummary(): ExternalDiscoverySummary {
  const base = discovery?.summary() ?? { mode: 'ask' as const, hooksInstalled: false, folders: [] };
  const extra = engineMonitor?.countsFor(rooms?.list().map((r) => r.folder) ?? []) ?? [];
  if (extra.length === 0) return base;
  const folders = base.folders.map((f) => ({ ...f, names: [...f.names] }));
  for (const e of extra) {
    const same = folders.find((f) => f.folder === e.folder);
    if (same) {
      same.count += e.count;
      same.names = [...same.names, ...e.names].slice(0, 3);
    } else folders.push(e);
  }
  return { ...base, folders };
}

function readHelperTranscript(agentId: string, helperId: string): Promise<HelperTranscript> {
  const agent = manager?.get(agentId);
  if (!agent || !helperTranscripts || !findHelper(agent, helperId)) {
    return Promise.resolve(EMPTY_HELPER_TRANSCRIPT);
  }
  let sessionId: string | null = null;
  let cwd = agent.config.workspacePath;
  const ext = agent.config.external;
  if (agent.config.adapter === 'external') {
    if (ext && (ext.engine ?? 'claude-cli') === 'claude-cli') {
      sessionId = ext.sessionId;
      cwd = ext.cwd;
    }
  } else if (agent.config.adapter === 'claude-cli' && db) {
    try {
      sessionId = getSessionId(db, agentId);
    } catch {
      sessionId = null;
    }
  }
  if (!sessionId) return Promise.resolve(EMPTY_HELPER_TRANSCRIPT);
  return helperTranscripts.read({ sessionId, cwd, helperId });
}

const engineLaunches = new Map<OtherEngineKind, EngineLaunch | null>();
let enginesCheck: Promise<void> | null = null;

function checkEngines(): Promise<void> {
  enginesCheck ??= Promise.all(
    OTHER_ENGINES.map(async (engine) => {
      const override = db ? getSetting(db, SETTING_ENGINE_PATH[engine]) : null;
      await ensureShellPath();
      const { status, launch } = await checkEngineSetup(engine, { override });
      engineLaunches.set(engine, status.installed ? launch : null);
      log(
        `${engine}: ${status.installed ? `${status.version ?? '?'} at ${status.path}` : 'not found'}, ` +
          `signed in: ${status.signedIn === null ? 'unknown' : status.signedIn}${status.error ? ` (${status.error})` : ''}`,
      );
      return status;
    }),
  )
    .then((statuses) => {
      const engines: EngineStatusMap = {};
      for (const status of statuses) engines[status.engine] = status;
      appState.set({ engines });
    })
    .finally(() => {
      enginesCheck = null;
    });
  return enginesCheck;
}

// Versions, folders and the CLI status for the troubleshooting screen (no chat text, no secrets).
function getAppInfo(): AppInfo {
  const cli = appState.get().cliStatus;
  return {
    name: app.getName(),
    version: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
    paths: {
      exe: process.execPath,
      userData: app.getPath('userData'),
      logs: logging?.logsDir ?? join(app.getPath('userData'), 'logs'),
      crashDumps: logging?.crashDumpsDir ?? app.getPath('crashDumps'),
      assets: assetRoots().assets,
    },
    cli,
    cliSummary: summarizeCli(cli),
    previousSessionEndedUnexpectedly: logging?.previousSessionEndedUnexpectedly ?? false,
    storeEdition: isStoreEdition(),
  };
}

function openOwnFolder(dir: string): Promise<{ ok: true } | { ok: false; error: string }> {
  return openFolder(dir, {
    ensureDir: (path) => void mkdirSync(path, { recursive: true }),
    openPath: (path) => shell.openPath(path),
  });
}

function openLogsFolder(): Promise<{ ok: true } | { ok: false; error: string }> {
  return openOwnFolder(logging?.logsDir ?? join(app.getPath('userData'), 'logs'));
}

function openStorageFolder(which: StorageFolderKey) {
  const userData = app.getPath('userData');
  const dir =
    which === 'snapshots'
      ? join(userData, 'snapshots')
      : which === 'workspaces'
        ? join(userData, 'workspaces')
        : userData;
  return openOwnFolder(dir);
}

function openDataFolder(): Promise<{ ok: true } | { ok: false; error: string }> {
  return openOwnFolder(app.getPath('userData'));
}

const cursorPoint = (): Electron.Point => screen.getCursorScreenPoint();

function scratchFolder(): string {
  return join(app.getPath('userData'), 'scratch');
}

// The hotkey / toolbar switch. Pressing it while the buddies are hidden for a while brings them
// back.
let hotkeys: HotkeyManager | null = null;
let attentionBadge: AttentionBadge | null = null;
// Which events change who needs the user (most do not
const attentionWatch = new AttentionWatch();

function ownerInOffice(): boolean {
  const w = officeWindow;
  return (
    !!w &&
    !w.isDestroyed() &&
    w.isFocused() &&
    !w.isMinimized() &&
    appState.get().viewMode === 'office'
  );
}
const noticeGate = new NoticeGate({ ownerLooking: ownerInOffice });
// Where an agent works, for a notification's title: its room's name, else its folder.
function agentPlace(agentId: string): string | null {
  const config = manager?.get(agentId)?.config;
  return config ? noticePlace(config, (id) => rooms?.get(id)?.name) : null;
}
let tray: CrewTray | null = null;
let trayNote: Notification | null = null;
let quitGuard: QuitGuard | null = null;

function refreshTray(): void {
  if (!tray) return;
  const state = appState.get();
  tray.update(
    trayModel(manager?.list() ?? [], state.deskModeVisible && !isSnoozed(state, Date.now()), {
      pro: uiMode === 'pro',
    }),
  );
}

// "Jump to what needs you" (the hotkey and the tray): the agent that has waited longest, else just
// the office.
function jumpToNeeds(): void {
  const id = nextNeeds(manager?.list() ?? []);
  if (id) focusAgentInOffice(id);
  else focusWindow(officeWindow);
}

function toggleDeskMode(): void {
  const state = appState.get();
  if (isSnoozed(state, Date.now())) {
    appState.set({ deskSnoozeUntil: null, deskModeVisible: true });
    return;
  }
  appState.set({ deskModeVisible: !state.deskModeVisible });
}

function setFocusMode(on: boolean): void {
  log(`focus mode ${on ? 'on' : 'off'}`);
  appState.set({ focusMode: on });
}

function hideBuddies(mode: HideMode): void {
  const until = snoozeUntil(mode, new Date());
  log(`buddies hidden until ${new Date(until).toLocaleString()} (${mode})`);
  appState.set({ deskSnoozeUntil: until });
}

// Bring the overlays, the cursor feed, the fullscreen watcher and the snooze timer in line with the
// state
function applyDeskVisibility(settings: SettingsService): void {
  const state = appState.get();
  const visible = effectiveDeskVisible(state, Date.now());
  const hideForFullscreen = settings.getAll()['desk.hideInFullscreen'];
  const hidden = hideForFullscreen ? fullscreenDisplays : new Set<number>();
  overlays?.setVisible(visible && uiMode !== 'pro', hidden);
  strip?.setVisible(visible && uiMode === 'pro', hidden);
  cursorFeed?.setVisible(visible && uiMode !== 'pro'); // the strip has no buddies to follow the cursor
  if (visible) foreground?.start();
  else foreground?.stop();
  if (snoozeTimer) clearTimeout(snoozeTimer);
  snoozeTimer = null;
  if (typeof state.deskSnoozeUntil === 'number' && state.deskSnoozeUntil > Date.now()) {
    const wait = Math.min(2 ** 31 - 1, state.deskSnoozeUntil - Date.now() + 250);
    snoozeTimer = setTimeout(() => appState.set({ deskSnoozeUntil: null }), wait);
  }
}

// The foreground changed
function onForegroundChange(state: ForegroundState, settings: SettingsService): void {
  const next = new Set<number>();
  if (state.fullscreen && state.monitor) {
    const dip = screen.screenToDipRect(null, {
      x: state.monitor.left,
      y: state.monitor.top,
      width: state.monitor.right - state.monitor.left,
      height: state.monitor.bottom - state.monitor.top,
    });
    next.add(
      screen.getDisplayNearestPoint({ x: dip.x + dip.width / 2, y: dip.y + dip.height / 2 }).id,
    );
  }
  const changed =
    next.size !== fullscreenDisplays.size || [...next].some((id) => !fullscreenDisplays.has(id));
  fullscreenDisplays = next;
  lastForeground = state.window;
  if (changed) {
    log(
      next.size > 0
        ? 'fullscreen app in front: overlay hidden'
        : 'fullscreen app gone: overlay back',
    );
    appState.set({ deskFullscreenHidden: next.size > 0 });
  }
  applyDeskVisibility(settings);
  sendForeground();
}

// Tell every overlay where the foreground window is (position only), in its own coordinates.
function sendForeground(): void {
  for (const t of overlays?.targets() ?? []) {
    let rect: Rect | null = null;
    if (lastForeground) {
      const dip = screen.screenToDipRect(null, {
        x: lastForeground.left,
        y: lastForeground.top,
        width: lastForeground.right - lastForeground.left,
        height: lastForeground.bottom - lastForeground.top,
      });
      const r = {
        x: dip.x - t.bounds.x,
        y: dip.y - t.bounds.y,
        width: dip.width,
        height: dip.height,
      };
      // Only windows that overlap this display matter here
      if (r.x < t.bounds.width && r.y < t.bounds.height && r.x + r.width > 0 && r.y + r.height > 0)
        rect = r;
    }
    sendOverlayForeground(t.win, rect);
  }
}

function answerCall(call: Call): void {
  if (manager?.get(call.agentId)) {
    focusAgentInOffice(call.agentId);
    return;
  }
  appState.set({ viewMode: 'office' });
  focusWindow(officeWindow);
}

function openCallInOffice(agentId: string): void {
  if (!manager?.get(agentId)) return;
  appState.set({ viewMode: 'office' });
  focusWindow(officeWindow);
  sendCallOpen(officeWindow, agentId);
}

function setViewMode(mode: ViewMode): void {
  // Crew House is switched off for now (shared/features.ts): every way in lands on the office
  const next: ViewMode = HOUSE_ENABLED && uiMode !== 'pro' ? mode : 'office';
  appState.set({ viewMode: next });
  if (next === 'house') focusWindow(officeWindow);
}

function toggleViewMode(): void {
  setViewMode(appState.get().viewMode === 'house' ? 'office' : 'house');
}

function focusAgentInOffice(agentId: string): void {
  appState.set({ viewMode: 'office' });
  focusWindow(officeWindow);
  sendSelectAgent(officeWindow, agentId);
}

function openDatabase(): void {
  const file = join(app.getPath('userData'), 'crew.db');
  try {
    const storage = openStorage(file);
    db = storage.db;
    appState.set({ sqlite: { driver: db.driver, schemaVersion: storage.schemaVersion } });
    log(`database ready: ${db.driver}, schema v${storage.schemaVersion}, ${file}`);
  } catch (error) {
    logError('database failed to open:', error);
    appState.set({
      sqlite: {
        driver: 'unavailable',
        schemaVersion: 0,
        error: error instanceof Error ? error.message : String(error),
      },
    });
  }
}

async function startApprovalServer(): Promise<
  | {
      registerTurn: ApprovalServer['registerTurn'];
      url: string;
      token: string;
      hookCommand: HookExec;
      hookSetsRunAsNode?: boolean;
      instructions?: { command: HookExec; url: string };
    }
  | undefined
> {
  try {
    removeStaleHookSettings(tmpdir());
    const server = new ApprovalServer({
      onUnmatched: (i) =>
        log(
          `hook call matched no running turn (agent ${i.agentId}, turn ${i.turnId}${i.staleTurn ? ', an older turn' : ''}): left to the CLI`,
        ),
    });
    await server.start();
    approvalServer = server;
    const script = hookScriptPath(__dirname, 'crewHook');
    log(`approval server listening on ${server.url}`);
    const launcherDir = join(app.getPath('userData'), 'hooks');
    const launch = (name: string, scriptFile: string): HookExec | null => {
      try {
        return writeHookLauncher(launcherDir, name, process.execPath, scriptFile);
      } catch (error) {
        logError('could not write the hook launcher; using the direct command:', error);
        return null;
      }
    };
    const mainLauncher = launch('crew-hook', script);
    const instructionsScript = hookScriptPath(__dirname, 'instructionsHook');
    const wantInstructions = process.env.CREW_INSTRUCTIONS_HOOK === '1';
    const instructionsLauncher = wantInstructions
      ? launch('crew-instructions-hook', instructionsScript)
      : null;
    const instructions = wantInstructions
      ? {
          command: instructionsLauncher ?? hookExec(process.execPath, instructionsScript),
          url: server.instructionsUrl,
        }
      : undefined;
    const setsRunAsNode =
      mainLauncher !== null && (!wantInstructions || instructionsLauncher !== null);
    return {
      registerTurn: (agentId, turnId, handler, observers) =>
        server.registerTurn(agentId, turnId, handler, observers),
      url: server.url,
      token: server.token,
      hookCommand: mainLauncher ?? hookExec(process.execPath, script),
      ...(setsRunAsNode ? { hookSetsRunAsNode: true } : {}),
      ...(instructions ? { instructions } : {}),
    };
  } catch (error) {
    logError('approval server failed to start:', error);
    return undefined;
  }
}

function warmSnapshots(): void {
  for (const agent of manager?.list() ?? []) {
    if (agent.config.adapter !== 'mock') void snapshots?.warm(agent.config.workspacePath);
  }
}

function ownAgentIds(agents: readonly { config: { id: string; adapter: string } }[]): string[] {
  return agents.filter((a) => a.config.adapter !== 'external').map((a) => a.config.id);
}

function startEconomy(isPro: () => boolean): void {
  if (!db) return;
  const database = db;
  try {
    ledger = new Ledger({ db: database });
    // Ranks read the lifetime total the ledger adds up to; they pay and spend nothing
    ranks = new RankService({ db: database, isHidden: isPro });
    ranks.start();
    ledger.onChange((change) => {
      broadcastWallet({ wallet: change.wallet, gains: change.gains });
      broadcastLedger(change.appended);
      const rank = ranks?.onGains(change.gains);
      if (rank) broadcastRank(rank);
    });
    economy = new EconomyService({
      db: database,
      ledger,
      getComfort: () => getHomeState(database)?.comfort ?? 0,
    });
  } catch (error) {
    logError('economy failed to start:', error);
    ledger = null;
    economy = null;
    ranks = null;
  }
}

function hasSavedVrm(database: Db, agentId: string): boolean {
  try {
    return getVrmPath(database, agentId) !== null;
  } catch {
    return false;
  }
}

function startRoomStyle(): void {
  if (!db || !ledger || !rooms) return;
  roomStyle = new RoomStyleService({
    db,
    ledger,
    roomIds: () => rooms?.list().map((r) => r.id) ?? [],
    onChanged: broadcastRoomStyle,
  });
}

function startHome(): void {
  if (!db || !ledger) return;
  const database = db;
  const loaded = loadCatalog(join(assetRoots().assets, 'catalog', 'catalog.json'));
  if (!loaded.ok) {
    log(`home unavailable: ${loaded.error}`);
    return;
  }
  try {
    const service = new HomeService({
      db,
      ledger,
      catalog: loaded.store,
      getAgents: () =>
        (manager?.list() ?? [])
          .filter((a) => a.config.adapter !== 'external')
          .map((a) => ({
            id: a.config.id,
            name: a.config.name,
            // The agent's real roster id (agents.character_id); a picked VRM exports as the generic
            // custom id
            characterId: agentCharacterId(a.config.characterId, hasSavedVrm(database, a.config.id)),
            visual: a.visual,
          })),
      rosterIds: bundledRosterIds(assetRoots().assets),
      getTasksDoneToday: () => economy?.doneTurnsToday() ?? 0,
      onComfort: (comfort) => economy?.comfortChanged(comfort),
      onChanged: (view) => {
        broadcastHome(view);
      },
      log,
    });
    service.start();
    home = service;
    log(`home ready: catalog ${loaded.store.version}, ${loaded.store.items.length} items`);
  } catch (error) {
    logError('home failed to start:', error);
    home = null;
  }
}

function wrappedService(): WrappedService | null {
  if (!db) return null;
  const database = db;
  wrapped ??= new WrappedService({
    db: database,
    runs: { wrappedRows: () => runs?.wrappedRows() ?? { rows: [], historyFull: false } },
    roomLevels: () => {
      const live = new Set(rooms?.list().map((r) => r.id) ?? []);
      const levels: Record<string, number> = {};
      for (const [id, style] of Object.entries(roomStyle?.getView().rooms ?? {}))
        if (live.has(id)) levels[id] = style.level;
      return levels;
    },
  });
  return wrapped;
}

function wrappedDevDeps(): WrappedIpcDeps['dev'] {
  const env = wrappedDevEnv(app.isPackaged);
  if (!env) return null;
  log('CREW_WRAPPED_DEV: wrapped:dev-seed is registered (this run only; not for real use)');
  return {
    env,
    agents: () =>
      (manager?.list() ?? []).map((a) => ({
        id: a.config.id,
        name: a.config.name,
        roomId: a.config.roomId ?? null,
        terminal: a.config.adapter === 'external',
      })),
    seed: (kind, agents) => (db ? seedWrappedHistory(db, kind, agents, Date.now()) : 0),
  };
}

// create the manager that runs every agent.
function startAgents(
  approvals: Awaited<ReturnType<typeof startApprovalServer>>,
  settings: SettingsService,
): void {
  if (!db) return;
  const workspaceRoot = join(app.getPath('userData'), 'workspaces');
  // no starter agent: a new install starts empty and the first-run welcome creates the first one.

  snapshots = new SnapshotService({
    db,
    shadowRoot: join(app.getPath('userData'), 'snapshots'),
    getAgent: (id) => {
      const state = manager?.get(id);
      return state ? { workspacePath: state.config.workspacePath, busy: state.busy } : undefined;
    },
    isWorkspaceBusy: (path) =>
      manager
        ?.list()
        .some(
          (a) => a.busy && pathKey(resolve(a.config.workspacePath)) === pathKey(resolve(path)),
        ) ?? false,
    onChanged: broadcastSnapshots,
  });
  // Disk use (Settings > Storage) and the cleanups inside Crew's own folders
  const snapshotsForStorage = snapshots;
  storageService = new StorageService({
    userData: app.getPath('userData'),
    shadowRoot: join(app.getPath('userData'), 'snapshots'),
    workspaceRoot,
    agents: () =>
      (manager?.list() ?? []).map((a) => ({
        id: a.config.id,
        workspacePath: a.config.workspacePath,
        worktreeOf: a.config.worktreeOf ?? null,
      })),
    roomFolders: () => (rooms?.list() ?? []).map((r) => r.folder),
    shadowHash: (path) => snapshotsForStorage.workspaceHash(path),
    collectShadow: (path, options) => snapshotsForStorage.collectGarbage(path, options),
    isShadowBusy: (dir) => snapshotsForStorage.isShadowBusy(dir),
  });
  const startupCleanup = setTimeout(() => {
    // Not while anything runs
    if (!manager || manager.list().some((a) => a.busy)) return; // the next start tries again
    void storageService
      ?.removeOrphanShadows()
      .catch((error) => logError('storage cleanup:', error));
  }, STARTUP_CLEANUP_DELAY_MS);
  startupCleanup.unref();
  // Collision alerts (B2): two agents writing the same file. Never starts anything.
  collisions = new CollisionMonitor({
    getAgent: (id) => {
      const state = manager?.get(id);
      return state
        ? {
            workspacePath: state.config.workspacePath,
            ...(state.config.worktreeOf ? { worktreeOf: state.config.worktreeOf } : {}),
          }
        : undefined;
    },
    onChanged: (state) => {
      broadcastCollisions(state);
      calls?.collisionsChanged(state); // a new collision may ring (never starts anything)
    },
    stopAgent: (id) => manager?.stop(id),
    worktreeRootOf: (workspace) => repoRoot(workspace),
  });

  // guard rules (C2): the user's protected paths, blocked commands and turn budget.
  guard = new GuardService({
    db,
    getAgent: (id) => {
      const state = manager?.get(id);
      return state
        ? {
            name: state.config.name,
            workspacePath: state.config.workspacePath,
            ...(state.config.worktreeOf ? { worktreeOf: state.config.worktreeOf } : {}),
          }
        : undefined;
    },
    onRulesChanged: broadcastGuardRules,
  });
  const guardService = guard;
  setGuardEvaluator((request) => guardService.evaluate(request));

  // Rooms (B7), pinned notes (B9) and agent templates (B8): rows only
  const workspaceRules = {
    tmpdir: [tmpdir(), process.env.TEMP, process.env.TMP, process.env.TMPDIR],
    userData: app.getPath('userData'),
    // the scratch room's own folder ("Just ask") is the one place under the data folder an agent
    // may work
    allow: [scratchFolder()],
  };
  const roomService = new RoomService({
    db,
    onChanged: (list) => {
      broadcastRooms(list);
      void engineMonitor?.scanNow();
      void discovery?.scanNow();
      // a new room shows the user's level at once (the window's view was read before the room
      // existed)
      if (roomStyle) broadcastRoomStyle(roomStyle.getView());
    },
    agentCount: (roomId) =>
      (manager?.list() ?? []).filter(
        (a) => a.config.adapter !== 'external' && a.config.roomId === roomId,
      ).length,
  });
  rooms = roomService;
  timeline = new TimelineRecorder({ db });
  // The Run view's record of each turn: reads the same events, writes rows, starts nothing
  runs = new RunRecorder({
    db,
    describe: (agentId) => {
      const state = manager?.get(agentId);
      return state
        ? {
            agentName: state.config.name,
            roomId: roomOfAgent(state, rooms?.list() ?? []),
            terminal: state.config.adapter === 'external',
            engine: engineOf(state.config) ?? state.config.adapter,
          }
        : null;
    },
  });
  // The Deliverables space
  deliverables = new DeliverableService({
    db,
    describe: (agentId) => {
      const state = manager?.get(agentId);
      return state
        ? {
            agentName: state.config.name,
            engine: engineOf(state.config) ?? state.config.adapter,
            roomId: roomOfAgent(state, rooms?.list() ?? []),
            workspacePath: state.config.workspacePath,
            terminal: state.config.adapter === 'external',
          }
        : null;
    },
    roomName: (roomId) => rooms?.get(roomId)?.name ?? null,
    roomFolder: (roomId) => rooms?.get(roomId)?.folder ?? null,
    roomOfFolder: (folder) => findRoomForFolder(rooms?.list() ?? [], folder)?.id ?? null,
    roomNamed: (name) => {
      const named = (rooms?.list() ?? []).filter((r) => r.name === name);
      return named.length === 1 ? named[0].id : null;
    },
    roots: () => [
      ...(rooms?.list() ?? []).map((r) => r.folder),
      ...(manager?.list() ?? []).map((a) => a.config.workspacePath),
    ],
    repliesDir: join(app.getPath('userData'), 'deliverables', 'replies'),
    messagesOf: (agentId) => manager?.getMessages(agentId) ?? [],
    recentTurns: () =>
      (runs?.list({}) ?? []).slice(0, 120).map((t) => ({
        agentId: t.agentId,
        agentName: t.agentName,
        turnId: t.turnId,
        at: t.startedAt,
        files: t.files,
      })),
    onChanged: (list) => {
      broadcastDeliverables(list);
      deliverableRequests?.reconcile(list.items); // a file that meets a request marks it delivered (rows only)
    },
    onNew: (items) => {
      broadcastNewDeliverables(items);
      economy?.deliverablesProduced(items.length); // the first-deliverable thank-you (a count, never a trigger)
    },
  });
  // Requests for a deliverable: the user's asks ("a report from Maya by 5 pm")
  deliverableRequests = new DeliverableRequestService({
    db,
    scheduler: realScheduler,
    describeAgent: (agentId) => {
      const state = manager?.get(agentId);
      return state && state.config.adapter !== 'external'
        ? { name: state.config.name, roomId: state.config.roomId ?? null }
        : null;
    },
    items: () => deliverables?.list().items ?? [],
    onChanged: broadcastDeliverableRequests,
    onOverdue: broadcastOverdueRequests,
  });
  // "Tell me when it's done": one local notification for a watched agent; fixed text, never starts
  // anything
  doneWatch = new DoneWatch({
    getName: (id) => manager?.get(id)?.config.name,
    getPlace: agentPlace,
    onChanged: (ids) => appState.set({ doneWatch: ids }),
    focusAgent: focusAgentInOffice,
    notify: (title, body, onClick, key) => {
      if (noticeGate.admit(key)) showAgentNotification({ title, body }, onClick);
    },
  });
  // Calls: an agent rings you when a FACT says a person is needed.
  calls = new CallService({
    scheduler: realScheduler,
    settings: () => settings.getAll(),
    getAgent: (id) => {
      const state = manager?.get(id);
      return state ? { name: state.config.name, adapter: state.config.adapter } : undefined;
    },
    onChanged: (state) => appState.set({ calls: state }),
    log: (line) => timeline?.record({ ...line, kind: 'call' }),
    onAnswer: answerCall,
    notify: (call) =>
      noticeGate.admit(callNoticeKey(call))
        ? showCallNotification(call, agentPlace(call.agentId), () => calls?.answer(call.id))
        : undefined,
  });
  offTrack = new OffTrackService({
    isEnabled: () => settings.getAll()['monitor.offTrack'],
    getAgent: (id) => manager?.get(id),
    onChanged: (alerts) => {
      broadcastOffTrack(alerts);
      calls?.offTrackChanged(alerts);
    },
    // a live check cannot wait ten minutes for a stall: a dev build may shorten the limit (never a
    // packaged app)
    ...(!app.isPackaged && Number(process.env.CREW_OFFTRACK_STALL_QUIET_MS) > 0
      ? {
          stall: { quietMs: Number(process.env.CREW_OFFTRACK_STALL_QUIET_MS) },
          tickMs: Number(process.env.CREW_OFFTRACK_TICK_MS) || 3000,
        }
      : {}),
  });
  offTrack.start();
  roomService.assignOrphans();
  notes = new NotesService({
    db,
    getRoom: (id) => roomService.get(id),
    onChanged: broadcastNotes,
  });
  agentTemplates = new TemplateService({ db, onChanged: broadcastAgentTemplates });

  const meter = new UsageMeter((usage) => appState.set({ usage }));
  manager = new AgentManager({
    liveRegistry,
    onSessionCopied: (sessionId) => externalSessions?.releaseSession(sessionId),
    onExternalRename: (agentId, name) =>
      // a Codex session belongs to the engine monitor, a Claude Code one to the session manager
      engineMonitor?.renameSession(agentId, name) ??
      externalSessions?.renameSession(agentId, name) ?? { ok: false, error: 'Crew is starting.' },
    rooms: {
      has: (id) => roomService.has(id),
      folderOf: (id) => roomService.get(id)?.folder ?? null,
      peekFor: (config) => roomService.peekFor(config),
      resolveFor: (config) => roomService.resolveFor(config),
    },
    db,
    meter,
    workspaceRoot,
    onEvent: (message) => {
      broadcastAgentEvent(message);
      if (attentionWatch.changed(message.agent)) {
        attentionBadge?.poke(() => manager?.list() ?? []); // an approval, an error, or an answer: the taskbar's dot
        refreshTray(); // and the tray's
      }
      narrator?.handleEvent(message.event, message.agent); // template lines only, never a turn
      handoffs?.handleEvent(message.event); // file reads/writes, turn ends (queued handoffs)
      queue?.handleEvent(message.event);
      workflows?.handleEvent(message.event);
      triggerSources?.handleEvent(message.event);
      collisions?.handleEvent(message.event); // two agents writing one file
      timeline?.handleEvent(message.event);
      runs?.handleEvent(message.event);
      deliverables?.handleEvent(message.event);
      quickReplies?.handleEvent(message.event);
      guard?.handleEvent(message.event); // remembers what the guard blocked
      reviews?.handleEvent(message.event); // a finished turn with changed files becomes a review item
      tasks?.handleEvent(message.event); // the end of an assigned card's turn finishes the card
      economy?.handleEvent(message.event);
      doneWatch?.handleEvent(message.event);
      calls?.handleEvent(message.event); // facts that make an agent ring you (never starts anything)
      offTrack?.handleEvent(message.event);
    },
    onAgentUpdated: (agent) => {
      broadcastAgentUpdated(agent);
      attentionBadge?.poke(() => manager?.list() ?? []);
      refreshTray();
    },
    onAgentsChanged: (agents) => {
      broadcastAgentsChanged(agents);
      attentionBadge?.poke(() => manager?.list() ?? agents);
      refreshTray();
      handoffs?.agentsChanged(agents.map((a) => a.config.id));
      queue?.agentsChanged(agents.map((a) => a.config.id)); // a removed agent's queue is cancelled
      economy?.agentsChanged(ownAgentIds(agents)); // first hire, full house
      home?.agentsChanged(); // a removed agent's pin is dropped
      workflows?.agentsChanged(agents.map((a) => a.config.id));
      triggerSources?.handleAgentsChanged(
        agents.map((a) => ({ id: a.config.id, name: a.config.name, adapter: a.config.adapter })),
      ); // a terminal session that left has finished (a report only)
      collisions?.agentsChanged(agents.map((a) => a.config.id));
      timeline?.agentsChanged(agents.map((a) => a.config.id));
      offTrack?.agentsChanged(agents.map((a) => a.config.id));
      runs?.agentsChanged(agents.map((a) => a.config.id)); // a removed agent's own turns go (a terminal session's stay)
      doneWatch?.agentsChanged(agents.map((a) => a.config.id));
      calls?.agentsChanged(
        agents.map((a) => ({
          id: a.config.id,
          name: a.config.name,
          adapter: a.config.adapter,
          engine: engineLabel(a.config),
        })),
      );
      for (const task of tasks?.list() ?? []) {
        if (task.agentId && !agents.some((a) => a.config.id === task.agentId))
          tasks?.agentRemoved(task.agentId);
      }
      warmSnapshots(); // a new agent's folder is hashed in the background
    },
    cli: {
      getCliPath: () => {
        const status = appState.get().cliStatus;
        return status?.installed ? status.path : null;
      },
      onAuthProblem: () => void checkCli(),
      getTestCommand: (workspacePath) => testCommandFor(settings.getAll(), workspacePath),
      getAllowApiKey: () => settings.getAll()['agents.allowApiKey'],
      ...(approvals ? { approvals } : {}),
    },
    // Codex agents: their own CLI, started only by startTurn (never approved step by step in Crew)
    engines: {
      getLaunch: (engine) => engineLaunches.get(engine) ?? null,
      onAuthProblem: () => void checkEngines(),
      readLimits: (_engine, sessionId) =>
        readOwnLimits(process.env.CODEX_HOME?.trim() || join(homedir(), '.codex'), sessionId),
    },
    ensureWorkspace: (path) => void mkdirSync(path, { recursive: true }),
    // A Claude Code agent on a git project gets its own worktree unless the user turned that off.
    isolate: prepareIsolatedWorkspace,
    beforeTurn: {
      applies: (config) => config.adapter !== 'mock',
      run: ({ agentId, turnId, workspacePath, signal }) =>
        snapshots?.snapshot(agentId, turnId, workspacePath, { signal }) ?? Promise.resolve(),
    },
    isWorkspaceLocked: (path) => snapshots?.isRewinding(path) ?? false,
    // The user's turn budget: a refused attempt starts nothing
    turnGate: {
      check: (id) => guardService.checkTurn(id),
      sessionReset: (id) => guardService.resetSession(id),
    },
    // A real agent must work in one of the user's project folders, not a temp or scratchpad folder.
    workspaceRules,
  });
  const startedManager = manager;
  projects = new ProjectCreator({
    rooms: roomService,
    notes,
    agents: {
      createAgentIsolated: (raw) => startedManager.createAgentIsolated(raw),
      // the user's own agents in the room of this folder (a new project's room has none yet)
      ownCount: (folder) => {
        const room = roomService
          .list()
          .find((r) => comparablePath(r.folder) === comparablePath(folder));
        if (!room) return 0;
        return startedManager
          .list()
          .filter((a) => a.config.adapter !== 'external' && a.config.roomId === room.id).length;
      },
    },
    isDisallowedFolder: (path) => isDisallowedWorkspace(path, workspaceRules),
    maxAgents: MAX_AGENTS_PER_ROOM,
  });
  // The scratch room ("Just ask"): one room and one agent in a Crew-owned folder, made on first use
  scratch = new ScratchService({
    folder: scratchFolder(),
    rooms: roomService,
    agents: startedManager,
    cliReady: () => {
      const cli = appState.get().cliStatus;
      return cli !== null && cli.installed && cli.loggedIn;
    },
    ensureFolder: (path) => void mkdirSync(path, { recursive: true }),
    log,
  });
  setTimeout(warmSnapshots, 5000).unref(); // not during startup
  const startManager = manager;
  const snapshotService = snapshots;
  const agentView = (id: string) => {
    const state = startManager.get(id);
    return state
      ? {
          name: state.config.name,
          adapter: state.config.adapter,
          workspacePath: state.config.workspacePath,
          busy: state.busy,
          ...(state.config.worktreeOf ? { worktreeOf: state.config.worktreeOf } : {}),
          ...(state.config.baseBranch !== undefined ? { baseBranch: state.config.baseBranch } : {}),
        }
      : undefined;
  };
  // Review desk (B3): a finished turn with changed files becomes a review item
  reviews = new ReviewService({
    db,
    snapshots: snapshotService,
    getAgent: agentView,
    agents: startManager,
    onChanged: (items) => {
      broadcastReviews(items);
      triggerSources?.handleReviews(items); // review accepted / sent back / new (a report only)
      economy?.reviewsChanged(items); // Beans for an accepted review
    },
  });
  const githubStore = new GithubStore(db);
  const fakeGh = createDevFakeGhFromEnv(process.env, app.isPackaged, realCommandRunner);
  const ghRunner = fakeGh?.runner ?? realCommandRunner;
  // Task inbox (B5): a card dragged onto a character starts one turn, started by the drop
  tasks = new TaskService({
    db,
    github: {
      cardOf: (id) => githubStore.view(id),
      edited: (id) => githubStore.markEdited(id),
      removed: (id) => githubStore.dismiss(id),
    },
    getAgent: (id) => {
      const view = agentView(id);
      return view ? { adapter: view.adapter, busy: view.busy } : undefined;
    },
    agents: startManager,
    onChanged: (items) => {
      broadcastTasks(items);
      triggerSources?.handleTasks(items); // a finished task card (a report only)
    },
  });
  const taskService = tasks;
  github = {
    store: githubStore,
    openExternal: (url) => shell.openExternal(url),
    intake: new GithubIntake({
      runner: ghRunner,
      store: githubStore,
      rooms: () => roomService.list().map((r) => ({ id: r.id, name: r.name, folder: r.folder })),
      tasks: taskService,
      scheduler: realScheduler,
      now: Date.now,
      cwd: tmpdir(),
      onChanged: broadcastGithub,
      fake: fakeGh !== null,
    }),
    pullRequests: new PullRequestService({
      runner: ghRunner,
      store: githubStore,
      getReview: (id) => reviews?.get(id) ?? null,
      getAgent: agentView,
      gh: () => github?.intake.getState().gh ?? { state: 'missing' },
    }),
  };
  handoffs = new HandoffEngine({
    agents: manager,
    scheduler: realScheduler,
    fileOps: realFileOps,
    watch: realWatch,
    onWatchedWrite: (agentId, absPath) => {
      collisions?.noteWrite(agentId, absPath);
      deliverables?.noteWatchedWrite(agentId, absPath); // a file a shell command made (a plot, a render, a PDF)
    },
    onChanged: (list) => {
      broadcastHandoffs(list);
      narrator?.handleHandoffs(list); // "Sending this to X" / "Got it from Y"
      economy?.handoffsChanged(list);
    },
  });
  // The message queue: messages the user queued for a busy agent.
  queue = new QueueService({
    db,
    agents: manager,
    scheduler: realScheduler,
    onChanged: broadcastQueue,
    present: () => ownerPresent(powerMonitor.getSystemIdleTime(), screenLocked),
    quiet: () => {
      const all = settings.getAll();
      return {
        enabled: all['workflows.quietHours'],
        start: all['workflows.quietStart'],
        end: all['workflows.quietEnd'],
      };
    },
    log,
  });
  queue.start();
  // "Open in terminal" / "Open in Claude app"
  sessionHandoff = new HandoffService({
    host: manager,
    hasQueued: (agentId) =>
      (queue?.snapshot().agents.find((a) => a.agentId === agentId)?.live ?? 0) > 0,
    desktopEnabled: HANDOFF_DESKTOP_ENABLED,
    getCliPath: () => {
      const status = appState.get().cliStatus;
      return status?.installed ? status.path : null;
    },
    run: runFile,
  });
  narrator = new Narrator({
    broadcast: broadcastNarration,
    isEnabled: () => settings.getAll()['voice.narration'],
    getAgent: (id) => manager?.get(id)?.config,
    now: () => Date.now(),
  });
  // Runs that were in progress when the app closed are marked stopped here; nothing is started.
  workflows = new WorkflowRunner({
    db,
    agents: manager,
    handoffs,
    scheduler: realScheduler,
    onChanged: (runs) => {
      broadcastWorkflowRuns(runs);
      economy?.workflowRunsChanged(runs);
    },
    rooms: () => roomService.list().map((r) => ({ id: r.id, name: r.name })),
    room: (workspace) => {
      const all = settings.getAll();
      const testCommand = testCommandFor(all, workspace);
      return {
        allowed: allowedCheckCommands(
          { checkCommands: all['workflows.checkCommands'], testCommand },
          workspace,
        ),
        testCommand,
      };
    },
    guard: (command, workspace) =>
      guardService.evaluate({
        source: 'internal',
        event: 'PreToolUse',
        agentId: 'crew-workflow-check',
        tool: 'Bash',
        toolInput: { command },
        kind: 'command',
        target: command,
        workspace,
      }),
    notify: (notice) => {
      broadcastWorkflowNotice(notice);
      if (notice.channel === 'os' && Notification.isSupported()) {
        new Notification({ title: notice.workflowName, body: notice.text.slice(0, 200) }).show();
      }
    },
    stage: runStage,
    facts: makeFactsProvider({
      reviews: {
        list: () => reviews?.list() ?? [],
        getDiff: (id) =>
          reviews?.getDiff(id) ??
          Promise.resolve({ ok: false as const, error: 'The review desk is unavailable.' }),
      },
      branchOf: currentBranch,
    }),
    usageLimited: (workspace) => roomLimited(workspace),
    recap: () => {
      const end = new Date();
      end.setHours(0, 0, 0, 0);
      return recapText(db!, end.getTime() - 86_400_000, end.getTime());
    },
    onBudgetReached: (workflowId, reason) => dispatcher?.budgetReached(workflowId, reason),
  });
  const roomLimited = (workspace: string): boolean =>
    workspaceLimited(manager?.list() ?? [], workspace, Date.now());
  // Arming
  dispatcher = new TriggerDispatcher({
    db,
    runner: workflows,
    globalDailyCap: () => settings.getAll()['workflows.globalDailyCap'],
    globalQuiet: () => {
      const all = settings.getAll();
      return {
        ...DEFAULT_GLOBAL_QUIET,
        enabled: all['workflows.quietHours'],
        start: all['workflows.quietStart'],
        end: all['workflows.quietEnd'],
      };
    },
    usageLimited: roomLimited,
    templateBudget: (id) => templateById(id)?.budget,
    onChanged: (status) => {
      broadcastAutomation(status);
      triggerSources?.sync();
    },
  });
  triggerSources = new TriggerSources({
    db,
    dispatcher,
    scheduler: realScheduler,
    workspaceOfAgent: (id) => manager?.get(id)?.config.workspacePath,
    nextTask: () => tasks?.list().find((t) => t.status === 'inbox'),
  });
  triggerSources.start();
  // Existing reviews, handoffs and runs are the baseline: only NEW transitions pay
  economy?.prime({
    reviews: reviews.list(),
    handoffs: handoffs.list(),
    runs: workflows.list(),
  });
  economy?.agentsChanged(ownAgentIds(manager.list()));
  log(
    `agents: ${manager
      .list()
      .map((a) => `${a.config.name} [${a.config.adapter}]`)
      .join(', ')}`,
  );
}

async function startExternalSessions(settings: SettingsService): Promise<void> {
  const userData = app.getPath('userData');
  const endpoint = endpointPath(userData);
  const shim = shimPath(userData, process.platform);
  hooksInstaller = new ExternalHooksInstaller({
    settingsPath: resolveSettingsPath(),
    getCommand: () => externalHookCommand(shim),
  });
  try {
    writeShim(userData, {
      runtimePath: process.execPath,
      scriptPath: hookScriptPath(__dirname, 'externalHook'),
      endpointFile: endpoint,
      platform: process.platform,
    });
  } catch (error) {
    logError('could not write the terminal-session hook shim:', error);
  }
  // The lists behind "Found on this computer" and a room's Sessions: read-only, and only when the
  // window asks
  const projectsRoot = transcriptRoot();
  const catalogRules = {
    tmpdir: [tmpdir(), process.env.TEMP, process.env.TMP, process.env.TMPDIR],
    userData: app.getPath('userData'),
    allow: [scratchFolder()],
  };
  // the Claude desktop app's record of each Code-tab session (read-only; see sessionCatalog.ts)
  const desktopSessions = desktopDataDirsHere().map((dir) => join(dir, 'claude-code-sessions'));
  sessionCatalog = new SessionCatalogService({
    roots: {
      claudeProjects: projectsRoot,
      codexHome: process.env.CODEX_HOME?.trim() || join(homedir(), '.codex'),
      desktopSessions,
    },
    getMode: () => settings.getAll()['external.discoverTranscripts'],
    hooksInstalled: () => hooksInstaller?.status().state === 'installed',
    getRoomFolders: () => rooms?.list().map((r) => r.folder) ?? [],
    isOwnSession: (id) => manager?.ownCliSessionIds().has(id) ?? false,
    exclude: (folder) => isDisallowedWorkspace(folder, catalogRules),
    isLiveInCrew: (id) => externalSessions?.isHooked(id) ?? false,
    holderOf: (id) => liveRegistry.holderOf(id),
    onContinued: (id) => externalSessions?.forgetSession(id),
    log,
  });
  log(
    `session files: Claude Code transcripts are read from ${projectsRoot}` +
      `${process.env.CLAUDE_CONFIG_DIR?.trim() ? ' (CLAUDE_CONFIG_DIR is set)' : ''}; ` +
      `the Claude app's session records from ${desktopSessions.join(', ') || 'nowhere'}`,
  );
  if (!manager) return;
  try {
    // Read-only follower of each session's transcript (only files under <config>/projects/)
    const configDir = dirname(projectsRoot);
    const agentDefs = new AgentDefinitions(configDir);
    transcriptTailer = new TranscriptTailer({ root: projectsRoot });
    helperTranscripts = new HelperTranscripts(projectsRoot);
    // the user's own name for a terminal session (Claude Code or Codex): Crew's setting, never
    // written to the tool.
    const aliases = {
      saveAlias: (sessionId: string, alias: string | null): void => {
        const { [sessionId]: _old, ...rest } = settings.getAll()['external.sessionAliases'];
        void _old;
        const next = alias === null ? rest : { ...rest, [sessionId]: alias };
        // Newest last, capped: an old alias falls off rather than the setting being refused
        const entries = Object.entries(next).slice(-MAX_SESSION_ALIASES);
        settings.set('external.sessionAliases', Object.fromEntries(entries));
      },
    };
    externalSessions = new ExternalSessionManager({
      host: manager,
      scheduler: realScheduler,
      transcripts: transcriptTailer,
      getPermissionTimeoutMs: () => settings.getAll()['external.permissionTimeoutSeconds'] * 1000,
      ownAgentFor: (sessionId) => manager?.hookOwnerOf(sessionId)?.config.id ?? null,
      // names and subagent definitions: read-only looks at Claude Code's own files; the alias is
      // Crew's setting.
      describe: (sessionId, path) => describeTranscript(projectsRoot, configDir, sessionId, path),
      lookupAgent: (cwd, type) => agentDefs.lookup(cwd, type),
      getAliases: () => settings.getAll()['external.sessionAliases'],
      ...aliases,
    });
    externalSessions.start();
    const sessions = externalSessions;
    // Sessions that were already running when Crew started (or before the hooks were installed)
    const hooksState = () => hooksInstaller?.status().state;
    // "Add a room automatically for new project folders" (a setting, off by default)
    const autoConnect = {
      enabled: () => settings.getAll()['rooms.autoConnect'],
      connect: async (folders: string[]) => {
        const all = settings.getAll();
        const allowed = autoConnectFolders(folders, {
          home: homedir(),
          tmpdirs: [tmpdir(), process.env.TEMP, process.env.TMP, process.env.TMPDIR],
          userData: app.getPath('userData'),
          appData: process.env.APPDATA ? dirname(process.env.APPDATA) : null,
          removed: all['rooms.removedFolders'],
          dismissed: all['rooms.dismissedFolders'],
        });
        for (const folder of allowed) {
          if (rooms?.list().some((r) => folderContains(r.folder, folder))) continue;
          const info = await projects?.inspect({
            name: '',
            startFrom: 'existing',
            existingFolder: folder,
          });
          if (!info || info.problem) continue;
          rooms?.openFolder(folder, info.isGit);
        }
      },
    };
    discovery = new DiscoveryService({
      scheduler: realScheduler,
      sink: sessions,
      getMode: () => settings.getAll()['external.discoverTranscripts'],
      getRoomFolders: () => rooms?.list().map((r) => r.folder) ?? [],
      root: projectsRoot,
      configDir,
      isOwnSession: (id) => manager?.ownCliSessionIds().has(id) ?? false,
      liveSessions: () => liveStatusMap(liveRegistry.list()),
      isHooksInstalled: () => hooksState() === 'installed',
      autoConnect,
      log,
    });
    discovery.start();
    transcriptWatcher = new TranscriptWatcher({
      dir: projectsRoot,
      scheduler: realScheduler,
      onChange: () => void discovery?.scanNow(),
    });
    transcriptWatcher.start();
    // Codex sessions in the user's terminal: the same mode setting, read-only, never answered.
    engineMonitor = new EngineSessionMonitor({
      host: manager,
      scheduler: realScheduler,
      getMode: () => settings.getAll()['external.discoverTranscripts'],
      getRoomFolders: () => rooms?.list().map((r) => r.folder) ?? [],
      isOwnSession: (id) => manager?.ownCliSessionIds().has(id) ?? false,
      codexHome: process.env.CODEX_HOME?.trim() || join(homedir(), '.codex'),
      getAliases: () => settings.getAll()['external.sessionAliases'],
      ...aliases,
      autoConnect,
    });
    engineMonitor.start();
    // A new Codex session shows up within a couple of seconds too (same watcher, same fallback to
    // the 30 s scan).
    engineWatchers = new EngineWatchers({
      codexHome: process.env.CODEX_HOME?.trim() || join(homedir(), '.codex'),
      scheduler: realScheduler,
      onChange: () => void engineMonitor?.scanNow(),
    });
    engineWatchers.start();
    let lastMode = settings.getAll()['external.discoverTranscripts'];
    let lastAliases = settings.getAll()['external.sessionAliases'];
    settings.onChange((all) => {
      if (all['external.discoverTranscripts'] !== lastMode) {
        lastMode = all['external.discoverTranscripts'];
        void discovery?.scanNow();
        void engineMonitor?.scanNow();
      }
      if (all['external.sessionAliases'] !== lastAliases) {
        lastAliases = all['external.sessionAliases'];
        sessions.refreshNames();
        engineMonitor?.refreshNames();
      }
    });
    const server = new ExternalSessionServer({
      handler: (request, signal) => sessions.handle(request, signal),
    });
    const port = await server.start();
    externalServer = server;
    writeEndpointFile(endpoint, {
      port,
      token: server.token,
      pid: process.pid,
      version: app.getVersion(),
    });
    endpointFile = endpoint;
    log(`terminal-session server listening on 127.0.0.1:${port}; endpoint file ${endpoint}`);
  } catch (error) {
    logError('terminal-session server failed to start:', error);
  }
}

// the colours a window shows before its page paints, for the interface now in use.
function look(settings: SettingsService) {
  const all = settings.getAll();
  return windowLook(
    parseUiMode(all['ui.mode']),
    all['ui.proTheme'],
    nativeTheme.shouldUseDarkColors,
  );
}

function applyUiMode(settings: SettingsService): void {
  const all = settings.getAll();
  uiMode = parseUiMode(all['ui.mode']);
  log(`interface: ${uiMode}`);
  const palette = look(settings);
  if (officeWindow && !officeWindow.isDestroyed()) {
    officeWindow.setBackgroundColor(palette.app);
    officeWindow.setAutoHideMenuBar(uiMode === 'pro');
    if (uiMode === 'pro' && appState.get().viewMode !== 'office')
      appState.set({ viewMode: 'office' });
  }
  overlays?.sync();
  strip?.setEnabled(uiMode === 'pro');
  if (uiMode === 'pro') appState.set({ deskModeVisible: all['ui.proStrip'].on });
  applyDeskVisibility(settings);
  refreshMenu(settings);
}

function refreshMenu(settings: SettingsService): void {
  installAppMenu(!app.isPackaged, {
    current: uiMode,
    select: (mode) => void settings.set('ui.mode', mode),
  });
}

async function start(): Promise<void> {
  void ensureShellPath();
  installAppMenu(!app.isPackaged); // no hidden Ctrl+W / Ctrl+R menu accelerators (see appMenu.ts)
  installAssetProtocol();
  openDatabase();
  const settings = new SettingsService(db); // works from memory if the database failed
  settings.onChange(broadcastSettings);
  let lastOpenAtLogin = settings.getAll()['ui.openAtLogin'];
  if (app.isPackaged) applyLoginItem(app, lastOpenAtLogin);
  settings.onChange((all) => {
    if (all['ui.openAtLogin'] === lastOpenAtLogin) return;
    lastOpenAtLogin = all['ui.openAtLogin'];
    if (app.isPackaged) applyLoginItem(app, lastOpenAtLogin);
  });
  uiMode = parseUiMode(settings.getAll()['ui.mode']);
  refreshMenu(settings);
  nativeTheme.on('updated', () => {
    // "System" scheme: the first-frame colour follows the computer (the page follows by itself)
    if (uiMode === 'pro' && officeWindow && !officeWindow.isDestroyed())
      officeWindow.setBackgroundColor(look(settings).app);
  });
  // Idle minis keep away from the cursor and ones that need approval walk toward it
  cursorFeed = new CursorFeed({
    getCursor: cursorPoint,
    getTargets: () => overlays?.targets().map((t) => ({ key: t.key, bounds: t.bounds })) ?? [],
    getIdle: () => powerMonitor.getSystemIdleTime(),
    deliver: (key, cursor) => sendOverlayCursor(overlays?.byDisplay(key) ?? null, cursor),
  });
  startEconomy(() => uiMode === 'pro');
  // Fullscreen auto-hide: a small PowerShell helper (Windows only) that runs only while the overlay
  // is visible
  foreground = new ForegroundWatcher({ onChange: (state) => onForegroundChange(state, settings) });
  powerMonitor.on('lock-screen', () => cursorFeed?.setLocked(true));
  powerMonitor.on('unlock-screen', () => cursorFeed?.setLocked(false));
  powerMonitor.on('suspend', () => cursorFeed?.setLocked(true));
  powerMonitor.on('resume', () => cursorFeed?.setLocked(false));
  // The message queue reads the same facts
  const ownerAway = (): void => {
    screenLocked = true;
  };
  const ownerBack = (): void => {
    screenLocked = false;
    queue?.wake();
  };
  powerMonitor.on('lock-screen', ownerAway);
  powerMonitor.on('suspend', ownerAway);
  powerMonitor.on('unlock-screen', ownerBack);
  powerMonitor.on('resume', ownerBack);
  startAgents(await startApprovalServer(), settings);
  startHome();
  startRoomStyle();
  registerFeedbackIpc({ getAppInfo });
  registerMusicIpc({ settings: () => settings });
  await startExternalSessions(settings);

  const voiceSetup = new VoiceSetup({
    rootDir: join(app.getPath('userData'), 'whisper'),
    fetch: globalThis.fetch,
    extract: (zip, dest) => extractZip(zip, dest),
    platform: process.platform,
    // The Store does not allow an app to download and run extra programs (whisper.cpp)
    ...(isStoreEdition() ? { unavailableReason: STORE_VOICE_MESSAGE } : {}),
    onChanged: broadcastVoiceStatus,
  });
  void voiceSetup.refresh().then(broadcastVoiceStatus);
  const whisper = new Whisper({ getPaths: () => voiceSetup.getPaths() });

  // Crew's own pages may use the microphone (audio only, for push-to-talk); everything else is
  // denied
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  installPermissionHandlers(session.defaultSession, {
    fileRoot: `${pathToFileURL(join(__dirname, '../renderer')).href}/`,
    devOrigin: !app.isPackaged && devUrl ? new URL(devUrl).origin : null,
  });

  appState.subscribe((state) => {
    broadcastState(state);
    applyDeskVisibility(settings);
    refreshTray();
    if (uiMode === 'pro') {
      const now = settings.getAll()['ui.proStrip'];
      if (now.on !== state.deskModeVisible)
        settings.set('ui.proStrip', { ...now, on: state.deskModeVisible });
    }
  });
  // Another display setting or the fullscreen switch changed.
  let lastDisplays = settings.getAll()['desk.displays'];
  let lastHideInFullscreen = settings.getAll()['desk.hideInFullscreen'];
  let lastOffTrack = settings.getAll()['monitor.offTrack'];
  settings.onChange((all) => {
    if (all['monitor.offTrack'] !== lastOffTrack) {
      lastOffTrack = all['monitor.offTrack'];
      offTrack?.settingsChanged();
    }
    // The strip is on or off: the same switch as the buddies' (hotkey, snooze, fullscreen rules).
    if (uiMode === 'pro' && all['ui.proStrip'].on !== appState.get().deskModeVisible)
      appState.set({ deskModeVisible: all['ui.proStrip'].on });
    if (parseUiMode(all['ui.mode']) !== uiMode) applyUiMode(settings);
    else if (uiMode === 'pro') strip?.follow();
    if (all['desk.displays'] !== lastDisplays) {
      lastDisplays = all['desk.displays'];
      overlays?.sync();
    }
    if (all['desk.hideInFullscreen'] !== lastHideInFullscreen) {
      lastHideInFullscreen = all['desk.hideInFullscreen'];
      applyDeskVisibility(settings);
    }
  });

  registerIpc({
    store: appState,
    getManager: () => manager,
    getHandoffs: () => handoffs,
    getQueue: () => queue,
    getSessionHandoff: () => sessionHandoff,
    getWorkflows: () => workflows,
    getDispatcher: () => dispatcher,
    getDb: () => db,
    getSnapshots: () => snapshots,
    getCollisions: () => collisions,
    getGuard: () => guard,
    getReviews: () => reviews,
    getTasks: () => tasks,
    getGithub: () => github,
    getTimeline: () => timeline,
    getOffTrack: () => offTrack,
    getRuns: () => runs,
    getCalls: () => calls,
    openCallInOffice,
    getRooms: () => rooms,
    getProjects: () => projects,
    getNotes: () => notes,
    getTemplates: () => agentTemplates,
    getHome: () => home,
    getEconomy: () => economy,
    getLedger: () => ledger,
    getRanks: () => ranks,
    getSettings: () => settings,
    getVoiceSetup: () => voiceSetup,
    getWhisper: () => whisper,
    overlayFor: (contents) => overlays?.byWebContents(contents) ?? null,
    reloadOfficeWindow: (contents) => {
      if (officeWindow && !officeWindow.isDestroyed() && officeWindow.webContents === contents) {
        log(`office window reloads (interface: ${uiMode})`);
        contents.reload();
      }
    },
    resizeStrip: (contents, height) => {
      if (strip?.byWebContents(contents)) strip.resize(height);
    },
    toggleDeskMode,
    rebindHotkey: (id, accelerator) =>
      hotkeys?.rebind(id, accelerator) ?? { ok: false, error: 'Shortcuts are not ready yet.' },
    retryHotkeys: () => hotkeys?.retry(),
    setFocusMode,
    focusOffice: () => focusWindow(officeWindow),
    setViewMode,
    toggleViewMode,
    focusAgentInOffice,
    toggleDoneWatch: (id) => doneWatch?.toggle(id) ?? false,
    openAgentFolder: (id) =>
      openAgentFolder(id, (agentId) => manager?.get(agentId)?.config, {
        ensureDir: () => undefined, // an agent's folder is never created here
        openPath: (path) => shell.openPath(path),
      }),
    setOverlayFocus,
    hideBuddies,
    recheckCli: () => checkCli({ refreshPath: true }),
    getHooksInstaller: () => hooksInstaller!,
    getDiscovery: () => (discovery ? { summary: discoverySummary } : null),
    refreshDiscovery: async () => {
      await Promise.all([discovery?.scanNow(), engineMonitor?.scanNow()]);
    },
    getSessionCatalog: () => sessionCatalog,
    readHelperTranscript,
    getAppInfo,
    lookForNewerVersion: () =>
      isStoreEdition()
        ? Promise.resolve({ error: 'Updates come through the Store.' })
        : lookForNewerVersion(electronFetcher, app.getVersion()),
    openDownloadPage: () => shell.openExternal(DOWNLOAD_PAGE_URL),
    openLogsFolder,
    openDataFolder,
    getStorage: () => storageService,
    openStorageFolder,
  });

  // DEV ONLY: make a call ring (CREW_CALLS_DEV=1, never in a packaged app)
  if (callsDevEnabled(app.isPackaged)) {
    registerCallsDevIpc({ getCalls: () => calls });
    log('CREW_CALLS_DEV: dev:calls-ring is registered (this run only; not for real use)');
  }

  uiMode = parseUiMode(settings.getAll()['ui.mode']);
  officeWindow = createOfficeWindow(look(settings), uiMode === 'pro');
  attentionBadge = new AttentionBadge({
    window: officeWindow,
    app,
    platform: process.platform,
    makeIcon: () => nativeImage.createFromBitmap(dotBitmap(), { width: 16, height: 16 }),
    settings: () => settings.getAll(),
  });
  // Minimized or hidden: the page cannot tell (background throttling is off), so say it in the
  // state.
  watchWindowHidden(officeWindow, (hidden, closed) =>
    appState.set({ officeHidden: hidden, officeClosed: closed }),
  );
  overlays = new OverlayManager(
    () => settings.getAll()['desk.displays'] === 'all',
    () => uiMode !== 'pro',
    (event, win) => quitGuard?.deskWindowClosing(event, win.isFocused()),
  );
  strip = new StripManager({
    saved: () => settings.getAll()['ui.proStrip'],
    look: () => look(settings),
    onMoved: (x, y) => {
      const now = settings.getAll()['ui.proStrip'];
      if (now.x !== x || now.y !== y) settings.set('ui.proStrip', { ...now, x, y });
    },
    onClose: (event, win) => quitGuard?.deskWindowClosing(event, win.isFocused()),
  });
  strip.setEnabled(uiMode === 'pro');
  // The strip's on/off is the settings' (it starts as the user left it)
  if (uiMode === 'pro') appState.set({ deskModeVisible: settings.getAll()['ui.proStrip'].on });
  // Started by the "Open Crew when I sign in" login item
  if (wasOpenedAtLogin(app)) {
    appState.set({ deskModeVisible: true });
    const win = officeWindow;
    win.once('ready-to-show', () => win.minimize()); // after the window's own show()
  }
  overlays.sync();
  overlays.watchDisplays();
  applyDeskVisibility(settings);

  // The tray icon (main/tray.ts)
  tray = createCrewTray(
    {
      show: () => focusWindow(officeWindow),
      desk: toggleDeskMode,
      jump: jumpToNeeds,
      quit: () => app.quit(), // the quit guard asks, as for any other Quit
    },
    log,
  );
  refreshTray();
  tray.setEnabled(settings.getAll()['ui.keepInTray']);
  settings.onChange((all) => {
    tray?.setEnabled(all['ui.keepInTray']);
    refreshTray(); // "Desk buddies" or "Status strip" follows the interface
  });

  // Closing the office window for real ends the app (the overlay goes with it)
  officeWindow.on('closed', () => {
    // Say so: otherwise a quit from a closed window looks exactly like any other clean quit in the
    // log
    log('office window closed: quitting Crew');
    officeWindow = null;
    app.quit();
  });
  // Quitting stops running turns and leaves queued messages unsent
  quitGuard = installQuitGuard({
    window: officeWindow,
    facts: () => {
      const waiting = new Map(
        (queue?.snapshot().agents ?? []).map((a) => [
          a.agentId,
          a.items.filter((item) => isLive(item.status)).length,
        ]),
      );
      return (manager?.list() ?? []).map((agent) => ({
        name: agent.config.name,
        adapter: agent.config.adapter,
        busy: agent.busy,
        approvals: agent.pendingApprovals.length,
        queued: waiting.get(agent.config.id) ?? 0,
      }));
    },
    enabled: () => settings.getAll()['ui.confirmQuit'],
    stopAsking: () => void settings.set('ui.confirmQuit', false),
    // (only while the tray icon is there to bring the window back: a Mac's Dock icon always is)
    keepInTray: () =>
      settings.getAll()['ui.keepInTray'] && canHideToTray(process.platform, tray?.active === true),
    // The first time closing the window hid Crew: one note saying where it went, never again.
    onHidden: () =>
      noticeOnce({
        shown: () => settings.getAll()['ui.trayNoticeShown'],
        markShown: () => void settings.set('ui.trayNoticeShown', true),
        show: (note) => {
          if (!Notification.isSupported()) return;
          trayNote = new Notification({ title: note.title, body: note.body });
          trayNote.on('click', () => focusWindow(officeWindow));
          trayNote.show();
        },
        platform: process.platform,
      }),
    log,
  });

  // The quick-chat bar: its window is made now (hidden) so the hotkey only has to show it.
  quickChat = new QuickChatWindow({
    create: () => wrapQuickChatWindow(createQuickChatWindow(look(settings))),
    workAreaAtCursor: () => screen.getDisplayNearestPoint(cursorPoint()).workArea,
    log,
  });
  quickReplies = new QuickChatReplies((reply) => {
    // the office in front: the user is looking at the agents already
    if (officeWindow?.isFocused()) return;
    const showing = (overlays?.windows() ?? []).filter((w) => w.isVisible());
    if (showing.length > 0) for (const w of showing) sendQuickChatReply(w, reply);
    else quickChat?.showReply(reply);
  });
  registerRoomStyleIpc({ getService: () => roomStyle });
  registerWrappedIpc({ getService: wrappedService, dev: wrappedDevDeps() });
  registerModulesIpc({ getDb: () => db });
  registerHistoryExportIpc({ getRuns: () => runs, dev: wrappedDevEnv(app.isPackaged) });
  registerDeliverablesIpc({
    getService: () => deliverables,
    roomFolder: (roomId) => rooms?.get(roomId)?.folder ?? null,
  });
  registerDeliverableRequestsIpc({ getService: () => deliverableRequests });
  installDeliverableProtocol((id) => deliverables?.servable(id) ?? { ok: false, code: 'unknown' }); // crew-deliverable://: the read-only route
  deliverables?.backfill();
  registerQuickStartIpc({
    getQuickChat: () => quickChat,
    getReplies: () => quickReplies,
    agentName: (id) => manager?.get(id)?.config.name,
    ensureScratch: (fresh) =>
      scratch?.ensure(fresh) ?? { ok: false, error: 'Crew is starting. Try again in a moment.' },
    defaultParent: () =>
      defaultProjectParent({
        lastParent: () => settings.getAll()['project.lastParent'],
        documents: () => app.getPath('documents'),
        isFolder: (path) => {
          try {
            return statSync(path).isDirectory();
          } catch {
            return false;
          }
        },
      }),
  });
  // after the first frame of the office: a hidden window and one page load, not part of startup
  officeWindow.once('ready-to-show', () => setTimeout(() => quickChat?.warm(), 800).unref());

  void checkCli(); // setup check at startup (never a prompt)
  // The global shortcuts
  hotkeys = new HotkeyManager(
    settings,
    {
      overlay: toggleDeskMode, // Ctrl+Alt+O: desk buddies
      mute: () => log(`sound ${toggleMute(settings) ? 'muted' : 'unmuted'} (hotkey)`),
      focus: () => setFocusMode(!appState.get().focusMode), // Ctrl+Alt+F: focus mode
      house: toggleViewMode, // Ctrl+Alt+H: monitoring mode <-> Crew House
      needs: jumpToNeeds, // Ctrl+Alt+J: the agent that has waited longest
      quickchat: () => quickChat?.toggle(),
    },
    (statuses) => {
      const overlay = statuses.find((h) => h.id === 'overlay');
      appState.set({
        hotkeys: statuses,
        ...(overlay
          ? { hotkey: { accelerator: overlay.accelerator, registered: overlay.registered } }
          : {}),
      });
    },
  );
  hotkeys.registerAll();
  watchScreenLock((locked) => {
    broadcastScreenLock(locked);
    github?.intake.setPaused(locked); // and GitHub is not asked while the computer is locked
  });
  // checks gh once; polls only for projects whose user turned intake on.
  void ensureShellPath().then(() => github?.intake.start());
}

// Microsoft Store edition
applyStoreUserData(app);

// crew-asset:// must be declared privileged BEFORE the app is ready.
registerAssetScheme();

// Windows groups the taskbar button and names desktop notifications by this id
if (app.isPackaged && process.platform === 'win32' && process.windowsStore !== true)
  app.setAppUserModelId('com.crew.app');

// Only one copy of Crew may run; a second launch just focuses the first
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // local logs, crash dumps (never uploaded) and the "last run ended unexpectedly" check
  logging = initLogging();
  app.on('activate', () => focusWindow(officeWindow));
  app.on('second-instance', () => {
    focusWindow(officeWindow);
  });

  void app
    .whenReady()
    .then(() => start())
    .catch((error) => {
      logError('startup failed:', error);
      // Say so instead of vanishing: a window that opens and disappears looks like a crash with no
      // way to report it
      try {
        const logs = logging?.logsDir ?? join(app.getPath('userData'), 'logs');
        dialog.showErrorBox(
          'Crew could not start',
          `${error instanceof Error ? error.message : String(error)}\n\nThe details are in the log folder:\n${logs}`,
        );
      } catch {
        // no dialog: the log has it
      }
      app.quit();
    });

  app.on('will-quit', () => {
    // Every step on its own
    const steps: Array<() => unknown> = [
      () => logging?.endSession(),
      () => unregisterAllHotkeys(),
      () => tray?.dispose(),
      () => quickChat?.dispose(),
      () => {
        if (endpointFile) removeEndpointFile(endpointFile);
      },
      () => engineMonitor?.dispose(),
      () => discovery?.dispose(),
      () => transcriptWatcher?.dispose(),
      () => engineWatchers?.dispose(),
      () => externalSessions?.dispose(),
      () => transcriptTailer?.dispose(),
      () => void externalServer?.close(),
      () => cursorFeed?.dispose(),
      () => foreground?.dispose(),
      () => {
        if (snoozeTimer) clearTimeout(snoozeTimer);
      },
      () => overlays?.dispose(),
      () => strip?.dispose(),
      () => triggerSources?.dispose(),
      () => calls?.dispose(),
      () => offTrack?.dispose(),
      () => dispatcher?.dispose(),
      () => workflows?.dispose(),
      () => reviews?.dispose(),
      () => tasks?.dispose(),
      () => github?.intake.dispose(),
      () => deliverableRequests?.dispose(),
      () => handoffs?.dispose(),
      () => queue?.dispose(),
      () => manager?.dispose(),
      () => void approvalServer?.close(),
      () => db?.close(),
    ];
    for (const step of steps) {
      try {
        step();
      } catch (error) {
        logError('shutdown step failed:', error);
      }
    }
  });
}
