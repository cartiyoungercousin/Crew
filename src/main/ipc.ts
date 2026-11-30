// Main-process side of the IPC contract defined in src/shared/ipc.ts.
//
// This is the ONLY file allowed to call mintTicket(): every handler here that starts an agent
// turn is answering something the owner just did (pressing Send), so it may mint a ticket.

import type { HandoffService } from './handoff/HandoffService';
import type { HandoffResult } from '@shared/sessionHandoff';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import {
  IPC,
  type AgentEventMessage,
  type BroadcastResult,
  type CreateAgentResult,
  type RoomGoalResult,
  type SendMessageResult,
  type SimpleResult,
  type UserCharacterFile,
  type UpdateAgentResult,
  type VrmFile,
  type WorkflowNotice,
} from '@shared/ipc';
import type { AdapterKind, AgentState, ChatMessage } from '@shared/agent';
import type { Handoff, StartHandoffResult } from '@shared/handoff';
import { EMPTY_HELPER_TRANSCRIPT, type HelperTranscript } from '@shared/helperAgents';
import { HOTKEY_IDS, type HotkeyId } from '@shared/hotkeys';
import type { RebindResult } from './hotkey';
import {
  MAX_TEMPLATE_LENGTH,
  normalizeSteps,
  validateWorkflow,
  type SaveWorkflowInput,
  type SaveWorkflowResult,
  type StartWorkflowResult,
  type Workflow,
  type WorkflowRunView,
} from '@shared/workflow';
import {
  EMPTY_AUTOMATION_STATUS,
  type ArmResult,
  type ArmSheet,
  type AutomationStatus,
} from '@shared/workflowArming';
import { allowedCheckCommands } from '@shared/workflowCheck';
import { installTemplate, templateById } from '@shared/workflowGallery';
import { parseHistoryFilter, type ReplayResult, type RunSummary } from '@shared/workflowHistory';
import { buildDryRun, type DryRunPreview } from '@shared/workflowPreview';
import type { ExternalDiscoverySummary, ExternalHooksResult } from '@shared/external';
import { testCommandFor, type SetSettingResult, type SettingsValues } from '@shared/settings';
import { MAIN_ONLY_SETTINGS } from '@shared/music/types';
import type { NarrationMessage } from '@shared/narration';
import { parseHideMode, type HideMode, type OverlayCursor, type Rect } from '@shared/overlay';
import type { TranscribeResult, VoiceSetupStatus } from '@shared/voice';
import { isEngine } from '@shared/engines';
import type { AppState, CliStatus } from '@shared/state';
import type { AppInfo } from '@shared/appInfo';
import type {
  PreviewRewindResult,
  ProjectInfo,
  RemoveWorktreeResult,
  RewindResult,
  SnapshotInfo,
  SnapshotsChanged,
  WorktreeInfo,
  WorktreesChanged,
} from '@shared/git';
import type { CollisionState } from '@shared/collisions';
import type { TimelineEntry } from '@shared/timeline';
import type { TimelineRecorder } from './timeline/TimelineRecorder';
import type { OffTrackAlert } from '@shared/offTrack';
import type { OffTrackService } from './offTrack/OffTrackService';
import type { RunRecorder } from './runs/RunRecorder';
import { parseRunQuery } from '@shared/runSearch';
import type { TurnSummary, RunTurn } from '@shared/runRecord';
import type { GuardBlock, GuardRule } from '@shared/guard';
import type {
  MergeWorktreeResult,
  ReviewActionResult,
  ReviewDiffResult,
  ReviewItem,
} from '@shared/review';
import type { AssignTaskResult, Task, TaskResult } from '@shared/tasks';
import type { AgentTemplate, AgentTemplateResult } from '@shared/agentTemplates';
import type {
  ClaudeMdPreview,
  NoteResult,
  PinnedNote,
  WriteClaudeMdResult,
} from '@shared/claudeMd';
import type { CreateProjectResult, ProjectPathInfo, Room } from '@shared/rooms';
import { NO_GOAL, type RoomGoal } from '@shared/roomGoal';
import { createDevFolderPicker } from './devFolderPicks';
import type { NotesService } from './rooms/NotesService';
import type { ProjectCreator } from './rooms/ProjectCreator';
import type { RoomService } from './rooms/RoomService';
import type { TemplateService } from './rooms/TemplateService';
import type { LedgerEntry, Wallet } from '@shared/home/economy';
import { DEFAULT_PRIVACY, type HousePrivacy, type ViewMode } from '@shared/home/ipc';
import type { AchievementView, HomeActionResult, HomeView, RankInfo, SnapshotExportResult, UpkeepView, WalletChange } from '@shared/home/ipc';
import type { AgentManager } from './agents/AgentManager';
import { assetRoots } from './assets/assetProtocol';
import { listUserCharacters } from './characters';
import { registerCustomCharacterIpc } from './customCharacters/ipc';
import { mintTicket } from './agents/tickets';
import { QUEUE_IPC } from '@shared/queue/ipc';
import type { QueueSnapshot } from '@shared/queue/types';
import { registerQueueIpc } from './queue/queueIpc';
import { registerAttachmentsIpc } from './attachments/attachmentsIpc';
import type { QueueService } from './queue/QueueService';
import type { Store } from './appState';
import type { ExternalHooksInstaller } from './external/hookInstaller';
import type { DiscoveryService } from './external/DiscoveryService';
import {
  cleanFolder,
  parseSessionRef,
  type SessionCatalogService,
} from './external/SessionCatalogService';
import type {
  ContinueSessionResult,
  ContinueStatus,
  FolderSessions,
  FoundResult,
  SessionPreview,
} from '@shared/sessionCatalog';
import { runBroadcast } from './broadcast';
import type { CallService } from './calls/CallService';
import type { CollisionMonitor } from './collisions/CollisionMonitor';
import { mintConfirm } from './git/confirm';
import { mainRepoRoot } from './git/git';
import { rewindSubject, type SnapshotService } from './git/snapshots';
import type { CleanupReport, StorageFolderKey, StorageUsage } from '@shared/storage';
import { isStorageFolderKey } from '@shared/storage';
import type { StorageService } from './storage/StorageService';
import { inspectProject, listWorktrees, removeWorktree, worktreeSubject } from './git/worktrees';
import type { GuardService } from './guard/GuardService';
import type { HandoffEngine } from './handoffs/HandoffEngine';
import type { ReviewService } from './review/review';
import type { GithubServices } from './github/services';
import { openGithubPage } from './github/services';
import type { GithubState, GithubResult, CreatePrResult, PrPreviewResult } from '@shared/github';
import type { TaskService } from './tasks/tasks';
import type { EconomyService } from './home/EconomyService';
import type { HomeService } from './home/HomeService';
import type { Ledger } from './home/ledger';
import type { RankService } from './home/RankService';
import { isDecision, isId, parseRoomGoalInput, parseAcceptReview, parseCreatePr, parseArmRequest, parseFocusAgent, parsePinWorkSpot, parseViewMode, parseBuyItem, parsePayFenceRepair, parseCharacterId, parseCreateTask, parseHomeId, parseLedgerQuery, parseSaveLayout, parseSnapshotExport, parseTierId, parseFolderPath, parseGateDecision, parseInstallTemplate, parseRemoveWorktree, parseSaveWorkflow, parseStartHandoff, parseUpdateTask, parseWorkflowName } from './ipcValidation';
import { log, logError } from './log';
import type { SettingsService } from './settings';
import type { VoiceSetup } from './voice/VoiceSetup';
import type { Whisper } from './voice/whisper';
import type { Db } from './storage';
import { getVrmPath, setVrmPath } from './storage/agents';
import {
  deleteWorkflow,
  duplicateWorkflow,
  getRunSteps,
  getRunSummary,
  getWorkflow,
  listRunEvents,
  listRunHistory,
  listWorkflows,
  renameWorkflow,
  saveWorkflow,
} from './storage/workflows';
import type { TriggerDispatcher } from './workflows/TriggerDispatcher';
import type { WorkflowRunner } from './workflows/WorkflowRunner';
import { pickVrm } from './vrm';
import { isVrmPath, readVrmFile } from './vrmFile';

interface IpcDeps {
  store: Store<AppState>;
  // Null if the database failed to open (agents are unavailable then).
  getManager: () => AgentManager | null;
  getHandoffs: () => HandoffEngine | null;
  getQueue: () => QueueService | null;
  getSessionHandoff: () => HandoffService | null;
  getWorkflows: () => WorkflowRunner | null;
  getDispatcher: () => TriggerDispatcher | null;
  getDb: () => Db | null;
  getSnapshots: () => SnapshotService | null;
  // null if agents are unavailable.
  getCollisions: () => CollisionMonitor | null;
  getGuard: () => GuardService | null;
  // Null if agents are unavailable.
  getReviews: () => ReviewService | null;
  getTasks: () => TaskService | null;
  getGithub: () => GithubServices | null;
  getTimeline: () => TimelineRecorder | null;
  getOffTrack: () => OffTrackService | null;
  /** The Run view's recorder (reads events, writes rows, starts nothing) */
  getRuns: () => RunRecorder | null;
  getRooms: () => RoomService | null;
  getProjects: () => ProjectCreator | null;
  getNotes: () => NotesService | null;
  getTemplates: () => TemplateService | null;
  // Null if the database failed to open or there is no catalog yet (the home is unavailable).
  getHome: () => HomeService | null;
  getEconomy: () => EconomyService | null;
  getLedger: () => Ledger | null;
  getRanks: () => RankService | null;
  getSettings: () => SettingsService;
  /** Local voice input: the pinned whisper.cpp download and the transcriber */
  getVoiceSetup: () => VoiceSetup;
  getWhisper: () => Whisper;
  // The overlay window this web contents belongs to (one per display), or null if it is not one.
  overlayFor: (contents: Electron.WebContents) => BrowserWindow | null;
  reloadOfficeWindow: (contents: Electron.WebContents) => void;
  // The status strip asked for this content height (only if `contents` is the strip).
  resizeStrip: (contents: Electron.WebContents, height: number) => void;
  toggleDeskMode: () => void;
  // Move one global shortcut to another combination (null: back to the default).
  rebindHotkey: (id: HotkeyId, accelerator: string | null) => RebindResult;
  retryHotkeys: () => void;
  setFocusMode: (on: boolean) => void;
  focusOffice: () => void;
  setViewMode: (mode: ViewMode) => void;
  toggleViewMode: () => void;
  focusAgentInOffice: (agentId: string) => void;
  toggleDoneWatch: (agentId: string) => boolean;
  /** "Open folder": main resolves the agent's own folder (doneWatch.ts) */
  openAgentFolder: (agentId: string) => Promise<SimpleResult>;
  getCalls: () => CallService | null;
  // the user called an agent from the desk-mode card: the office window comes forward and opens the
  // call panel.
  openCallInOffice: (agentId: string) => void;
  setOverlayFocus: (win: BrowserWindow, open: boolean) => void;
  hideBuddies: (mode: HideMode) => void;
  // Runs `claude --version` and `claude auth status` (never a prompt) and publishes the result.
  recheckCli: () => Promise<CliStatus>;
  getHooksInstaller: () => ExternalHooksInstaller;
  getDiscovery: () => Pick<DiscoveryService, 'summary'> | null;
  refreshDiscovery: () => Promise<void>;
  getSessionCatalog: () => SessionCatalogService | null;
  /** One helper's own transcript, read-only (external/helperTranscript.ts) */
  readHelperTranscript: (agentId: string, helperId: string) => Promise<HelperTranscript>;
  getAppInfo: () => AppInfo;
  openLogsFolder: () => Promise<SimpleResult>;
  lookForNewerVersion: () => Promise<{ latest: string; newer: boolean } | { error: string }>;
  openDownloadPage: () => Promise<void>;
  // Opens the data folder (settings, database, voice files) in the file manager.
  openDataFolder: () => Promise<SimpleResult>;
  // Crew's disk use and the safe cleanups (null before Crew has started).
  getStorage: () => StorageService | null;
  openStorageFolder: (which: StorageFolderKey) => Promise<SimpleResult>;
}

export function registerIpc(deps: IpcDeps): void {
  ipcMain.handle(IPC.getState, () => deps.store.get());

  ipcMain.handle(IPC.toggleDeskMode, () => deps.toggleDeskMode());

  // A switch between the two interfaces reloads the office window (main checks that it is the one
  // asking).
  ipcMain.handle(IPC.reloadWindow, (event): void => deps.reloadOfficeWindow(event.sender));
  // the status strip sizes its own window to its rows (height only, clamped in main
  ipcMain.on(IPC.stripResize, (event, height: unknown) => {
    if (typeof height === 'number' && Number.isFinite(height))
      deps.resizeStrip(event.sender, height);
  });

  // Only the overlay page may change click-through, so check who is asking
  ipcMain.on(IPC.setOverlayInteractive, (event, interactive: unknown) => {
    const overlay = deps.overlayFor(event.sender);
    if (!overlay || overlay.isDestroyed()) return;
    // interactive = false -> ignore mouse (click-through), but keep forwarding mouse-move.
    if (interactive === true) overlay.setIgnoreMouseEvents(false);
    else overlay.setIgnoreMouseEvents(true, { forward: true });
    log(
      `overlay click-through: ${interactive === true ? 'OFF (captures the mouse)' : 'ON (clicks pass through)'}`,
    );
  });

  // Desk mode chat bubble
  ipcMain.handle(IPC.setOverlayFocus, (event, open: unknown): void => {
    const overlay = deps.overlayFor(event.sender);
    if (!overlay || overlay.isDestroyed()) return;
    deps.setOverlayFocus(overlay, open === true);
    log(
      `overlay focus: ${open === true ? 'bubble open (focusable)' : 'bubble closed (keyboard given back)'}`,
    );
  });

  // "Hide buddies for 1 hour / until tomorrow": only an overlay page may ask, and only for those
  // two modes
  ipcMain.on(IPC.hideBuddies, (event, mode: unknown) => {
    if (!deps.overlayFor(event.sender)) return;
    const parsed = parseHideMode(mode);
    if (parsed) deps.hideBuddies(parsed);
  });

  ipcMain.on(IPC.focusOffice, () => deps.focusOffice());

  // Focus mode only changes how the windows are drawn (the state is broadcast like any other)
  ipcMain.handle(IPC.rebindHotkey, (_event, id: unknown, accelerator: unknown): RebindResult => {
    if (typeof id !== 'string' || !(HOTKEY_IDS as readonly string[]).includes(id))
      return { ok: false, error: 'Unknown shortcut.' };
    if (accelerator !== null && typeof accelerator !== 'string')
      return { ok: false, error: 'That is not a shortcut.' };
    return deps.rebindHotkey(id as HotkeyId, accelerator);
  });
  ipcMain.handle(IPC.retryHotkeys, (): void => deps.retryHotkeys());
  ipcMain.handle(IPC.setFocusMode, (_event, on: unknown): void => {
    if (typeof on === 'boolean') deps.setFocusMode(on);
  });

  ipcMain.handle(IPC.listAgents, (): AgentState[] => deps.getManager()?.list() ?? []);

  ipcMain.handle(IPC.sendMessage, (_event, agentId: unknown, text: unknown): SendMessageResult => {
    const manager = deps.getManager();
    if (!manager) return { ok: false, error: 'Agents are unavailable (database error).' };
    if (!isId(agentId) || typeof text !== 'string') return { ok: false, error: 'Bad request.' };
    if (!text.trim()) return { ok: false, error: 'Message is empty.' };
    // The user pressed Send: this gesture earns exactly one single-use ticket
    const ticket = mintTicket('send-message');
    return manager.startTurn(agentId, text.trim(), ticket);
  });

  ipcMain.handle(
    IPC.broadcastMessage,
    (_event, agentIds: unknown, text: unknown): BroadcastResult => {
      const manager = deps.getManager();
      if (!manager) return { ok: false, error: 'Agents are unavailable (database error).' };
      return runBroadcast(manager, agentIds, text, () => mintTicket('broadcast'));
    },
  );

  ipcMain.handle(
    IPC.answerApproval,
    (_event, agentId: unknown, requestId: unknown, decision: unknown) => {
      const manager = deps.getManager();
      if (!manager || !isId(agentId) || !isId(requestId) || !isDecision(decision)) return;
      const result = manager.answerApproval(agentId, requestId, decision);
      if (!result.ok) log(`approval ignored: ${result.error}`);
      // Beans for a quick answer: allow and deny pay the same, so Beans never nudge toward Allow
      else deps.getEconomy()?.ownerAnsweredApproval(agentId, requestId);
    },
  );

  ipcMain.handle(IPC.stopAgent, (_event, agentId: unknown) => {
    const manager = deps.getManager();
    if (!manager || !isId(agentId)) return;
    manager.stop(agentId);
  });

  ipcMain.handle(IPC.getCliStatus, (): CliStatus | null => deps.store.get().cliStatus);
  ipcMain.handle(IPC.recheckCli, (): Promise<CliStatus> => deps.recheckCli());

  ipcMain.handle(IPC.updateAgent, (_event, agentId: unknown, patch: unknown): UpdateAgentResult => {
    const manager = deps.getManager();
    if (!manager) return { ok: false, error: 'Agents are unavailable (database error).' };
    if (!isId(agentId)) return { ok: false, error: 'Bad request.' };
    return manager.updateAgent(agentId, patch);
  });

  ipcMain.handle(
    IPC.moveAgentToRoom,
    (_event, agentId: unknown, roomId: unknown, options: unknown): UpdateAgentResult => {
      const manager = deps.getManager();
      if (!manager) return { ok: false, error: 'Agents are unavailable (database error).' };
      if (!isId(agentId) || !isId(roomId)) return { ok: false, error: 'Bad request.' };
      return manager.moveToRoom(agentId, roomId, options);
    },
  );

  // Session continuity with the Claude apps (handoff/)
  ipcMain.handle(IPC.handoffTerminal, (_event, agentId: unknown): HandoffResult => {
    const service = deps.getSessionHandoff();
    if (!service || !isId(agentId)) return { ok: false, error: 'Bad request.' };
    return service.openInTerminal(agentId);
  });
  ipcMain.handle(IPC.handoffClaudeApp, async (_event, agentId: unknown): Promise<HandoffResult> => {
    const service = deps.getSessionHandoff();
    if (!service || !isId(agentId)) return { ok: false, error: 'Bad request.' };
    return service.openInClaudeApp(agentId);
  });
  ipcMain.handle(IPC.handoffTakeBack, (_event, agentId: unknown): HandoffResult => {
    const manager = deps.getManager();
    if (!manager || !isId(agentId)) return { ok: false, error: 'Bad request.' };
    return manager.takeBack(agentId);
  });
  ipcMain.handle(IPC.handoffMakeCopy, (_event, agentId: unknown): HandoffResult => {
    const manager = deps.getManager();
    if (!manager || !isId(agentId)) return { ok: false, error: 'Bad request.' };
    const made = manager.makeCopy(agentId);
    if (made.ok) deps.getQueue()?.wake();
    return made.ok
      ? {
          ok: true,
          note: 'Your next message continues this conversation in a new session. The original is left alone.',
        }
      : made;
  });

  ipcMain.handle(IPC.newSession, (_event, agentId: unknown): SimpleResult => {
    const manager = deps.getManager();
    if (!manager) return { ok: false, error: 'Agents are unavailable (database error).' };
    if (!isId(agentId)) return { ok: false, error: 'Bad request.' };
    return manager.newSession(agentId);
  });

  ipcMain.handle(IPC.pickWorkspaceFolder, async (event): Promise<string | null> => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title: 'Choose the folder this agent works in',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  ipcMain.handle(IPC.listAlwaysAllow, (_event, agentId: unknown): string[] => {
    const manager = deps.getManager();
    return manager && isId(agentId) ? manager.listAlwaysAllow(agentId) : [];
  });

  ipcMain.handle(IPC.revokeAlwaysAllow, (_event, agentId: unknown, key: unknown): SimpleResult => {
    const manager = deps.getManager();
    if (!manager) return { ok: false, error: 'Agents are unavailable (database error).' };
    if (!isId(agentId) || !isId(key)) return { ok: false, error: 'Bad request.' };
    return manager.revokeAlwaysAllow(agentId, key);
  });

  ipcMain.handle(IPC.createAgent, (_event, input: unknown): Promise<CreateAgentResult> => {
    const manager = deps.getManager();
    if (!manager) {
      return Promise.resolve({ ok: false, error: 'Agents are unavailable (database error).' });
    }
    // Validates the form itself; makes a git worktree first when the project is a git repository
    return manager.createAgentIsolated(input);
  });

  ipcMain.handle(IPC.removeAgent, (_event, agentId: unknown): SimpleResult => {
    const manager = deps.getManager();
    if (!manager) return { ok: false, error: 'Agents are unavailable (database error).' };
    if (!isId(agentId)) return { ok: false, error: 'Bad request.' };
    return manager.removeAgent(agentId);
  });

  ipcMain.handle(IPC.toggleDoneWatch, (_event, agentId: unknown): boolean =>
    isId(agentId) ? deps.toggleDoneWatch(agentId) : false,
  );

  ipcMain.handle(IPC.openAgentFolder, (_event, agentId: unknown): Promise<SimpleResult> =>
    isId(agentId)
      ? deps.openAgentFolder(agentId)
      : Promise.resolve({ ok: false, error: 'Bad request.' }),
  );

  ipcMain.handle(IPC.getMessages, (_event, agentId: unknown): ChatMessage[] => {
    const manager = deps.getManager();
    return manager && isId(agentId) ? manager.getMessages(agentId) : [];
  });

  ipcMain.handle(IPC.defaultWorkspace, (_event, adapter: unknown, name: unknown): string => {
    const manager = deps.getManager();
    if (!manager || (adapter !== 'mock' && !isEngine(adapter))) return '';
    return manager.defaultWorkspaceFor(
      adapter as AdapterKind,
      typeof name === 'string' ? name.slice(0, 80) : '',
      null,
    );
  });

  ipcMain.handle(IPC.pickVrmFile, (event): Promise<VrmFile | null> => {
    return pickVrm(BrowserWindow.fromWebContents(event.sender));
  });

  ipcMain.handle(IPC.getSavedVrm, async (_event, agentId: unknown): Promise<VrmFile | null> => {
    const manager = deps.getManager();
    const db = deps.getDb();
    if (!manager || !db || !isId(agentId) || !manager.has(agentId)) return null;
    try {
      const path = getVrmPath(db, agentId);
      return path && isVrmPath(path) ? await readVrmFile(path) : null;
    } catch (error) {
      logError('saved VRM could not be read:', error);
      return null;
    }
  });

  ipcMain.handle(IPC.saveVrmChoice, (_event, agentId: unknown, path: unknown): void => {
    const manager = deps.getManager();
    const db = deps.getDb();
    if (!manager || !db || !isId(agentId) || !manager.has(agentId)) return;
    if (path !== null && !isVrmPath(path)) return;
    setVrmPath(db, agentId, path);
  });

  ipcMain.handle(IPC.listUserCharacters, (): UserCharacterFile[] =>
    listUserCharacters(assetRoots().user),
  );

  // The user's own characters (import, edit, remove): src/main/customCharacters/.
  registerCustomCharacterIpc({
    root: () => assetRoots().user,
    agents: () => deps.getManager(),
    settings: () => deps.getSettings(),
  });

  ipcMain.handle(
    IPC.setAgentCharacter,
    (_event, agentId: unknown, characterId: unknown, source?: unknown): SimpleResult => {
      const manager = deps.getManager();
      if (!manager) return { ok: false, error: 'Agents are unavailable (database error).' };
      if (!isId(agentId)) return { ok: false, error: 'Bad request.' };
      // How it was chosen: the user's pick (the default for a caller that does not say) or the
      // random draw.
      return manager.setCharacter(agentId, characterId, source ?? 'owner');
    },
  );

  ipcMain.handle(IPC.startHandoff, (_event, raw: unknown): StartHandoffResult => {
    const engine = deps.getHandoffs();
    if (!engine) return { ok: false, error: 'Agents are unavailable (database error).' };
    const parsed = parseStartHandoff(raw);
    if (!parsed.ok) return parsed;
    const ticket = mintTicket('handoff');
    return engine.startOwnerHandoff(parsed.input, ticket);
  });

  ipcMain.handle(IPC.cancelHandoff, (_event, handoffId: unknown): SimpleResult => {
    const engine = deps.getHandoffs();
    if (!engine || !isId(handoffId)) return { ok: false, error: 'Bad request.' };
    return engine.cancel(handoffId);
  });

  ipcMain.handle(IPC.handoffArrived, (_event, handoffId: unknown): SimpleResult => {
    const engine = deps.getHandoffs();
    if (!engine || !isId(handoffId)) return { ok: false, error: 'Bad request.' };
    return engine.arrived(handoffId);
  });

  ipcMain.handle(IPC.listHandoffs, (): Handoff[] => deps.getHandoffs()?.list() ?? []);

  const unavailable = { ok: false as const, error: 'Agents are unavailable (database error).' };

  /** The agents a workflow can use (terminal sessions cannot run steps), with their folders */
  const workflowAgents = (): {
    id: string;
    name: string;
    workspacePath: string;
    roomId: string | null;
  }[] =>
    (deps.getManager()?.list() ?? [])
      .filter((a) => a.config.adapter !== 'external')
      .map((a) => ({
        id: a.config.id,
        name: a.config.name,
        workspacePath: a.config.workspacePath,
        roomId: a.config.roomId ?? null,
      }));
  const workflowRooms = (): { id: string; name: string }[] =>
    (deps.getRooms()?.list() ?? []).map((r) => ({ id: r.id, name: r.name }));

  // after a workflow was saved, renamed or deleted: tell the windows, and the arming overview.
  const workflowsChanged = (db: Db): void => {
    broadcastWorkflows(listWorkflows(db));
    deps.getDispatcher()?.refresh();
  };

  ipcMain.handle(IPC.listWorkflows, (): Workflow[] => {
    const db = deps.getDb();
    return db ? listWorkflows(db) : [];
  });

  // Validate (errors block, warnings do not), normalize and store a workflow.
  const saveChecked = (db: Db, input: SaveWorkflowInput): SaveWorkflowResult => {
    const agents = workflowAgents();
    const steps = normalizeSteps(input.steps);
    const problem = validateWorkflow(
      { name: input.name, steps, ...(input.trigger ? { trigger: input.trigger } : {}) },
      {
        agentIds: agents.map((a) => a.id),
        workspaceOf: (id) => agents.find((a) => a.id === id)?.workspacePath,
        rooms: workflowRooms(),
        roomOf: (id) => agents.find((a) => a.id === id)?.roomId,
      },
    ).find((i) => i.severity === 'error');
    if (problem) return { ok: false, error: problem.message };
    try {
      if (input.id !== undefined && !getWorkflow(db, input.id)) {
        return { ok: false, error: 'That workflow is gone.' };
      }
      const workflow = saveWorkflow(db, { ...input, steps });
      if (!workflow) return { ok: false, error: 'That workflow is gone.' };
      workflowsChanged(db);
      return { ok: true, workflow };
    } catch (error) {
      logError('could not save the workflow:', error);
      return { ok: false, error: 'Could not save the workflow.' };
    }
  };

  ipcMain.handle(IPC.saveWorkflow, (_event, raw: unknown): SaveWorkflowResult => {
    const db = deps.getDb();
    if (!db || !deps.getManager()) return unavailable;
    const parsed = parseSaveWorkflow(raw);
    if (!parsed.ok) return parsed;
    return saveChecked(db, parsed.input);
  });

  ipcMain.handle(
    IPC.installWorkflowTemplate,
    (
      _event,
      templateId: unknown,
      assignments: unknown,
      workspacePath: unknown,
    ): SaveWorkflowResult => {
      const db = deps.getDb();
      if (!db || !deps.getManager()) return unavailable;
      const parsed = parseInstallTemplate(templateId, assignments, workspacePath);
      if (!parsed.ok) return parsed;
      const template = templateById(parsed.templateId);
      if (!template) return { ok: false, error: 'That template is gone.' };
      const installed = installTemplate(template, parsed.assignments, parsed.workspacePath);
      if (!installed.ok) return installed;
      // Installing creates a DISARMED workflow: no grant exists until the user arms it
      return saveChecked(db, installed.input);
    },
  );

  ipcMain.handle(IPC.renameWorkflow, (_event, id: unknown, name: unknown): SimpleResult => {
    const db = deps.getDb();
    if (!db) return unavailable;
    const parsed = parseWorkflowName(name);
    if (!parsed.ok) return parsed;
    if (!isId(id)) return { ok: false, error: 'Bad request.' };
    try {
      if (!renameWorkflow(db, id, parsed.name)) {
        return { ok: false, error: 'That workflow is gone.' };
      }
      workflowsChanged(db);
      return { ok: true };
    } catch (error) {
      logError('could not rename the workflow:', error);
      return { ok: false, error: 'Could not rename the workflow.' };
    }
  });

  ipcMain.handle(IPC.duplicateWorkflow, (_event, id: unknown): SaveWorkflowResult => {
    const db = deps.getDb();
    if (!db) return unavailable;
    if (!isId(id)) return { ok: false, error: 'Bad request.' };
    try {
      const copy = duplicateWorkflow(db, id);
      if (!copy) return { ok: false, error: 'That workflow is gone.' };
      workflowsChanged(db);
      return { ok: true, workflow: copy };
    } catch (error) {
      logError('could not duplicate the workflow:', error);
      return { ok: false, error: 'Could not duplicate the workflow.' };
    }
  });

  ipcMain.handle(IPC.deleteWorkflow, (_event, id: unknown): SimpleResult => {
    const db = deps.getDb();
    if (!db) return unavailable;
    if (!isId(id)) return { ok: false, error: 'Bad request.' };
    if (deps.getWorkflows()?.hasActiveRun(id)) {
      return { ok: false, error: 'This workflow is running. Stop the run first.' };
    }
    try {
      if (!deleteWorkflow(db, id)) return { ok: false, error: 'That workflow is gone.' };
      workflowsChanged(db);
      return { ok: true };
    } catch (error) {
      logError('could not delete the workflow:', error);
      return { ok: false, error: 'Could not delete the workflow.' };
    }
  });

  ipcMain.handle(IPC.listWorkflowRuns, (): WorkflowRunView[] => deps.getWorkflows()?.list() ?? []);

  ipcMain.handle(
    IPC.previewWorkflow,
    (
      _event,
      workflowId: unknown,
      input: unknown,
    ): { ok: true; preview: DryRunPreview } | { ok: false; error: string } => {
      const db = deps.getDb();
      if (!db || !deps.getManager()) return unavailable;
      if (!isId(workflowId) || typeof input !== 'string')
        return { ok: false, error: 'Bad request.' };
      const workflow = getWorkflow(db, workflowId);
      if (!workflow) return { ok: false, error: 'That workflow is gone.' };
      const settings = deps.getSettings().getAll();
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      return {
        ok: true,
        preview: buildDryRun(workflow, {
          agents: workflowAgents(),
          rooms: workflowRooms(),
          input,
          today: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
          allowedChecksFor: (ws) =>
            allowedCheckCommands(
              {
                checkCommands: settings['workflows.checkCommands'],
                testCommand: testCommandFor(settings, ws),
              },
              ws,
            ),
          testCommandFor: (ws) => testCommandFor(settings, ws),
        }),
      };
    },
  );

  ipcMain.handle(
    IPC.startWorkflow,
    (_event, workflowId: unknown, input: unknown): StartWorkflowResult => {
      const runner = deps.getWorkflows();
      if (!runner) return unavailable;
      if (!isId(workflowId) || typeof input !== 'string') {
        return { ok: false, error: 'Bad request.' };
      }
      // Validate first: a request that cannot start never earns tickets.
      const check = runner.canStart(workflowId, input);
      if (!check.ok) return check;
      const tickets = Array.from({ length: check.turns }, () => mintTicket('workflow-step'));
      return runner.start(workflowId, input, tickets);
    },
  );

  ipcMain.handle(IPC.pauseWorkflowRun, (_event, runId: unknown): SimpleResult => {
    const runner = deps.getWorkflows();
    if (!runner || !isId(runId)) return { ok: false, error: 'Bad request.' };
    return runner.pause(runId);
  });

  ipcMain.handle(IPC.resumeWorkflowRun, (_event, runId: unknown): SimpleResult => {
    const runner = deps.getWorkflows();
    if (!runner || !isId(runId)) return { ok: false, error: 'Bad request.' };
    return runner.resume(runId);
  });

  ipcMain.handle(
    IPC.stopWorkflowRun,
    (_event, runId: unknown, stopCurrentTurn: unknown): SimpleResult => {
      const runner = deps.getWorkflows();
      if (!runner || !isId(runId)) return { ok: false, error: 'Bad request.' };
      return runner.stop(runId, stopCurrentTurn !== false);
    },
  );

  /** Retry step and Edit-and-retry: a NEW user gesture, one ticket per retried agent turn */
  const retryRun = (runId: unknown, instruction?: unknown): SimpleResult => {
    const runner = deps.getWorkflows();
    if (!runner || !isId(runId)) return { ok: false, error: 'Bad request.' };
    if (
      instruction !== undefined &&
      (typeof instruction !== 'string' ||
        instruction.trim() === '' ||
        instruction.length > MAX_TEMPLATE_LENGTH)
    ) {
      return { ok: false, error: 'Type the instruction to send (up to 8000 characters).' };
    }
    const check = runner.canRetry(runId); // validate first
    if (!check.ok) return check;
    const tickets = Array.from({ length: check.turns }, () => mintTicket('workflow-retry'));
    return runner.retryStep(runId, tickets, instruction);
  };
  ipcMain.handle(IPC.retryWorkflowStep, (_event, runId: unknown): SimpleResult => retryRun(runId));
  ipcMain.handle(
    IPC.editRetryWorkflowStep,
    (_event, runId: unknown, instruction: unknown): SimpleResult =>
      retryRun(runId, instruction ?? ''),
  );

  ipcMain.handle(IPC.skipWorkflowStep, (_event, runId: unknown): SimpleResult => {
    const runner = deps.getWorkflows();
    if (!runner || !isId(runId)) return { ok: false, error: 'Bad request.' };
    return runner.skipStep(runId);
  });

  ipcMain.handle(IPC.decideWorkflowGate, (_event, runId: unknown, raw: unknown): SimpleResult => {
    const runner = deps.getWorkflows();
    if (!runner || !isId(runId)) return { ok: false, error: 'Bad request.' };
    const parsed = parseGateDecision(raw);
    if (!parsed.ok) return parsed;
    return runner.decideGate(runId, parsed.decision);
  });

  ipcMain.handle(IPC.topUpWorkflowRun, (_event, runId: unknown): SimpleResult => {
    const runner = deps.getWorkflows();
    if (!runner || !isId(runId)) return { ok: false, error: 'Bad request.' };
    const check = runner.canTopUp(runId); // validate first
    if (!check.ok) return check;
    const tickets = Array.from({ length: check.turns }, () => mintTicket('workflow-topup'));
    return runner.topUp(runId, tickets);
  });

  ipcMain.handle(IPC.listWorkflowHistory, (_event, raw: unknown): RunSummary[] => {
    const db = deps.getDb();
    return db ? listRunHistory(db, parseHistoryFilter(raw)) : [];
  });

  ipcMain.handle(IPC.getWorkflowReplay, (_event, runId: unknown): ReplayResult => {
    const db = deps.getDb();
    if (!db) return unavailable;
    if (!isId(runId)) return { ok: false, error: 'Bad request.' };
    const run = getRunSummary(db, runId);
    if (!run) return { ok: false, error: 'That run is gone.' };
    const steps = getRunSteps(db, runId) ?? undefined;
    return {
      ok: true,
      replay: {
        run,
        events: listRunEvents(db, runId),
        turnsToReplay: 0,
        ...(steps ? { steps } : {}),
      },
    };
  });

  ipcMain.handle(IPC.getArmSheet, (_event, workflowId: unknown): ArmSheet | null => {
    if (!isId(workflowId)) return null;
    return deps.getDispatcher()?.armingSheet(workflowId) ?? null;
  });

  ipcMain.handle(IPC.armWorkflow, (_event, raw: unknown): ArmResult => {
    const dispatcher = deps.getDispatcher();
    if (!dispatcher) return unavailable;
    const parsed = parseArmRequest(raw);
    if (!parsed.ok) return parsed;
    return dispatcher.arm(parsed.request);
  });

  ipcMain.handle(IPC.disarmWorkflow, (_event, workflowId: unknown): SimpleResult => {
    const dispatcher = deps.getDispatcher();
    if (!dispatcher || !isId(workflowId)) return { ok: false, error: 'Bad request.' };
    dispatcher.disarm(workflowId);
    return { ok: true };
  });

  ipcMain.handle(IPC.pauseAllWorkflows, () => ({
    ok: true as const,
    ...(deps.getDispatcher()?.pauseAll() ?? { grants: 0, runs: 0 }),
  }));
  ipcMain.handle(IPC.rearmAllWorkflows, () => ({
    ok: true as const,
    ...(deps.getDispatcher()?.rearmAll() ?? { grants: 0, runs: 0 }),
  }));
  ipcMain.handle(IPC.stopAllWorkflows, () => ({
    ok: true as const,
    ...(deps.getDispatcher()?.stopAll() ?? { grants: 0, runs: 0 }),
  }));
  ipcMain.handle(
    IPC.getAutomationStatus,
    (): AutomationStatus => deps.getDispatcher()?.status() ?? EMPTY_AUTOMATION_STATUS,
  );

  ipcMain.handle(
    IPC.inspectProject,
    (_event, path: unknown, agentName: unknown): Promise<ProjectInfo> => {
      const folder = parseFolderPath(path);
      if (!folder) return Promise.resolve({ gitAvailable: true, isRepo: false });
      return inspectProject(
        folder,
        typeof agentName === 'string' ? agentName.slice(0, 80) : undefined,
      );
    },
  );

  ipcMain.handle(IPC.listWorktrees, (_event, repoPath: unknown): Promise<WorktreeInfo[]> => {
    const folder = parseFolderPath(repoPath);
    return folder ? listWorktrees(folder) : Promise.resolve([]);
  });

  ipcMain.handle(
    IPC.removeWorktree,
    async (_event, raw: unknown): Promise<RemoveWorktreeResult> => {
      const parsed = parseRemoveWorktree(raw);
      if (!parsed.ok) return { ok: false, code: 'bad-request', error: parsed.error };
      const { path, force, deleteBranch } = parsed.request;
      const subject = worktreeSubject(path);
      const repo = await mainRepoRoot(path);
      const result = await removeWorktree(path, {
        confirmToken: mintConfirm('remove-worktree', subject),
        // Each extra flag is its own confirmation in the dialog; without it no token exists
        forceToken: force === true ? mintConfirm('force-remove-worktree', subject) : null,
        deleteBranchToken: deleteBranch === true ? mintConfirm('delete-branch', subject) : null,
      });
      if (result.ok && repo) {
        broadcastWorktrees({ repoRoot: repo, worktrees: await listWorktrees(repo) });
      }
      return result;
    },
  );

  ipcMain.handle(IPC.listSnapshots, (_event, agentId: unknown): SnapshotInfo[] => {
    const snapshots = deps.getSnapshots();
    return snapshots && isId(agentId) ? snapshots.listSnapshots(agentId) : [];
  });

  ipcMain.handle(
    IPC.previewRewind,
    (_event, agentId: unknown, turnId: unknown): Promise<PreviewRewindResult> => {
      const snapshots = deps.getSnapshots();
      if (!snapshots) return Promise.resolve({ ok: false, error: 'Snapshots are unavailable.' });
      if (!isId(agentId) || !isId(turnId))
        return Promise.resolve({ ok: false, error: 'Bad request.' });
      return snapshots.previewRewind(agentId, turnId);
    },
  );

  ipcMain.handle(IPC.rewind, (_event, agentId: unknown, turnId: unknown): Promise<RewindResult> => {
    const snapshots = deps.getSnapshots();
    if (!snapshots) return Promise.resolve({ ok: false, error: 'Snapshots are unavailable.' });
    if (!isId(agentId) || !isId(turnId))
      return Promise.resolve({ ok: false, error: 'Bad request.' });
    return snapshots.rewind(agentId, turnId, {
      confirmToken: mintConfirm('rewind', rewindSubject(agentId, turnId)),
    });
  });

  ipcMain.handle(
    IPC.listCollisions,
    (): CollisionState => deps.getCollisions()?.list() ?? { collisions: [], choices: [] },
  );

  ipcMain.handle(IPC.dismissCollision, (_event, collisionId: unknown): SimpleResult => {
    const monitor = deps.getCollisions();
    if (!monitor || !isId(collisionId)) return { ok: false, error: 'Bad request.' };
    return monitor.dismiss(collisionId);
  });

  ipcMain.handle(
    IPC.pauseAgentForCollision,
    (_event, collisionId: unknown, agentId: unknown): SimpleResult => {
      const monitor = deps.getCollisions();
      if (!monitor || !isId(collisionId) || !isId(agentId))
        return { ok: false, error: 'Bad request.' };
      return monitor.pauseAgent(collisionId, agentId);
    },
  );

  ipcMain.handle(IPC.handFileTo, (_event, collisionId: unknown, agentId: unknown): SimpleResult => {
    const monitor = deps.getCollisions();
    if (!monitor || !isId(collisionId) || !isId(agentId))
      return { ok: false, error: 'Bad request.' };
    return monitor.handFileTo(collisionId, agentId);
  });

  ipcMain.handle(IPC.listGuardRules, (): GuardRule[] => deps.getGuard()?.list() ?? []);

  ipcMain.handle(IPC.saveGuardRule, (_event, input: unknown) => {
    const guard = deps.getGuard();
    return guard ? guard.save(input) : unavailable;
  });

  ipcMain.handle(IPC.deleteGuardRule, (_event, ruleId: unknown): SimpleResult => {
    const guard = deps.getGuard();
    if (!guard) return unavailable;
    if (!isId(ruleId)) return { ok: false, error: 'Bad request.' };
    return guard.delete(ruleId);
  });

  ipcMain.handle(IPC.toggleGuardRule, (_event, ruleId: unknown, enabled: unknown) => {
    const guard = deps.getGuard();
    if (!guard) return unavailable;
    if (!isId(ruleId) || typeof enabled !== 'boolean')
      return { ok: false as const, error: 'Bad request.' };
    return guard.toggle(ruleId, enabled);
  });

  ipcMain.handle(
    IPC.recentGuardBlocks,
    (_event, limit: unknown): GuardBlock[] =>
      deps
        .getGuard()
        ?.recentBlocks(typeof limit === 'number' && Number.isFinite(limit) ? limit : 20) ?? [],
  );

  ipcMain.handle(IPC.listReviews, (): ReviewItem[] => deps.getReviews()?.list() ?? []);

  ipcMain.handle(IPC.getReviewDiff, (_event, reviewId: unknown): Promise<ReviewDiffResult> => {
    const reviews = deps.getReviews();
    if (!reviews)
      return Promise.resolve({ ok: false, error: 'Agents are unavailable (database error).' });
    if (!isId(reviewId)) return Promise.resolve({ ok: false, error: 'Bad request.' });
    return reviews.getDiff(reviewId);
  });

  ipcMain.handle(IPC.acceptReview, (_event, raw: unknown): Promise<ReviewActionResult> => {
    const reviews = deps.getReviews();
    if (!reviews) return Promise.resolve(unavailable);
    const parsed = parseAcceptReview(raw);
    if (!parsed.ok) return Promise.resolve(parsed);
    const { reviewId, commit } = parsed.request;
    return reviews.accept(parsed.request, {
      confirmToken: commit ? mintConfirm('commit-review', reviewId) : null,
    });
  });

  ipcMain.handle(
    IPC.mergeWorktree,
    (_event, reviewId: unknown, message: unknown): Promise<MergeWorktreeResult> => {
      const reviews = deps.getReviews();
      if (!reviews) {
        return Promise.resolve({
          ok: false,
          code: 'failed',
          error: 'Agents are unavailable (database error).',
        });
      }
      if (!isId(reviewId))
        return Promise.resolve({ ok: false, code: 'failed', error: 'Bad request.' });
      return reviews.mergeWorktree(reviewId, {
        confirmToken: mintConfirm('merge-worktree', reviewId),
        ...(typeof message === 'string' ? { message: message.slice(0, 500) } : {}),
      });
    },
  );

  ipcMain.handle(
    IPC.sendBackReview,
    (_event, reviewId: unknown, note: unknown): ReviewActionResult => {
      const reviews = deps.getReviews();
      if (!reviews) return unavailable;
      if (!isId(reviewId) || typeof note !== 'string') return { ok: false, error: 'Bad request.' };
      const check = reviews.checkSendBack(reviewId, note); // validate first: a bad request earns no ticket
      if (!check.ok) return check;
      const ticket = mintTicket('review-send-back'); // ONE ticket: exactly one turn
      return reviews.sendBack(reviewId, note, ticket);
    },
  );

  ipcMain.handle(IPC.discardReview, (_event, reviewId: unknown): Promise<ReviewActionResult> => {
    const reviews = deps.getReviews();
    if (!reviews) return Promise.resolve(unavailable);
    if (!isId(reviewId)) return Promise.resolve({ ok: false, error: 'Bad request.' });
    const subject = reviews.rewindSubjectFor(reviewId);
    if (!subject) return Promise.resolve({ ok: false, error: 'That review is gone.' });
    return reviews.discard(reviewId, { confirmToken: mintConfirm('rewind', subject) });
  });

  ipcMain.handle(IPC.previewPullRequest, (_event, reviewId: unknown): Promise<PrPreviewResult> => {
    const github = deps.getGithub();
    if (!github)
      return Promise.resolve({
        ok: false,
        code: 'unknown',
        error: 'GitHub is unavailable (database error).',
      });
    if (!isId(reviewId))
      return Promise.resolve({ ok: false, code: 'unknown', error: 'Bad request.' });
    return github.pullRequests.preview(reviewId);
  });

  ipcMain.handle(IPC.createPullRequest, (_event, raw: unknown): Promise<CreatePrResult> => {
    const github = deps.getGithub();
    if (!github)
      return Promise.resolve({
        ok: false,
        code: 'unknown',
        error: 'GitHub is unavailable (database error).',
      });
    const parsed = parseCreatePr(raw);
    if (!parsed.ok) return Promise.resolve({ ok: false, code: 'unknown', error: parsed.error });
    return github.pullRequests.create(parsed.request, {
      confirmToken: mintConfirm('create-pr', parsed.request.reviewId),
    });
  });

  const githubOff: GithubState = {
    gh: { state: 'missing' },
    projects: [],
    fake: false,
    syncing: false,
  };
  ipcMain.handle(
    IPC.getGithub,
    (): GithubState => deps.getGithub()?.intake.getState() ?? githubOff,
  );
  ipcMain.handle(IPC.recheckGithub, async (): Promise<GithubState> => {
    const github = deps.getGithub();
    if (!github) return githubOff;
    await github.intake.recheck();
    return github.intake.getState();
  });
  ipcMain.handle(
    IPC.setGithubIntake,
    (_event, roomId: unknown, on: unknown): Promise<GithubResult> => {
      const github = deps.getGithub();
      if (!github || !isId(roomId) || typeof on !== 'boolean')
        return Promise.resolve({ ok: false, error: 'Bad request.' });
      return github.intake.setIntake(roomId, on);
    },
  );
  ipcMain.handle(IPC.refreshGithubIssues, (): Promise<GithubResult> => {
    const github = deps.getGithub();
    return github
      ? github.intake.refresh()
      : Promise.resolve({ ok: false, error: 'GitHub is unavailable.' });
  });
  ipcMain.handle(IPC.openGithubPage, (_event, url: unknown): Promise<GithubResult> => {
    const github = deps.getGithub();
    return github
      ? openGithubPage(github, url)
      : Promise.resolve({ ok: false, error: 'GitHub is unavailable.' });
  });

  ipcMain.handle(IPC.listTasks, (): Task[] => deps.getTasks()?.list() ?? []);
  ipcMain.handle(IPC.listTimeline, (): TimelineEntry[] => deps.getTimeline()?.list() ?? []);

  ipcMain.handle(IPC.listOffTrack, (): OffTrackAlert[] => deps.getOffTrack()?.list() ?? []);
  ipcMain.handle(IPC.dismissOffTrack, (_event, alertId: unknown): boolean =>
    typeof alertId === 'string' && alertId.length > 0 && alertId.length < 400
      ? (deps.getOffTrack()?.dismiss(alertId) ?? false)
      : false,
  );

  // The Run view: read only. Nothing here starts a turn, spends a ticket or changes an agent.
  ipcMain.handle(
    IPC.listRuns,
    (_event, raw: unknown): TurnSummary[] => deps.getRuns()?.list(parseRunQuery(raw)) ?? [],
  );
  ipcMain.handle(IPC.getRun, (_event, agentId: unknown, turnId: unknown): RunTurn | null =>
    typeof agentId === 'string' && typeof turnId === 'string'
      ? (deps.getRuns()?.get(agentId, turnId) ?? null)
      : null,
  );
  ipcMain.handle(IPC.clearRunHistory, (): number => deps.getRuns()?.clear() ?? 0);

  ipcMain.handle(IPC.createTask, (_event, raw: unknown): TaskResult => {
    const tasks = deps.getTasks();
    if (!tasks) return unavailable;
    const parsed = parseCreateTask(raw);
    if (!parsed.ok) return parsed;
    return tasks.create(parsed.input);
  });

  ipcMain.handle(IPC.updateTask, (_event, taskId: unknown, raw: unknown): TaskResult => {
    const tasks = deps.getTasks();
    if (!tasks) return unavailable;
    if (!isId(taskId)) return { ok: false, error: 'Bad request.' };
    const parsed = parseUpdateTask(raw);
    if (!parsed.ok) return parsed;
    return tasks.update(taskId, parsed.patch);
  });

  ipcMain.handle(IPC.deleteTask, (_event, taskId: unknown): SimpleResult => {
    const tasks = deps.getTasks();
    if (!tasks) return unavailable;
    if (!isId(taskId)) return { ok: false, error: 'Bad request.' };
    return tasks.delete(taskId);
  });

  ipcMain.handle(IPC.assignTask, (_event, taskId: unknown, agentId: unknown): AssignTaskResult => {
    const tasks = deps.getTasks();
    if (!tasks) return unavailable;
    if (!isId(taskId) || !isId(agentId)) return { ok: false, error: 'Bad request.' };
    const check = tasks.checkAssign(taskId, agentId); // validate first: a bad drop earns no ticket
    if (!check.ok) return check;
    const ticket = mintTicket('task-assign'); // ONE ticket: exactly one turn
    return tasks.assign(taskId, agentId, ticket);
  });

  const devFolders = createDevFolderPicker(process.env, app.isPackaged);
  ipcMain.handle(IPC.pickFolder, async (event, purpose: unknown): Promise<string | null> => {
    const dev = devFolders.next();
    if (dev !== undefined) return dev;
    const win = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions = {
      title:
        purpose === 'parent' ? 'Choose where the project folder goes' : 'Choose the project folder',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  ipcMain.handle(IPC.listRooms, (): Room[] => deps.getRooms()?.list() ?? []);

  ipcMain.handle(IPC.createProject, (_event, raw: unknown): Promise<CreateProjectResult> => {
    const projects = deps.getProjects();
    if (!projects) return Promise.resolve(unavailable);
    return projects.create(raw); // validates the whole form itself, before touching anything
  });

  ipcMain.handle(IPC.inspectProjectPath, (_event, raw: unknown): Promise<ProjectPathInfo> => {
    const projects = deps.getProjects();
    if (!projects) {
      return Promise.reject(new Error('Rooms are unavailable (database error).'));
    }
    return projects.inspect(raw);
  });

  ipcMain.handle(IPC.openFolderAsRoom, async (_event, folder: unknown) => {
    const rooms = deps.getRooms();
    if (!rooms) return unavailable;
    const path = parseFolderPath(folder);
    if (!path) return { ok: false as const, error: 'Pick a folder.' };
    const info = await deps
      .getProjects()
      ?.inspect({ name: '', startFrom: 'existing', existingFolder: path });
    if (!info || info.problem)
      return { ok: false as const, error: info?.problem ?? 'That folder is not there.' };
    return rooms.openFolder(path, info.isGit);
  });

  ipcMain.handle(IPC.renameRoom, (_event, roomId: unknown, name: unknown): SimpleResult => {
    const rooms = deps.getRooms();
    if (!rooms) return unavailable;
    if (!isId(roomId)) return { ok: false, error: 'Bad request.' };
    return rooms.rename(roomId, name);
  });

  ipcMain.handle(IPC.removeRoom, (_event, roomId: unknown): SimpleResult => {
    const rooms = deps.getRooms();
    if (!rooms) return unavailable;
    if (!isId(roomId)) return { ok: false, error: 'Bad request.' };
    return rooms.remove(roomId);
  });

  ipcMain.handle(IPC.getRoomGoal, (_event, roomId: unknown): RoomGoal => {
    const rooms = deps.getRooms();
    return rooms && isId(roomId) ? rooms.getGoal(roomId) : NO_GOAL;
  });

  ipcMain.handle(IPC.setRoomGoal, (_event, roomId: unknown, raw: unknown): RoomGoalResult => {
    const rooms = deps.getRooms();
    if (!rooms) return unavailable;
    if (!isId(roomId)) return { ok: false, error: 'Bad request.' };
    const parsed = parseRoomGoalInput(raw);
    if (!parsed.ok) return parsed;
    return rooms.setGoal(roomId, parsed.value); // display only: nothing reads it to stop anything
  });

  ipcMain.handle(IPC.listAgentTemplates, (): AgentTemplate[] => deps.getTemplates()?.list() ?? []);

  ipcMain.handle(
    IPC.saveAgentTemplate,
    (_event, raw: unknown, id: unknown): AgentTemplateResult => {
      const templates = deps.getTemplates();
      if (!templates) return unavailable;
      if (id !== undefined && !isId(id)) return { ok: false, error: 'Bad request.' };
      return templates.save(raw, id as string | undefined);
    },
  );

  ipcMain.handle(IPC.deleteAgentTemplate, (_event, id: unknown): SimpleResult => {
    const templates = deps.getTemplates();
    if (!templates) return unavailable;
    if (!isId(id)) return { ok: false, error: 'Bad request.' };
    return templates.delete(id);
  });

  ipcMain.handle(IPC.listNotes, (_event, roomId: unknown): PinnedNote[] =>
    isId(roomId) ? (deps.getNotes()?.list(roomId) ?? []) : [],
  );

  ipcMain.handle(IPC.saveNote, (_event, raw: unknown): NoteResult => {
    const notes = deps.getNotes();
    if (!notes) return unavailable;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return { ok: false, error: 'Bad request.' };
    }
    const input = raw as Record<string, unknown>;
    if (!isId(input.roomId)) return { ok: false, error: 'Bad request.' };
    if (input.id !== undefined && !isId(input.id)) return { ok: false, error: 'Bad request.' };
    if (input.text !== undefined && typeof input.text !== 'string') {
      return { ok: false, error: 'Bad request.' };
    }
    if (input.pinned !== undefined && typeof input.pinned !== 'boolean') {
      return { ok: false, error: 'Bad request.' };
    }
    return notes.save({
      roomId: input.roomId,
      ...(input.id !== undefined ? { id: input.id } : {}),
      ...(input.text !== undefined ? { text: input.text } : {}),
      ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    });
  });

  ipcMain.handle(IPC.deleteNote, (_event, roomId: unknown, noteId: unknown): SimpleResult => {
    const notes = deps.getNotes();
    if (!notes) return unavailable;
    if (!isId(roomId) || !isId(noteId)) return { ok: false, error: 'Bad request.' };
    return notes.delete(roomId, noteId);
  });

  ipcMain.handle(IPC.previewClaudeMd, (_event, roomId: unknown): ClaudeMdPreview => {
    const notes = deps.getNotes();
    if (!notes) return unavailable;
    if (!isId(roomId)) return { ok: false, error: 'Bad request.' };
    return notes.previewClaudeMd(roomId);
  });

  ipcMain.handle(
    IPC.writeClaudeMd,
    (_event, roomId: unknown, fingerprint: unknown): WriteClaudeMdResult => {
      const notes = deps.getNotes();
      if (!notes) return unavailable;
      if (!isId(roomId)) return { ok: false, error: 'Bad request.' };
      return notes.writeClaudeMd(roomId, fingerprint); // refused unless it is the plan the user confirmed
    },
  );

  ipcMain.handle(IPC.setViewMode, (_event, raw: unknown): void => {
    const parsed = parseViewMode(raw);
    if (parsed.ok) deps.setViewMode(parsed.value);
  });
  ipcMain.handle(IPC.toggleViewMode, (): void => deps.toggleViewMode());
  ipcMain.handle(IPC.focusAgentInOffice, (_event, raw: unknown): void => {
    const parsed = parseFocusAgent(raw);
    if (parsed.ok) deps.focusAgentInOffice(parsed.value);
  });

  ipcMain.handle(IPC.answerCall, (_event, callId: unknown): SimpleResult => {
    const calls = deps.getCalls();
    if (!calls || !isId(callId)) return { ok: false, error: 'Bad request.' };
    return calls.answer(callId);
  });
  ipcMain.handle(IPC.snoozeCall, (_event, callId: unknown): SimpleResult => {
    const calls = deps.getCalls();
    if (!calls || !isId(callId)) return { ok: false, error: 'Bad request.' };
    return calls.snooze(callId);
  });
  ipcMain.handle(IPC.dismissCall, (_event, callId: unknown): SimpleResult => {
    const calls = deps.getCalls();
    if (!calls || !isId(callId)) return { ok: false, error: 'Bad request.' };
    return calls.dismiss(callId);
  });
  ipcMain.handle(IPC.openCall, (_event, agentId: unknown): void => {
    if (isId(agentId)) deps.openCallInOffice(agentId);
  });

  const homeUnavailable = { ok: false, code: 'unavailable' } as const;
  const homeError: HomeActionResult = { ok: false, error: 'The home is not available.' };
  const bad: HomeActionResult = { ok: false, error: 'Bad request.' };

  ipcMain.handle(IPC.getHome, (): HomeView | null => deps.getHome()?.getHome() ?? null);

  ipcMain.handle(IPC.saveHomeLayout, (_event, raw: unknown) => {
    const home = deps.getHome();
    if (!home) {
      return { ...homeUnavailable, issues: [{ path: '', message: 'The home is not available.' }] };
    }
    const parsed = parseSaveLayout(raw);
    if (!parsed.ok) {
      return { ok: false, code: 'invalid', issues: [{ path: '', message: parsed.error }] };
    }
    return home.saveLayout(parsed.value);
  });

  ipcMain.handle(IPC.buyHomeItem, (_event, raw: unknown) => {
    const home = deps.getHome();
    if (!home) return homeUnavailable;
    const parsed = parseBuyItem(raw);
    return parsed.ok ? home.buyItem(parsed.value) : ({ ok: false, code: 'unknown' } as const);
  });

  // Bot street: the real 20 Beans for repairing a prank on the user's fence.
  ipcMain.handle(IPC.payFenceRepair, (_event, raw: unknown) => {
    const home = deps.getHome();
    if (!home) return homeUnavailable;
    const parsed = parsePayFenceRepair(raw);
    return parsed.ok
      ? home.payFenceRepair(parsed.value)
      : ({ ok: false, code: 'invalid' } as const);
  });

  ipcMain.handle(IPC.upgradeHomeTier, (_event, raw: unknown) => {
    const home = deps.getHome();
    if (!home) return homeUnavailable;
    const parsed = parseTierId(raw);
    return parsed.ok ? home.upgradeTier(parsed.value) : ({ ok: false, code: 'unknown' } as const);
  });

  // Moving between the houses the user owns
  ipcMain.handle(IPC.moveHomeHouse, (_event, raw: unknown) => {
    const home = deps.getHome();
    if (!home) return homeUnavailable;
    const parsed = parseTierId(raw);
    return parsed.ok ? home.moveHouse(parsed.value) : ({ ok: false, code: 'unknown' } as const);
  });

  ipcMain.handle(IPC.buyHomeExpansion, (_event, raw: unknown) => {
    const home = deps.getHome();
    if (!home) return homeUnavailable;
    const parsed = parseHomeId(raw);
    return parsed.ok ? home.buyExpansion(parsed.value) : ({ ok: false, code: 'unknown' } as const);
  });

  ipcMain.handle(IPC.pinHomeSpot, (_event, agentId: unknown, uid: unknown): HomeActionResult => {
    const home = deps.getHome();
    if (!home) return homeError;
    const parsed = parsePinWorkSpot(agentId, uid);
    return parsed.ok ? home.pinWorkSpot(parsed.value.agentId, parsed.value.uid) : bad;
  });

  // privacy settings live on this computer only (home_kv); nothing is sent anywhere
  ipcMain.handle(
    IPC.getHomePrivacy,
    (): HousePrivacy => deps.getHome()?.getPrivacy() ?? DEFAULT_PRIVACY,
  );

  ipcMain.handle(IPC.setHomePrivacy, (_event, raw: unknown) => {
    const home = deps.getHome();
    if (!home) return { ok: false, error: 'The home is not available.' } as const;
    return home.setPrivacy(raw);
  });

  ipcMain.handle(IPC.setHomeAvatar, (_event, raw: unknown): HomeActionResult => {
    const home = deps.getHome();
    if (!home) return homeError;
    const parsed = parseCharacterId(raw);
    return parsed.ok ? home.setAvatar(parsed.value) : bad;
  });

  ipcMain.handle(IPC.resetHomeRoom, (_event, raw: unknown): HomeActionResult => {
    const home = deps.getHome();
    if (!home) return homeError;
    const parsed = parseHomeId(raw);
    return parsed.ok ? home.resetRoom(parsed.value) : bad;
  });

  ipcMain.handle(IPC.getWallet, (): Wallet => deps.getLedger()?.wallet() ?? { beans: 0, stars: 0 });

  ipcMain.handle(IPC.getLedger, (_event, raw: unknown): LedgerEntry[] => {
    const parsed = parseLedgerQuery(raw);
    return parsed.ok ? (deps.getLedger()?.list(parsed.value) ?? []) : [];
  });

  ipcMain.handle(
    IPC.listAchievements,
    (): AchievementView[] => deps.getEconomy()?.listAchievements() ?? [],
  );

  ipcMain.handle(
    IPC.getUpkeep,
    (): UpkeepView =>
      deps.getEconomy()?.upkeep() ?? {
        day: '1970-01-01',
        tokens: 0,
        line: 'the office drank 0 tokens of coffee',
      },
  );

  // The rank: the lifetime Beans earned (read from the ledger) and the one moment nobody has seen
  // yet
  ipcMain.handle(
    IPC.getRank,
    (): RankInfo => deps.getRanks()?.read() ?? { lifetime: 0, moment: null },
  );

  ipcMain.handle(IPC.exportHomeSnapshot, (_event, raw: unknown): SnapshotExportResult => {
    const home = deps.getHome();
    if (!home) return { ok: false, error: 'The home is not available.' };
    const parsed = parseSnapshotExport(raw);
    return parsed.ok ? home.exportSnapshot(parsed.value) : { ok: false, error: 'Bad request.' };
  });

  ipcMain.handle(IPC.getSettings, (): SettingsValues => deps.getSettings().getAll());

  ipcMain.handle(IPC.setSetting, (_event, key: unknown, value: unknown): SetSettingResult =>
    // the music folder is chosen only in main's own folder dialog (main/music), never written by a
    // page
    typeof key === 'string' && MAIN_ONLY_SETTINGS.has(key)
      ? { ok: false, error: 'This setting is changed with its own button.' }
      : deps.getSettings().set(key, value),
  );

  registerQueueIpc({
    getService: deps.getQueue,
    mint: () => mintTicket('queue-item'),
  });

  registerAttachmentsIpc({ getManager: deps.getManager });

  ipcMain.handle(IPC.externalHooksStatus, () => deps.getHooksInstaller().status());
  ipcMain.handle(IPC.externalHooksPreview, () => deps.getHooksInstaller().preview());
  ipcMain.handle(IPC.externalHooksInstall, (_event, fingerprint: unknown): ExternalHooksResult => {
    if (typeof fingerprint !== 'string' || fingerprint.length > 100) {
      return { ok: false, error: 'Bad request.' };
    }
    return deps.getHooksInstaller().install(fingerprint);
  });
  ipcMain.handle(IPC.externalHooksUninstall, () => deps.getHooksInstaller().uninstall());
  ipcMain.handle(
    IPC.externalDiscovery,
    (): ExternalDiscoverySummary =>
      deps.getDiscovery()?.summary() ?? { mode: 'ask', hooksInstalled: false, folders: [] },
  );
  ipcMain.handle(IPC.externalRefresh, async (): Promise<void> => {
    try {
      await deps.refreshDiscovery();
    } catch {
      // a scan that fails is tried again by the slow loop
    }
  });

  // ---- Sessions on this computer

  ipcMain.handle(IPC.foundProjects, async (): Promise<FoundResult> => {
    const catalog = deps.getSessionCatalog();
    if (!catalog) return { mode: 'ask', hooksInstalled: false, projects: [], now: Date.now() };
    return catalog.found();
  });
  ipcMain.handle(IPC.folderSessions, async (_event, folder: unknown): Promise<FolderSessions> => {
    const catalog = deps.getSessionCatalog();
    const clean = cleanFolder(folder);
    if (!catalog || clean === null) return { sessions: [], now: Date.now() };
    return catalog.list(clean);
  });
  ipcMain.handle(
    IPC.previewSession,
    async (_event, raw: unknown): Promise<SessionPreview | null> => {
      const catalog = deps.getSessionCatalog();
      const ref = parseSessionRef(raw);
      return catalog && ref ? catalog.preview(ref) : null;
    },
  );
  ipcMain.handle(
    IPC.helperTranscript,
    async (_event, agentId: unknown, helperId: unknown): Promise<HelperTranscript> => {
      if (!isId(agentId) || !isId(helperId)) return EMPTY_HELPER_TRANSCRIPT;
      return deps.readHelperTranscript(agentId, helperId);
    },
  );
  ipcMain.handle(
    IPC.continueSession,
    async (_event, raw: unknown): Promise<ContinueSessionResult> => {
      const catalog = deps.getSessionCatalog();
      const manager = deps.getManager();
      if (!catalog || !manager) return { ok: false, error: 'Sessions are unavailable right now.' };
      const result = await catalog.continueSession(manager, raw);
      // the window gets the answer, not the agent's whole state (it hears about the new agent
      // through the usual event)
      return result.ok
        ? { ok: true, agentId: result.agentId, roomId: result.roomId, reused: result.reused }
        : result;
    },
  );
  // Read-only: what Continue in Crew would do now. No agent is made, nothing is resumed, no ticket.
  ipcMain.handle(IPC.continueStatus, async (_event, raw: unknown): Promise<ContinueStatus> => {
    const catalog = deps.getSessionCatalog();
    const manager = deps.getManager();
    if (!catalog || !manager) return { found: false };
    return catalog.continueStatus(manager, raw);
  });

  ipcMain.handle(IPC.getAppInfo, (): AppInfo => deps.getAppInfo());
  ipcMain.handle(IPC.openLogsFolder, (): Promise<SimpleResult> => deps.openLogsFolder());
  ipcMain.handle(IPC.lookForNewerVersion, () => deps.lookForNewerVersion());
  ipcMain.handle(IPC.openDownloadPage, () => deps.openDownloadPage());
  ipcMain.handle(IPC.openDataFolder, (): Promise<SimpleResult> => deps.openDataFolder());
  ipcMain.handle(IPC.getStorageUsage, async (): Promise<StorageUsage> => {
    const storage = deps.getStorage();
    if (!storage) throw new Error('Crew is still starting.');
    return storage.usage();
  });
  ipcMain.handle(IPC.cleanUpStorage, async (): Promise<CleanupReport> => {
    const storage = deps.getStorage();
    if (!storage) throw new Error('Crew is still starting.');
    return storage.cleanUp();
  });
  ipcMain.handle(IPC.openStorageFolder, (_event, which: unknown): Promise<SimpleResult> =>
    isStorageFolderKey(which)
      ? deps.openStorageFolder(which)
      : Promise.resolve({ ok: false, error: 'Unknown folder.' }),
  );

  ipcMain.handle(IPC.getVoiceStatus, (): VoiceSetupStatus => deps.getVoiceSetup().getStatus());
  ipcMain.handle(IPC.downloadVoiceFiles, (): SimpleResult => deps.getVoiceSetup().startDownload());
  ipcMain.handle(IPC.cancelVoiceDownload, (): SimpleResult => deps.getVoiceSetup().cancel());
  ipcMain.handle(IPC.removeVoiceFiles, (): Promise<SimpleResult> => deps.getVoiceSetup().remove());
  ipcMain.handle(IPC.transcribeVoice, (_event, wav: unknown): Promise<TranscribeResult> =>
    deps.getWhisper().transcribe(wav),
  );
}

/** Send the current state to every open window */
export function broadcastState(state: AppState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.stateChanged, state);
  }
}

export function broadcastAgentEvent(message: AgentEventMessage): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.agentEvent, message);
  }
}

export function broadcastAgentUpdated(agent: AgentState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.agentUpdated, agent);
  }
}

export function broadcastQueue(snapshot: QueueSnapshot): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(QUEUE_IPC.changed, snapshot);
  }
}

export function broadcastHandoffs(handoffs: Handoff[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.handoffsChanged, handoffs);
  }
}

/** Send every saved workflow after one was created, changed or deleted */
export function broadcastWorkflows(workflows: Workflow[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.workflowsChanged, workflows);
  }
}

export function broadcastWorkflowRuns(runs: WorkflowRunView[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.workflowRunsChanged, runs);
  }
}

/** send the automation status (the "Automated turns" counter, grants, recent drops) */
export function broadcastAutomation(status: AutomationStatus): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.automationChanged, status);
  }
}

export function broadcastWorkflowNotice(notice: WorkflowNotice): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.workflowNotice, notice);
  }
}

export function broadcastAgentsChanged(agents: AgentState[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.agentsChanged, agents);
  }
}

export function broadcastNarration(message: NarrationMessage): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.narration, message);
  }
}

export function broadcastVoiceStatus(status: VoiceSetupStatus): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.voiceStatusChanged, status);
  }
}

export function broadcastSettings(settings: SettingsValues): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.settingsChanged, settings);
  }
}

export function broadcastWorktrees(change: WorktreesChanged): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.worktreesChanged, change);
  }
}

// Tell every window an agent's restore points changed.
export function broadcastSnapshots(change: SnapshotsChanged): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.snapshotsChanged, change);
  }
}

/** Tell every window the collisions waiting for the user changed */
export function broadcastCollisions(state: CollisionState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.collisionsChanged, state);
  }
}

/** Tell the office window to open the call panel for an agent (the answer to openCall) */
export function sendCallOpen(win: BrowserWindow | null, agentId: string): void {
  if (win && !win.isDestroyed()) win.webContents.send(IPC.callOpen, agentId);
}

export function broadcastGuardRules(rules: GuardRule[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.guardRulesChanged, rules);
  }
}

export function broadcastOffTrack(alerts: OffTrackAlert[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.offTrackChanged, alerts);
  }
}

export function broadcastReviews(reviews: ReviewItem[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.reviewsChanged, reviews);
  }
}

export function broadcastGithub(state: GithubState): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.githubChanged, state);
  }
}

export function broadcastTasks(tasks: Task[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.tasksChanged, tasks);
  }
}

export function broadcastRooms(rooms: Room[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.roomsChanged, rooms);
  }
}

/** Tell every window the user's agent templates changed */
export function broadcastAgentTemplates(templates: AgentTemplate[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.agentTemplatesChanged, templates);
  }
}

export function broadcastNotes(roomId: string, notes: PinnedNote[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.notesChanged, { roomId, notes });
  }
}

export function broadcastHome(view: HomeView): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.homeChanged, view);
  }
}

// Tell every window Beans moved (earnings drive the floating "+18" and the jar).
export function broadcastWallet(change: WalletChange): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.walletChanged, change);
  }
}

export function broadcastRank(info: RankInfo): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.rankChanged, info);
  }
}

export function broadcastLedger(entries: LedgerEntry[]): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.ledgerAppended, entries);
  }
}

export function broadcastScreenLock(locked: boolean): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.systemLockChanged, locked);
  }
}

export function sendOverlayCursor(win: BrowserWindow | null, cursor: OverlayCursor | null): void {
  if (win && !win.isDestroyed()) win.webContents.send(IPC.overlayCursor, cursor);
}

/** Send the foreground window's rectangle (in that overlay's coordinates) to the overlay page only */
export function sendOverlayForeground(win: BrowserWindow | null, rect: Rect | null): void {
  if (win && !win.isDestroyed()) win.webContents.send(IPC.overlayForeground, rect);
}

export function sendSelectAgent(win: BrowserWindow | null, agentId: string): void {
  if (win && !win.isDestroyed()) win.webContents.send(IPC.selectAgent, agentId);
}
