import type { HandoffResult } from './sessionHandoff';
import type { AppState, CliStatus } from './state';
import type { AttachmentRef } from './attachments';
import type {
  ContinueSessionResult,
  ContinueStatus,
  FolderSessions,
  FoundResult,
  SessionPreview,
  SessionRef,
} from './sessionCatalog';
import type { HotkeyId } from './hotkeys';
import type { HelperTranscript } from './helperAgents';
import type { CharacterSource } from './character';
import type {
  AdapterKind,
  AgentState,
  AgentStateLite,
  ChatMessage,
  EffortLevel,
  NewAgentInput,
  PermissionProfile,
} from './agent';
import type { AgentEvent, ApprovalDecision } from './events';
import type { Handoff, StartHandoffInput, StartHandoffResult } from './handoff';
import type {
  GateDecisionInput,
  SaveWorkflowInput,
  SaveWorkflowResult,
  StartWorkflowResult,
  Workflow,
  WorkflowRunView,
} from './workflow';
import type { ArmResult, ArmSheet, AutomationStatus } from './workflowArming';
import type { ReplayResult, RunHistoryFilter, RunSummary } from './workflowHistory';
import type { DryRunPreview } from './workflowPreview';
import type {
  ExternalDiscoverySummary,
  ExternalHooksPreview,
  ExternalHooksResult,
  ExternalHooksStatus,
} from './external';
import type { SetSettingResult, SettingKey, SettingsValues } from './settings';
import type { NarrationMessage } from './narration';
import type { OwnerActionListener } from './ownerAction';
import type { TranscribeResult, VoiceSetupStatus } from './voice';
import type { HideMode, OverlayCursor, Rect } from './overlay';
import type { AppInfo } from './appInfo';
import type { CleanupReport, StorageFolderKey, StorageUsage } from './storage';
import type {
  PreviewRewindResult,
  ProjectInfo,
  RemoveWorktreeRequest,
  RemoveWorktreeResult,
  RewindResult,
  SnapshotInfo,
  SnapshotsChanged,
  WorktreeInfo,
  WorktreesChanged,
} from './git';
import type { CallCategory } from './calls';
import type { CollisionState } from './collisions';
import type {
  CreatePrRequest,
  CreatePrResult,
  GithubResult,
  GithubState,
  PrPreviewResult,
} from './github';
import type { TimelineEntry } from './timeline';
import type { OffTrackAlert } from './offTrack';
import type { TurnSummary, RunTurn } from './runRecord';
import type { RunQuery } from './runSearch';
import type { GuardBlock, GuardRule, GuardRuleInput, SaveGuardRuleResult } from './guard';
import type {
  AcceptReviewRequest,
  MergeWorktreeResult,
  ReviewActionResult,
  ReviewDiffResult,
  ReviewItem,
} from './review';
import type { AssignTaskResult, CreateTaskInput, Task, TaskResult, UpdateTaskPatch } from './tasks';
import type { CreateProjectResult, NewProjectInput, ProjectPathInfo, Room } from './rooms';
import type { QuickStartApi } from './quickStart';
import type {
  BuyDecorInput,
  BuyLevelInput,
  MoveInput,
  OptionInput,
  PlaceInput,
  RemoveInput,
  RestoreInput,
  RoomStyleResult,
  RoomStyleView,
  TurnInput,
} from './roomStyle/ipc';
import type { WrappedApi } from './wrapped/ipc';
import type { ModulesApi } from './dashModules/ipc';
import type { QueueApi } from './queue/ipc';
import type { HistoryExportApi } from './historyExport/ipc';
import type { DeliverablesApi } from './deliverables/ipc';
import type { DeliverableRequestsApi } from './deliverableRequests/ipc';
import type { AgentTemplate, AgentTemplateInput, AgentTemplateResult } from './agentTemplates';
import type {
  ClaudeMdPreview,
  NoteInput,
  NoteResult,
  PinnedNote,
  WriteClaudeMdResult,
} from './claudeMd';

import type { LedgerEntry, Wallet } from './home/economy';
import type { AchievementView, BuyItemInput, BuyItemResult, PayFenceRepairInput, PayFenceRepairResult, HomeActionResult, HomeView, LedgerQuery, RankInfo, SaveLayoutInput, SaveLayoutResult, SnapshotExportInput, SnapshotExportResult, UpgradeResult, UpkeepView, WalletChange } from './home/ipc';
import type { TierId } from './home/blueprint';
import type { HousePrivacy, ViewMode } from './home/ipc';

export interface WorkflowNotice {
  runId: string;
  workflowName: string;
  stepName: string;
  channel: 'buddy' | 'call' | 'sound' | 'os';
  text: string;
}

export const IPC = {
  // renderer -> main (invoke): returns the current AppState.
  getState: 'state:get',
  stateChanged: 'state:changed',
  /** renderer -> main (invoke): flip desk mode on/off */
  toggleDeskMode: 'desk:toggle',
  /** overlay -> main (send): true = overlay captures the mouse, false = clicks pass through */
  setOverlayInteractive: 'overlay:set-interactive',
  focusOffice: 'office:focus',
  setOverlayFocus: 'overlay:focus',
  overlayCursor: 'overlay:cursor',
  overlayForeground: 'overlay:foreground',
  hideBuddies: 'overlay:hide',
  reloadWindow: 'window:reload',
  stripResize: 'strip:resize',
  setFocusMode: 'focus:set',
  rebindHotkey: 'hotkeys:rebind',
  retryHotkeys: 'hotkeys:retry',

  listAgents: 'agents:list',
  agentEvent: 'agents:event',
  /** renderer -> main (invoke): the user sent a chat message. Starts exactly one turn. */
  sendMessage: 'agents:send',
  stageAttachments: 'agents:stage-attachments',
  answerApproval: 'agents:approve',
  stopAgent: 'agents:stop',
  handoffTerminal: 'handoff:terminal',
  // renderer -> main (invoke): "Open in Claude app" (behind HANDOFF_DESKTOP_ENABLED).
  handoffClaudeApp: 'handoff:claude-app',
  handoffTakeBack: 'handoff:take-back',
  handoffMakeCopy: 'handoff:make-copy',

  getCliStatus: 'cli:status',
  recheckCli: 'cli:recheck',
  // renderer -> main (invoke): change an agent's engine / model / permissions / workspace.
  updateAgent: 'agents:update',
  moveAgentToRoom: 'agents:move-to-room',
  agentUpdated: 'agents:updated',
  pickWorkspaceFolder: 'workspace:pick',
  newSession: 'agents:new-session',

  /** renderer -> main (invoke): create an agent from the New agent form */
  createAgent: 'agents:create',
  removeAgent: 'agents:remove',
  toggleDoneWatch: 'donewatch:toggle',
  openAgentFolder: 'agent:open-folder',
  // main -> renderer (event): an agent was added or removed; carries the full list, in desk order.
  agentsChanged: 'agents:changed',
  getMessages: 'agents:messages',
  defaultWorkspace: 'agents:default-workspace',

  /** renderer -> main (invoke): the "always allow" keys stored for an agent's workspace */
  listAlwaysAllow: 'approvals:list-always',
  revokeAlwaysAllow: 'approvals:revoke-always',

  pickVrmFile: 'vrm:pick',
  // renderer -> main (invoke): bytes of the VRM the user previously accepted for an agent.
  getSavedVrm: 'vrm:get-saved',
  // renderer -> main (invoke): remember (or clear, with null) the accepted VRM for an agent.
  saveVrmChoice: 'vrm:save-choice',
  listUserCharacters: 'characters:list-user',
  setAgentCharacter: 'characters:set',
  pickCharacterFile: 'characters:pick-import',
  /** renderer -> main (invoke) */
  importCharacter: 'characters:import',
  updateCustomCharacter: 'characters:update-custom',
  replaceCharacterModel: 'characters:replace-model',
  /** renderer -> main (invoke) */
  removeCustomCharacter: 'characters:remove-custom',
  revealCharactersFolder: 'characters:reveal',
  // main -> renderers: a custom character was added, edited or removed (rescan the roster).
  charactersChanged: 'characters:changed',

  startHandoff: 'handoffs:start',
  cancelHandoff: 'handoffs:cancel',
  /** renderer -> main (invoke): the folder reached the receiver (animation finished). Mints nothing. */
  handoffArrived: 'handoffs:arrived',
  listHandoffs: 'handoffs:list',
  handoffsChanged: 'handoffs:changed',

  listWorkflows: 'workflows:list',
  // renderer -> main (invoke): create (no id) or update a workflow. Never starts anything.
  saveWorkflow: 'workflows:save',
  renameWorkflow: 'workflows:rename',
  duplicateWorkflow: 'workflows:duplicate',
  deleteWorkflow: 'workflows:delete',
  workflowsChanged: 'workflows:changed',
  listWorkflowRuns: 'workflow-runs:list',
  startWorkflow: 'workflow-runs:start',
  // renderer -> main (invoke): the current step finishes, the next waits for Resume. Mints nothing.
  pauseWorkflowRun: 'workflow-runs:pause',
  resumeWorkflowRun: 'workflow-runs:resume',
  stopWorkflowRun: 'workflow-runs:stop',
  /** renderer -> main (invoke): the user pressed Retry step */
  retryWorkflowStep: 'workflow-runs:retry',
  editRetryWorkflowStep: 'workflow-runs:edit-retry',
  skipWorkflowStep: 'workflow-runs:skip',
  decideWorkflowGate: 'workflow-runs:gate',
  // renderer -> main (invoke): continue an out-of-turns run with turns the user confirmed (mints
  // them)
  topUpWorkflowRun: 'workflow-runs:top-up',
  previewWorkflow: 'workflows:preview',
  /** renderer -> main (invoke): install a gallery template (disarmed) with roles mapped to agents */
  installWorkflowTemplate: 'workflows:install-template',
  listWorkflowHistory: 'workflow-history:list',
  getWorkflowReplay: 'workflow-history:replay',
  // renderer -> main (invoke): what the arming sheet shows.
  getArmSheet: 'arming:sheet',
  armWorkflow: 'arming:arm',
  disarmWorkflow: 'arming:disarm',
  pauseAllWorkflows: 'arming:pause-all',
  rearmAllWorkflows: 'arming:rearm-all',
  // renderer -> main (invoke): Stop all: stop runs, discard tickets, disarm everything.
  stopAllWorkflows: 'arming:stop-all',
  getAutomationStatus: 'arming:status',
  /** main -> renderer (event): the automation status changed (counter, grants, recent drops) */
  automationChanged: 'arming:changed',
  workflowNotice: 'workflow-runs:notice',
  // main -> renderer (event): the run list changed; carries every active and recent run.
  workflowRunsChanged: 'workflow-runs:changed',
  /** renderer -> main (invoke): every user setting, defaults filled in */
  getSettings: 'settings:get',
  /** renderer -> main (invoke): change one setting (validated in main) */
  setSetting: 'settings:set',
  settingsChanged: 'settings:changed',

  narration: 'narration:line',
  getVoiceStatus: 'voice:status',
  voiceStatusChanged: 'voice:status-changed',
  // renderer -> main (invoke): the user clicked Download. The only way anything is downloaded.
  downloadVoiceFiles: 'voice:download',
  // renderer -> main (invoke): the user cancelled a running download.
  cancelVoiceDownload: 'voice:cancel-download',
  /** renderer -> main (invoke): delete the downloaded voice files */
  removeVoiceFiles: 'voice:remove',
  transcribeVoice: 'voice:transcribe',
  broadcastMessage: 'agents:broadcast',
  // renderer -> main (invoke): is Crew's hook installed in Claude Code's settings.json?
  externalHooksStatus: 'external:hooks-status',
  /** renderer -> main (invoke): the diff an install would write (writes nothing) */
  externalHooksPreview: 'external:hooks-preview',
  externalHooksInstall: 'external:hooks-install',
  externalHooksUninstall: 'external:hooks-uninstall',
  externalDiscovery: 'external:discovery',
  externalRefresh: 'external:refresh',
  foundProjects: 'sessions:found',
  folderSessions: 'sessions:list',
  // renderer -> main (invoke): the end of one session's conversation, read-only.
  previewSession: 'sessions:preview',
  helperTranscript: 'helpers:transcript',
  continueSession: 'sessions:continue',
  /** renderer -> main (invoke): what Continue in Crew would do now (same conversation, or not yet) */
  continueStatus: 'sessions:continue-status',
  systemLockChanged: 'system:lock-changed',

  // renderer -> main (invoke): versions, folders and the Claude Code CLI status (no message
  // content)
  getAppInfo: 'app:info',
  openLogsFolder: 'app:open-logs-folder',
  lookForNewerVersion: 'app:look-for-newer-version',
  openDownloadPage: 'app:open-download-page',
  // renderer -> main (invoke): open Crew's data folder (settings, database, voice files) in the
  // file manager.
  openDataFolder: 'app:open-data-folder',
  getStorageUsage: 'storage:usage',
  cleanUpStorage: 'storage:clean-up',
  // renderer -> main (invoke): open one of Crew's own storage folders (a fixed list of three).
  openStorageFolder: 'storage:open-folder',

  inspectProject: 'git:inspect-project',
  // renderer -> main (invoke): every worktree of a repository.
  listWorktrees: 'worktrees:list',
  // renderer -> main (invoke): remove a Crew worktree.
  removeWorktree: 'worktrees:remove',
  worktreesChanged: 'worktrees:changed',
  /** renderer -> main (invoke): an agent's restore points in its current folder, newest first */
  listSnapshots: 'snapshots:list',
  snapshotsChanged: 'snapshots:changed',
  previewRewind: 'snapshots:preview-rewind',
  rewind: 'snapshots:rewind',
  listCollisions: 'collisions:list',
  collisionsChanged: 'collisions:changed',
  dismissCollision: 'collisions:dismiss',
  // renderer -> main (invoke): stop one of the two agents (the existing Stop). Starts no turn.
  pauseAgentForCollision: 'collisions:pause-agent',
  // renderer -> main (invoke): record that one agent owns the file. Starts no turn, tells nobody.
  handFileTo: 'collisions:hand-file',

  listGuardRules: 'guard:list',
  saveGuardRule: 'guard:save',
  /** renderer -> main (invoke): delete one of the user's own rules */
  deleteGuardRule: 'guard:delete',
  toggleGuardRule: 'guard:toggle',
  guardRulesChanged: 'guard:changed',
  // renderer -> main (invoke): the newest things the guard stopped, newest first.
  recentGuardBlocks: 'guard:recent-blocks',

  listReviews: 'reviews:list',
  // main -> renderer (event): the review items changed; carries every item. Goes to both windows.
  reviewsChanged: 'reviews:changed',
  /** renderer -> main (invoke): the unified diff of what a turn changed (read-only, size-capped) */
  getReviewDiff: 'reviews:diff',
  acceptReview: 'reviews:accept',
  mergeWorktree: 'reviews:merge',
  sendBackReview: 'reviews:send-back',
  discardReview: 'reviews:discard',

  listTimeline: 'timeline:list',

  listOffTrack: 'offtrack:list',
  offTrackChanged: 'offtrack:changed',
  // renderer -> main (invoke): the user dismissed one alert; it stays dismissed until its pattern
  // resets.
  dismissOffTrack: 'offtrack:dismiss',

  // renderer -> main (invoke): past and running turns matching a query (history list rows, newest
  // first)
  listRuns: 'runs:list',
  // renderer -> main (invoke): one turn's recorded steps (the live record while it runs). Read
  // only.
  getRun: 'runs:get',
  clearRunHistory: 'runs:clear',

  getGithub: 'github:get',
  githubChanged: 'github:changed',
  // renderer -> main (invoke): "Check again": gh --version, gh auth status, each project's origin.
  recheckGithub: 'github:recheck',
  setGithubIntake: 'github:set-intake',
  refreshGithubIssues: 'github:refresh',
  openGithubPage: 'github:open',
  previewPullRequest: 'github:pr-preview',
  // renderer -> main (invoke): push the branch and open the pull request. Only from the confirm
  // button.
  createPullRequest: 'github:pr-create',

  listTasks: 'tasks:list',
  // main -> renderer (event): the task cards changed; carries every card. Goes to both windows.
  tasksChanged: 'tasks:changed',
  createTask: 'tasks:create',
  updateTask: 'tasks:update',
  deleteTask: 'tasks:delete',
  assignTask: 'tasks:assign',

  listRooms: 'rooms:list',
  roomsChanged: 'rooms:changed',
  createProject: 'rooms:create-project',
  inspectProjectPath: 'rooms:inspect-path',
  // renderer -> main (invoke): a room for a folder the user picked ("Open existing folder").
  openFolderAsRoom: 'rooms:open-folder',
  renameRoom: 'rooms:rename',
  removeRoom: 'rooms:remove',
  // renderer -> main (invoke)
  pickFolder: 'folder:pick',
  listAgentTemplates: 'templates:list',
  agentTemplatesChanged: 'templates:changed',
  saveAgentTemplate: 'templates:save',
  deleteAgentTemplate: 'templates:delete',
  listNotes: 'notes:list',
  notesChanged: 'notes:changed',
  saveNote: 'notes:save',
  deleteNote: 'notes:delete',
  previewClaudeMd: 'claudemd:preview',
  writeClaudeMd: 'claudemd:write',
  // renderer -> main (invoke): show monitoring mode ('office') or Crew House ('house'). Starts no
  // turn.
  setViewMode: 'view:set',
  toggleViewMode: 'view:toggle',
  focusAgentInOffice: 'office:focus-agent',
  selectAgent: 'office:select-agent',

  // ---- Calls (an agent rings you
  answerCall: 'calls:answer',
  // renderer -> main (invoke): quiet for 15 minutes for this agent and category.
  snoozeCall: 'calls:snooze',
  dismissCall: 'calls:dismiss',
  /** renderer -> main (invoke) */
  openCall: 'calls:open',
  callOpen: 'calls:open-panel',
  devRingCall: 'dev:calls-ring',

  // ---- Crew Home and Beans (Home H1) ----
  // None of these mints a ticket or a confirm token: they never start a turn and never delete
  // anything the owner did not click. (Not "snapshots:*": that prefix is the undo snapshots.)
  getHome: 'home:get',
  /** main -> renderer (event): the home changed; carries the whole HomeView. Goes to both windows. */
  homeChanged: 'home:changed',
  saveHomeLayout: 'home:save-layout',
  buyHomeItem: 'home:buy',
  payFenceRepair: 'home:pay-fence-repair',
  upgradeHomeTier: 'home:upgrade-tier',
  buyHomeExpansion: 'home:buy-expansion',
  // pin an agent to a work-spot item (replaces home:assign-desk): the agent sits there when it
  // works.
  pinHomeSpot: 'home:pin-spot',
  getHomePrivacy: 'home:get-privacy',
  setHomePrivacy: 'home:set-privacy',
  setHomeAvatar: 'home:set-avatar',
  resetHomeRoom: 'home:reset-room',
  getWallet: 'home:get-wallet',
  getLedger: 'home:ledger',
  walletChanged: 'home:wallet',
  ledgerAppended: 'home:ledger-appended',
  listAchievements: 'home:achievements',
  getUpkeep: 'home:upkeep',
  getRank: 'home:rank',
  rankChanged: 'home:rank-changed',
  /** renderer -> main (invoke): the redacted snapshot, its presence frame and a preview */
  exportHomeSnapshot: 'home:snapshot-export',
} as const;

export type PickFolderPurpose = 'parent' | 'project';

// A room's notes after a change.
export interface NotesChange {
  roomId: string;
  notes: PinnedNote[];
}

export interface InspectProjectRequest {
  name: string;
  startFrom: 'new' | 'existing';
  parentFolder?: string;
  existingFolder?: string;
}

export type OpenFolderAsRoomResult =
  { ok: true; room: Room; existed: boolean } | { ok: false; error: string };

export interface AgentEventMessage {
  event: AgentEvent;
  agent: AgentStateLite;
  changed: ChatMessage[];
  /** How many messages the agent has after this event (lets a window detect a missed update) */
  messageCount: number;
}

export type SendMessageResult = { ok: true; turnId: string } | { ok: false; error: string };

export type StageAttachmentItem = { path: string } | { name: string; data: Uint8Array };
export type StageAttachmentsResult =
  { ok: true; refs: AttachmentRef[] } | { ok: false; error: string };

export type BroadcastResult =
  | {
      ok: true;
      started: { agentId: string; turnId: string }[];
      skippedBusy: string[];
      failed: { agentId: string; error: string }[];
    }
  | { ok: false; error: string };

export interface AgentSettingsPatch {
  name?: string;
  /** Role: 0..60 characters, no control characters. Allowed while the agent is busy. */
  role?: string;
  /** accent colour "#rrggbb". Allowed while the agent is busy. */
  color?: string;
  adapter?: AdapterKind;
  // null = the CLI's default model.
  model?: string | null;
  effort?: EffortLevel | null;
  permissionProfile?: PermissionProfile;
  workspacePath?: string;
  voice?: string | null;
  voiceMuted?: boolean;
}

export type UpdateAgentResult =
  { ok: true; agent: AgentState; warning?: string } | { ok: false; error: string };
export type CreateAgentResult =
  | {
      ok: true;
      agent: AgentState;
      // Something the user should know: isolation was skipped, or uncommitted work is not in the
      // copy.
      notice?: string;
    }
  | { ok: false; error: string };
export type SimpleResult = { ok: true } | { ok: false; error: string };

export interface DroppedFile {
  readonly name: string;
}

export interface VrmFile {
  path: string;
  name: string;
  data: Uint8Array;
}

export interface UserCharacterFile {
  id: string;
  def: unknown;
}

// What the preload script exposes to renderers as `window.crew`.
import type { CustomPatch } from './customCharacter/buildDef';
import type {
  CustomEditResult,
  ImportResult,
  PickedModelFile,
  RemoveCustomResult,
} from './customCharacter/types';
import type { FeedbackApi } from './feedback';
import type { MusicApi } from './music/types';

export interface RoomStyleApi {
  get(): Promise<RoomStyleView>;
  onChanged(listener: (view: RoomStyleView) => void): () => void;
  buyLevel(input: BuyLevelInput): Promise<RoomStyleResult>;
  buyDecor(input: BuyDecorInput): Promise<RoomStyleResult>;
  place(input: PlaceInput): Promise<RoomStyleResult>;
  remove(input: RemoveInput): Promise<RoomStyleResult>;
  move(input: MoveInput): Promise<RoomStyleResult>;
  /** Turn what stands in a slot a quarter turn at a time (free) */
  turn(input: TurnInput): Promise<RoomStyleResult>;
  /** Put the room back as it was (undo; free, and refused when the room changed in between) */
  restore(input: RestoreInput): Promise<RoomStyleResult>;
  // The window view or the lighting mood (free once the level opens it).
  setOption(input: OptionInput): Promise<RoomStyleResult>;
}

export interface CrewApi {
  getState(): Promise<AppState>;
  // Subscribe to state changes. Returns an unsubscribe function.
  onStateChanged(listener: (state: AppState) => void): () => void;
  toggleDeskMode(): Promise<void>;
  setOverlayInteractive(interactive: boolean): void;
  /** Move a global shortcut to another combination (null: the default) */
  rebindHotkey(
    id: HotkeyId,
    accelerator: string | null,
  ): Promise<{ ok: true } | { ok: false; error: string }>;
  // Try again the shortcuts another app was holding.
  retryHotkeys(): Promise<void>;
  focusOffice(): void;
  setOverlayFocus(open: boolean): Promise<void>;
  onOverlayCursor(listener: (cursor: OverlayCursor | null) => void): () => void;
  // Overlay only: the foreground window's rectangle relative to this overlay, or null.
  onOverlayForeground(listener: (rect: Rect | null) => void): () => void;
  hideBuddies(mode: HideMode): void;
  reloadWindow(): Promise<void>;
  stripResize(height: number): void;
  setFocusMode(on: boolean): Promise<void>;

  listAgents(): Promise<AgentState[]>;
  onAgentEvent(listener: (message: AgentEventMessage) => void): () => void;
  sendMessage(agentId: string, text: string): Promise<SendMessageResult>;
  stageAttachments(
    agentId: string,
    items: readonly StageAttachmentItem[],
  ): Promise<StageAttachmentsResult>;
  answerApproval(agentId: string, requestId: string, decision: ApprovalDecision): Promise<void>;
  stopAgent(agentId: string): Promise<void>;
  // Take this agent's session to a terminal: answers the command to copy; the agent is away until
  // "Take back"
  handoffTerminal(agentId: string): Promise<HandoffResult>;
  /** Open this agent's session in the Claude app (only offered when HANDOFF_DESKTOP_ENABLED) */
  handoffClaudeApp(agentId: string): Promise<HandoffResult>;
  handoffTakeBack(agentId: string): Promise<HandoffResult>;
  handoffMakeCopy(agentId: string): Promise<HandoffResult>;

  getCliStatus(): Promise<CliStatus | null>;
  recheckCli(): Promise<CliStatus>;
  updateAgent(agentId: string, patch: AgentSettingsPatch): Promise<UpdateAgentResult>;
  /** The agent leaves for another room. `useRoomFolder` also puts it to work in that room's folder. */
  moveAgentToRoom(
    agentId: string,
    roomId: string,
    options?: { useRoomFolder?: boolean },
  ): Promise<UpdateAgentResult>;
  onAgentUpdated(listener: (agent: AgentState) => void): () => void;
  pickWorkspaceFolder(): Promise<string | null>;
  newSession(agentId: string): Promise<SimpleResult>;

  createAgent(input: NewAgentInput): Promise<CreateAgentResult>;
  removeAgent(agentId: string): Promise<SimpleResult>;
  toggleDoneWatch(agentId: string): Promise<boolean>;
  openAgentFolder(agentId: string): Promise<SimpleResult>;
  /** Fires when an agent is added or removed, with the full list in desk order */
  onAgentsChanged(listener: (agents: AgentState[]) => void): () => void;
  getMessages(agentId: string): Promise<ChatMessage[]>;
  defaultWorkspace(adapter: AdapterKind, name: string): Promise<string>;

  listAlwaysAllow(agentId: string): Promise<string[]>;
  revokeAlwaysAllow(agentId: string, key: string): Promise<SimpleResult>;

  pickVrmFile(): Promise<VrmFile | null>;
  getSavedVrm(agentId: string): Promise<VrmFile | null>;
  saveVrmChoice(agentId: string, path: string | null): Promise<void>;
  listUserCharacters(): Promise<UserCharacterFile[]>;
  setAgentCharacter(
    agentId: string,
    characterId: string | null,
    source?: CharacterSource,
  ): Promise<SimpleResult>;
  // Custom characters (src/shared/customCharacter/)
  /** The open-file dialog for "Add character..." (null when cancelled) */
  pickCharacterFile(): Promise<PickedModelFile | null>;
  importCharacter(path: string): Promise<ImportResult>;
  updateCustomCharacter(id: string, patch: CustomPatch): Promise<CustomEditResult>;
  replaceCharacterModel(id: string, model: Uint8Array): Promise<CustomEditResult>;
  removeCustomCharacter(id: string): Promise<RemoveCustomResult>;
  revealCharactersFolder(): Promise<void>;
  // Fires when a custom character was added, edited or removed (in any window).
  onCharactersChanged(listener: () => void): () => void;

  startHandoff(input: StartHandoffInput): Promise<StartHandoffResult>;
  cancelHandoff(handoffId: string): Promise<SimpleResult>;
  handoffArrived(handoffId: string): Promise<SimpleResult>;
  listHandoffs(): Promise<Handoff[]>;
  onHandoffsChanged(listener: (handoffs: Handoff[]) => void): () => void;
  getPathForFile(file: DroppedFile): string;

  listWorkflows(): Promise<Workflow[]>;
  saveWorkflow(input: SaveWorkflowInput): Promise<SaveWorkflowResult>;
  renameWorkflow(workflowId: string, name: string): Promise<SimpleResult>;
  duplicateWorkflow(workflowId: string): Promise<SaveWorkflowResult>;
  deleteWorkflow(workflowId: string): Promise<SimpleResult>;
  onWorkflowsChanged(listener: (workflows: Workflow[]) => void): () => void;
  listWorkflowRuns(): Promise<WorkflowRunView[]>;
  startWorkflow(workflowId: string, input: string): Promise<StartWorkflowResult>;
  pauseWorkflowRun(runId: string): Promise<SimpleResult>;
  resumeWorkflowRun(runId: string): Promise<SimpleResult>;
  stopWorkflowRun(runId: string, stopCurrentTurn: boolean): Promise<SimpleResult>;
  retryWorkflowStep(runId: string): Promise<SimpleResult>;
  editRetryWorkflowStep(runId: string, instruction: string): Promise<SimpleResult>;
  skipWorkflowStep(runId: string): Promise<SimpleResult>;
  decideWorkflowGate(runId: string, decision: GateDecisionInput): Promise<SimpleResult>;
  topUpWorkflowRun(runId: string): Promise<SimpleResult>;
  onWorkflowRunsChanged(listener: (runs: WorkflowRunView[]) => void): () => void;
  previewWorkflow(
    workflowId: string,
    input: string,
  ): Promise<{ ok: true; preview: DryRunPreview } | { ok: false; error: string }>;
  installWorkflowTemplate(
    templateId: string,
    assignments: Record<string, string[]>,
    workspacePath: string,
  ): Promise<SaveWorkflowResult>;
  listWorkflowHistory(filter: RunHistoryFilter): Promise<RunSummary[]>;
  getWorkflowReplay(runId: string): Promise<ReplayResult>;
  getArmSheet(workflowId: string): Promise<ArmSheet | null>;
  armWorkflow(request: {
    workflowId: string;
    perRunBudget: number;
    perDayBudget: number;
    quiet: { start: number; end: number } | null;
  }): Promise<ArmResult>;
  disarmWorkflow(workflowId: string): Promise<SimpleResult>;
  pauseAllWorkflows(): Promise<{ ok: true; grants: number; runs: number }>;
  rearmAllWorkflows(): Promise<{ ok: true; grants: number; runs: number }>;
  stopAllWorkflows(): Promise<{ ok: true; grants: number; runs: number }>;
  getAutomationStatus(): Promise<AutomationStatus>;
  onAutomationChanged(listener: (status: AutomationStatus) => void): () => void;
  onWorkflowNotice(listener: (notice: WorkflowNotice) => void): () => void;
  getSettings(): Promise<SettingsValues>;
  setSetting<K extends SettingKey>(key: K, value: SettingsValues[K]): Promise<SetSettingResult>;
  onSettingsChanged(listener: (settings: SettingsValues) => void): () => void;

  onNarration(listener: (message: NarrationMessage) => void): () => void;
  onOwnerAction(listener: OwnerActionListener): () => void;
  getVoiceStatus(): Promise<VoiceSetupStatus>;
  onVoiceStatusChanged(listener: (status: VoiceSetupStatus) => void): () => void;
  /** Starts the download of the pinned whisper.cpp files. Only call this from the Download button. */
  downloadVoiceFiles(): Promise<SimpleResult>;
  cancelVoiceDownload(): Promise<SimpleResult>;
  removeVoiceFiles(): Promise<SimpleResult>;
  transcribeVoice(wav: Uint8Array): Promise<TranscribeResult>;
  /** Same message to several agents, one turn per idle agent (busy ones are skipped) */
  broadcastMessage(agentIds: string[], text: string): Promise<BroadcastResult>;
  // Fires when the OS screen is locked (true) or unlocked (false).
  onSystemLockChanged(listener: (locked: boolean) => void): () => void;

  inspectProject(path: string, agentName?: string): Promise<ProjectInfo>;
  listWorktrees(repoPath: string): Promise<WorktreeInfo[]>;
  removeWorktree(request: RemoveWorktreeRequest): Promise<RemoveWorktreeResult>;
  onWorktreesChanged(listener: (change: WorktreesChanged) => void): () => void;
  listSnapshots(agentId: string): Promise<SnapshotInfo[]>;
  onSnapshotsChanged(listener: (change: SnapshotsChanged) => void): () => void;
  previewRewind(agentId: string, turnId: string): Promise<PreviewRewindResult>;
  rewind(agentId: string, turnId: string): Promise<RewindResult>;
  listCollisions(): Promise<CollisionState>;
  onCollisionsChanged(listener: (state: CollisionState) => void): () => void;
  dismissCollision(collisionId: string): Promise<SimpleResult>;
  pauseAgentForCollision(collisionId: string, agentId: string): Promise<SimpleResult>;
  handFileTo(collisionId: string, agentId: string): Promise<SimpleResult>;

  listGuardRules(): Promise<GuardRule[]>;
  // A rule can only block an action or force an approval card. There is no "allow".
  saveGuardRule(input: GuardRuleInput): Promise<SaveGuardRuleResult>;
  deleteGuardRule(ruleId: string): Promise<SimpleResult>;
  toggleGuardRule(ruleId: string, enabled: boolean): Promise<SaveGuardRuleResult>;
  onGuardRulesChanged(listener: (rules: GuardRule[]) => void): () => void;
  recentGuardBlocks(limit?: number): Promise<GuardBlock[]>;

  listReviews(): Promise<ReviewItem[]>;
  onReviewsChanged(listener: (reviews: ReviewItem[]) => void): () => void;
  getReviewDiff(reviewId: string): Promise<ReviewDiffResult>;
  acceptReview(request: AcceptReviewRequest): Promise<ReviewActionResult>;
  // Call this ONLY from the confirm button of a dialog that names the branch and where it merges.
  mergeWorktree(reviewId: string, message?: string): Promise<MergeWorktreeResult>;
  sendBackReview(reviewId: string, note: string): Promise<ReviewActionResult>;
  // Call this ONLY from the confirm button of a dialog that listed what the rewind will change.
  discardReview(reviewId: string): Promise<ReviewActionResult>;

  // the timeline lines main kept (last 500 or 7 days), newest first: what a reloaded window shows
  // again.
  listTimeline(): Promise<TimelineEntry[]>;

  listOffTrack(): Promise<OffTrackAlert[]>;
  onOffTrackChanged(listener: (alerts: OffTrackAlert[]) => void): () => void;
  dismissOffTrack(alertId: string): Promise<boolean>;

  listRuns(query?: RunQuery): Promise<TurnSummary[]>;
  getRun(agentId: string, turnId: string): Promise<RunTurn | null>;
  /** Forget every recorded turn; returns how many. Only from a confirm button. */
  clearRunHistory(): Promise<number>;

  getGithub(): Promise<GithubState>;
  onGithubChanged(listener: (state: GithubState) => void): () => void;
  recheckGithub(): Promise<GithubState>;
  setGithubIntake(roomId: string, on: boolean): Promise<GithubResult>;
  refreshGithubIssues(): Promise<GithubResult>;
  openGithubPage(url: string): Promise<GithubResult>;
  previewPullRequest(reviewId: string): Promise<PrPreviewResult>;
  createPullRequest(request: CreatePrRequest): Promise<CreatePrResult>;

  listTasks(): Promise<Task[]>;
  onTasksChanged(listener: (tasks: Task[]) => void): () => void;
  createTask(input: CreateTaskInput): Promise<TaskResult>;
  updateTask(taskId: string, patch: UpdateTaskPatch): Promise<TaskResult>;
  deleteTask(taskId: string): Promise<SimpleResult>;
  assignTask(taskId: string, agentId: string): Promise<AssignTaskResult>;

  listRooms(): Promise<Room[]>;
  onRoomsChanged(listener: (rooms: Room[]) => void): () => void;
  createProject(input: NewProjectInput): Promise<CreateProjectResult>;
  inspectProjectPath(request: InspectProjectRequest): Promise<ProjectPathInfo>;
  openFolderAsRoom(folder: string): Promise<OpenFolderAsRoomResult>;
  renameRoom(roomId: string, name: string): Promise<SimpleResult>;
  removeRoom(roomId: string): Promise<SimpleResult>;
  pickFolder(purpose: PickFolderPurpose): Promise<string | null>;
  listAgentTemplates(): Promise<AgentTemplate[]>;
  onAgentTemplatesChanged(listener: (templates: AgentTemplate[]) => void): () => void;
  saveAgentTemplate(input: AgentTemplateInput, id?: string): Promise<AgentTemplateResult>;
  deleteAgentTemplate(id: string): Promise<SimpleResult>;
  listNotes(roomId: string): Promise<PinnedNote[]>;
  onNotesChanged(listener: (change: NotesChange) => void): () => void;
  saveNote(input: NoteInput): Promise<NoteResult>;
  deleteNote(roomId: string, noteId: string): Promise<SimpleResult>;
  previewClaudeMd(roomId: string): Promise<ClaudeMdPreview>;
  writeClaudeMd(roomId: string, fingerprint: string): Promise<WriteClaudeMdResult>;
  answerCall(callId: string): Promise<SimpleResult>;
  snoozeCall(callId: string): Promise<SimpleResult>;
  dismissCall(callId: string): Promise<SimpleResult>;
  openCall(agentId: string): Promise<void>;
  onCallOpen(listener: (agentId: string) => void): () => void;
  devRingCall(agentId: string, category: CallCategory): Promise<SimpleResult>;

  setViewMode(mode: ViewMode): Promise<void>;
  toggleViewMode(): Promise<void>;
  focusAgentInOffice(agentId: string): Promise<void>;
  // the office scene should select this agent (sent after focusAgentInOffice).
  onSelectAgent(listener: (agentId: string) => void): () => void;

  // ---- Crew Home and Beans (none of these starts a turn or needs a confirm token) ----
  getHome(): Promise<HomeView | null>;
  onHomeChanged(listener: (view: HomeView) => void): () => void;
  // Build mode "Done": validated and reachability-checked in main; refused with the reason and
  // blockers.
  saveLayout(input: SaveLayoutInput): Promise<SaveLayoutResult>;
  buyItem(input: BuyItemInput): Promise<BuyItemResult>;
  payFenceRepair(input: PayFenceRepairInput): Promise<PayFenceRepairResult>;
  /** Spends Beans on the NEXT tier. Call only after a confirm dialog that showed the price. */
  upgradeTier(tier: TierId): Promise<UpgradeResult>;
  buyExpansion(slotId: string): Promise<UpgradeResult>;
  pinWorkSpot(agentId: string, itemUid: string | null): Promise<HomeActionResult>;
  // the local privacy settings. Nothing is sent anywhere.
  getPrivacy(): Promise<HousePrivacy>;
  setPrivacy(
    privacy: HousePrivacy,
  ): Promise<{ ok: true; privacy: HousePrivacy } | { ok: false; error: string }>;
  setAvatar(characterId: string | null): Promise<HomeActionResult>;
  resetRoom(roomId: string): Promise<HomeActionResult>;
  getWallet(): Promise<Wallet>;
  getLedger(query?: LedgerQuery): Promise<LedgerEntry[]>;
  onWalletChanged(listener: (change: WalletChange) => void): () => void;
  onLedgerAppended(listener: (entries: LedgerEntry[]) => void): () => void;
  listAchievements(): Promise<AchievementView[]>;
  getUpkeep(): Promise<UpkeepView>;
  getRank(): Promise<RankInfo>;
  onRankChanged(listener: (info: RankInfo) => void): () => void;
  // The redacted snapshot and a preview of exactly what is in it. Writes nothing.
  exportHomeSnapshot(input: SnapshotExportInput): Promise<SnapshotExportResult>;
  externalHooksStatus(): Promise<ExternalHooksStatus>;
  externalHooksPreview(): Promise<ExternalHooksPreview | { error: string }>;
  /** `fingerprint` comes from the preview the user just confirmed. Backs the file up first. */
  externalHooksInstall(fingerprint: string): Promise<ExternalHooksResult>;
  externalHooksUninstall(): Promise<ExternalHooksResult>;
  externalDiscovery(): Promise<ExternalDiscoverySummary>;
  // look for new chats now (the Refresh button): one read-only scan of the transcript folders.
  externalRefresh(): Promise<void>;
  foundProjects(): Promise<FoundResult>;
  folderSessions(folder: string): Promise<FolderSessions>;
  // The end of one session's conversation (null when it is gone). Read-only.
  previewSession(ref: SessionRef): Promise<SessionPreview | null>;
  helperTranscript(agentId: string, helperId: string): Promise<HelperTranscript>;
  continueSession(input: { ref: SessionRef; fork?: boolean }): Promise<ContinueSessionResult>;
  continueStatus(ref: SessionRef): Promise<ContinueStatus>;

  getAppInfo(): Promise<AppInfo>;
  openLogsFolder(): Promise<SimpleResult>;
  // One request for the site's version file when the user clicks. Sends nothing about them.
  lookForNewerVersion(): Promise<{ latest: string; newer: boolean } | { error: string }>;
  // Opens the site's download page in the browser (a fixed address).
  openDownloadPage(): Promise<void>;
  openDataFolder(): Promise<SimpleResult>;

  getStorageUsage(): Promise<StorageUsage>;
  cleanUpStorage(): Promise<CleanupReport>;
  /** Opens the app data folder, its snapshots folder or its workspaces folder in the file manager */
  openStorageFolder(which: StorageFolderKey): Promise<SimpleResult>;

  quickStart: QuickStartApi;
  // ---- Room panel: levels, decor and the office shop
  roomStyle: RoomStyleApi;
  // ---- Crew Wrapped (shareable stat card)
  wrapped: WrappedApi;
  modules: ModulesApi;

  queue: QueueApi;
  // ---- History export (flowchart, report, PNG)
  historyExport: HistoryExportApi;
  // ---- Send feedback (beta)
  feedback: FeedbackApi;
  music: MusicApi;
  deliverables: DeliverablesApi;
  // ---- Deliverable requests
  deliverableRequests: DeliverableRequestsApi;
}
