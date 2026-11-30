import type { HandoffResult } from './sessionHandoff';
import type { RoomGoal } from './roomGoal';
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
import type { AchievementView, BuyItemInput, BuyItemResult, PayFenceRepairInput, PayFenceRepairResult, HomeActionResult, HomeView, LedgerQuery, RankInfo, SaveLayoutInput, SaveLayoutResult, SnapshotExportInput, SnapshotExportResult, UpgradeResult, MoveHouseResult, UpkeepView, WalletChange } from './home/ipc';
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
  getState: 'state:get',
  stateChanged: 'state:changed',
  toggleDeskMode: 'desk:toggle',
  // overlay -> main (send): true = overlay captures the mouse, false = clicks pass through.
  setOverlayInteractive: 'overlay:set-interactive',
  // overlay -> main (send): bring the office window to the front.
  focusOffice: 'office:focus',
  setOverlayFocus: 'overlay:focus',
  overlayCursor: 'overlay:cursor',
  overlayForeground: 'overlay:foreground',
  // overlay -> main (send): "Hide buddies for 1 hour / until tomorrow" from a mini's right-click
  // menu
  hideBuddies: 'overlay:hide',
  reloadWindow: 'window:reload',
  stripResize: 'strip:resize',
  setFocusMode: 'focus:set',
  rebindHotkey: 'hotkeys:rebind',
  /** renderer -> main (invoke): try again the global shortcuts another app was holding */
  retryHotkeys: 'hotkeys:retry',

  listAgents: 'agents:list',
  /** main -> renderer (event): one agent event plus that agent's state after reducing it */
  agentEvent: 'agents:event',
  sendMessage: 'agents:send',
  stageAttachments: 'agents:stage-attachments',
  answerApproval: 'agents:approve',
  /** renderer -> main (invoke): the user pressed Stop */
  stopAgent: 'agents:stop',
  handoffTerminal: 'handoff:terminal',
  handoffClaudeApp: 'handoff:claude-app',
  // renderer -> main (invoke): "Take back": end the away state, only when Claude no longer holds
  // the session
  handoffTakeBack: 'handoff:take-back',
  handoffMakeCopy: 'handoff:make-copy',

  /** renderer -> main (invoke): the last Claude Code setup check (null until the first finishes) */
  getCliStatus: 'cli:status',
  recheckCli: 'cli:recheck',
  updateAgent: 'agents:update',
  // renderer -> main (invoke): "Move to room…": the agent joins another room (never starts
  // anything)
  moveAgentToRoom: 'agents:move-to-room',
  // main -> renderer (event): an agent's settings changed; carries its new AgentState.
  agentUpdated: 'agents:updated',
  pickWorkspaceFolder: 'workspace:pick',
  newSession: 'agents:new-session',

  createAgent: 'agents:create',
  removeAgent: 'agents:remove',
  // renderer -> main (invoke): switch "tell me when it's done" on or off for an agent; resolves to
  // the new state
  toggleDoneWatch: 'donewatch:toggle',
  // renderer -> main (invoke): open an agent's own folder in the file manager (main resolves the
  // path)
  openAgentFolder: 'agent:open-folder',
  agentsChanged: 'agents:changed',
  /** renderer -> main (invoke): one agent's full chat history (used to resync after a missed event) */
  getMessages: 'agents:messages',
  // renderer -> main (invoke): the folder a new agent would get by default, for the New agent form.
  defaultWorkspace: 'agents:default-workspace',

  listAlwaysAllow: 'approvals:list-always',
  revokeAlwaysAllow: 'approvals:revoke-always',

  pickVrmFile: 'vrm:pick',
  getSavedVrm: 'vrm:get-saved',
  saveVrmChoice: 'vrm:save-choice',
  // renderer -> main (invoke): the user's own character files (definition + model) in
  // userData/characters
  listUserCharacters: 'characters:list-user',
  /** renderer -> main (invoke): remember which roster character an agent is (null = unassigned) */
  setAgentCharacter: 'characters:set',
  pickCharacterFile: 'characters:pick-import',
  importCharacter: 'characters:import',
  // renderer -> main (invoke): edit a custom character (name, height, facing, swap, credit).
  updateCustomCharacter: 'characters:update-custom',
  replaceCharacterModel: 'characters:replace-model',
  removeCustomCharacter: 'characters:remove-custom',
  /** renderer -> main (invoke): show the user's characters folder in the file manager */
  revealCharactersFolder: 'characters:reveal',
  charactersChanged: 'characters:changed',

  /** renderer -> main (invoke): the user confirmed a handoff */
  startHandoff: 'handoffs:start',
  cancelHandoff: 'handoffs:cancel',
  handoffArrived: 'handoffs:arrived',
  listHandoffs: 'handoffs:list',
  // main -> renderer (event): the handoff list changed; carries every active and recent handoff.
  handoffsChanged: 'handoffs:changed',

  // renderer -> main (invoke): every saved workflow.
  listWorkflows: 'workflows:list',
  saveWorkflow: 'workflows:save',
  renameWorkflow: 'workflows:rename',
  duplicateWorkflow: 'workflows:duplicate',
  deleteWorkflow: 'workflows:delete',
  // main -> renderer (event): the workflow list changed; carries every workflow.
  workflowsChanged: 'workflows:changed',
  listWorkflowRuns: 'workflow-runs:list',
  startWorkflow: 'workflow-runs:start',
  pauseWorkflowRun: 'workflow-runs:pause',
  resumeWorkflowRun: 'workflow-runs:resume',
  stopWorkflowRun: 'workflow-runs:stop',
  retryWorkflowStep: 'workflow-runs:retry',
  editRetryWorkflowStep: 'workflow-runs:edit-retry',
  skipWorkflowStep: 'workflow-runs:skip',
  // renderer -> main (invoke): the user's decision at an open gate. Mints nothing.
  decideWorkflowGate: 'workflow-runs:gate',
  topUpWorkflowRun: 'workflow-runs:top-up',
  previewWorkflow: 'workflows:preview',
  installWorkflowTemplate: 'workflows:install-template',
  listWorkflowHistory: 'workflow-history:list',
  /** renderer -> main (invoke): the recorded events of a run (replay; zero turns) */
  getWorkflowReplay: 'workflow-history:replay',
  getArmSheet: 'arming:sheet',
  armWorkflow: 'arming:arm',
  disarmWorkflow: 'arming:disarm',
  /** renderer -> main (invoke): Pause all: snooze every grant, pause every run after its step */
  pauseAllWorkflows: 'arming:pause-all',
  rearmAllWorkflows: 'arming:rearm-all',
  stopAllWorkflows: 'arming:stop-all',
  getAutomationStatus: 'arming:status',
  automationChanged: 'arming:changed',
  // main -> renderer (event): a workflow Notify step fired (buddy flag, call, sound or OS).
  workflowNotice: 'workflow-runs:notice',
  workflowRunsChanged: 'workflow-runs:changed',
  getSettings: 'settings:get',
  setSetting: 'settings:set',
  settingsChanged: 'settings:changed',

  narration: 'narration:line',
  getVoiceStatus: 'voice:status',
  voiceStatusChanged: 'voice:status-changed',
  downloadVoiceFiles: 'voice:download',
  cancelVoiceDownload: 'voice:cancel-download',
  // renderer -> main (invoke): delete the downloaded voice files.
  removeVoiceFiles: 'voice:remove',
  // renderer -> main (invoke): a recorded 16 kHz WAV in, local whisper.cpp transcript out.
  transcribeVoice: 'voice:transcribe',
  broadcastMessage: 'agents:broadcast',
  externalHooksStatus: 'external:hooks-status',
  externalHooksPreview: 'external:hooks-preview',
  // renderer -> main (invoke): the user confirmed the preview; back up, then merge.
  externalHooksInstall: 'external:hooks-install',
  // renderer -> main (invoke): remove Crew's entries (and nothing else).
  externalHooksUninstall: 'external:hooks-uninstall',
  externalDiscovery: 'external:discovery',
  externalRefresh: 'external:refresh',
  /** renderer -> main (invoke) */
  foundProjects: 'sessions:found',
  folderSessions: 'sessions:list',
  previewSession: 'sessions:preview',
  // renderer -> main (invoke): one helper's (subagent's) own transcript, read-only, for its panel
  // and tile
  helperTranscript: 'helpers:transcript',
  continueSession: 'sessions:continue',
  continueStatus: 'sessions:continue-status',
  systemLockChanged: 'system:lock-changed',

  getAppInfo: 'app:info',
  openLogsFolder: 'app:open-logs-folder',
  lookForNewerVersion: 'app:look-for-newer-version',
  /** renderer -> main (invoke): open the download page of the site in the browser (a fixed address) */
  openDownloadPage: 'app:open-download-page',
  openDataFolder: 'app:open-data-folder',
  getStorageUsage: 'storage:usage',
  // renderer -> main (invoke): the safe cleanups (compact undo snapshots, remove leftovers in
  // Crew's own folders)
  cleanUpStorage: 'storage:clean-up',
  openStorageFolder: 'storage:open-folder',

  // renderer -> main (invoke): what the New agent form should know about a picked folder
  // (read-only)
  inspectProject: 'git:inspect-project',
  listWorktrees: 'worktrees:list',
  removeWorktree: 'worktrees:remove',
  // main -> renderer (event): a repository's worktrees changed. Goes to both windows.
  worktreesChanged: 'worktrees:changed',
  listSnapshots: 'snapshots:list',
  snapshotsChanged: 'snapshots:changed',
  // renderer -> main (invoke): which files a rewind would change, delete and restore. Read-only.
  previewRewind: 'snapshots:preview-rewind',
  rewind: 'snapshots:rewind',
  // renderer -> main (invoke): collisions waiting for the user, plus the "hand this file to"
  // choices
  listCollisions: 'collisions:list',
  collisionsChanged: 'collisions:changed',
  dismissCollision: 'collisions:dismiss',
  pauseAgentForCollision: 'collisions:pause-agent',
  handFileTo: 'collisions:hand-file',

  // renderer -> main (invoke): every guard rule (built-ins first).
  listGuardRules: 'guard:list',
  saveGuardRule: 'guard:save',
  deleteGuardRule: 'guard:delete',
  // renderer -> main (invoke): switch a rule on or off.
  toggleGuardRule: 'guard:toggle',
  /** main -> renderer (event): the rules changed; carries every rule. Goes to both windows. */
  guardRulesChanged: 'guard:changed',
  recentGuardBlocks: 'guard:recent-blocks',

  listReviews: 'reviews:list',
  reviewsChanged: 'reviews:changed',
  getReviewDiff: 'reviews:diff',
  acceptReview: 'reviews:accept',
  mergeWorktree: 'reviews:merge',
  // renderer -> main (invoke): "changes requested", exactly ONE new turn (the click mints one
  // ticket).
  sendBackReview: 'reviews:send-back',
  // renderer -> main (invoke): throw the turn's changes away = confirmed rewind.
  discardReview: 'reviews:discard',

  // renderer -> main (invoke): the monitor timeline main remembered (newest first). Read only.
  listTimeline: 'timeline:list',

  // renderer -> main (invoke): the agents that look off track right now (read only; plain rules, no
  // model)
  listOffTrack: 'offtrack:list',
  offTrackChanged: 'offtrack:changed',
  dismissOffTrack: 'offtrack:dismiss',

  listRuns: 'runs:list',
  getRun: 'runs:get',
  // renderer -> main (invoke): the user cleared the run history. Turns being recorded keep going.
  clearRunHistory: 'runs:clear',

  getGithub: 'github:get',
  /** main -> renderer (event): that state changed. Goes to both windows. */
  githubChanged: 'github:changed',
  recheckGithub: 'github:recheck',
  setGithubIntake: 'github:set-intake',
  /** renderer -> main (invoke): the user pressed Refresh: ask GitHub for the open issues now */
  refreshGithubIssues: 'github:refresh',
  openGithubPage: 'github:open',
  // renderer -> main (invoke): what "Create pull request" would do for an accepted review. Read
  // only.
  previewPullRequest: 'github:pr-preview',
  createPullRequest: 'github:pr-create',

  listTasks: 'tasks:list',
  /** main -> renderer (event): the task cards changed; carries every card. Goes to both windows. */
  tasksChanged: 'tasks:changed',
  createTask: 'tasks:create',
  updateTask: 'tasks:update',
  deleteTask: 'tasks:delete',
  assignTask: 'tasks:assign',

  // renderer -> main (invoke): every room, in the lobby's order.
  listRooms: 'rooms:list',
  /** main -> renderer (event): the rooms changed; carries the whole list */
  roomsChanged: 'rooms:changed',
  createProject: 'rooms:create-project',
  inspectProjectPath: 'rooms:inspect-path',
  openFolderAsRoom: 'rooms:open-folder',
  renameRoom: 'rooms:rename',
  removeRoom: 'rooms:remove',
  /** renderer -> main (invoke): a room's goal line and soft daily token figure */
  getRoomGoal: 'rooms:get-goal',
  setRoomGoal: 'rooms:set-goal',
  pickFolder: 'folder:pick',
  listAgentTemplates: 'templates:list',
  agentTemplatesChanged: 'templates:changed',
  saveAgentTemplate: 'templates:save',
  deleteAgentTemplate: 'templates:delete',
  listNotes: 'notes:list',
  notesChanged: 'notes:changed',
  saveNote: 'notes:save',
  deleteNote: 'notes:delete',
  /** What writing a room's pinned notes to CLAUDE.md would change (reads the file, writes nothing) */
  previewClaudeMd: 'claudemd:preview',
  writeClaudeMd: 'claudemd:write',
  setViewMode: 'view:set',
  /** renderer -> main (invoke): flip between the two. Same as the Ctrl+Alt+H hotkey. */
  toggleViewMode: 'view:toggle',
  focusAgentInOffice: 'office:focus-agent',
  // main -> renderer (event, office scene only): select this agent (the answer to
  // office:focus-agent).
  selectAgent: 'office:select-agent',

  answerCall: 'calls:answer',
  snoozeCall: 'calls:snooze',
  dismissCall: 'calls:dismiss',
  openCall: 'calls:open',
  callOpen: 'calls:open-panel',
  // DEV ONLY (registered only in an unpackaged run with CREW_CALLS_DEV=1): make an agent ring.
  devRingCall: 'dev:calls-ring',

  // ---- Crew Home and Beans (Home H1) ----
  // None of these mints a ticket or a confirm token: they never start a turn and never delete
  // anything the owner did not click. (Not "snapshots:*": that prefix is the undo snapshots.)
  getHome: 'home:get',
  homeChanged: 'home:changed',
  saveHomeLayout: 'home:save-layout',
  buyHomeItem: 'home:buy',
  // bot street: the real 20 Beans for repairing a prank on the user's fence (a confirm comes
  // first).
  payFenceRepair: 'home:pay-fence-repair',
  upgradeHomeTier: 'home:upgrade-tier',
  moveHomeHouse: 'home:move-house',
  buyHomeExpansion: 'home:buy-expansion',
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
  /** renderer -> main (invoke) */
  getRank: 'home:rank',
  rankChanged: 'home:rank-changed',
  /** renderer -> main (invoke): the redacted snapshot, its presence frame and a preview */
  exportHomeSnapshot: 'home:snapshot-export',
} as const;

/** What the folder dialog is for (only its title differs) */
export type PickFolderPurpose = 'parent' | 'project';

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
  messageCount: number;
}

export type SendMessageResult = { ok: true; turnId: string } | { ok: false; error: string };

export type StageAttachmentItem = { path: string } | { name: string; data: Uint8Array };
export type StageAttachmentsResult =
  { ok: true; refs: AttachmentRef[] } | { ok: false; error: string };

// What a confirmed broadcast did: one started turn per idle agent, busy agents left out.
export type BroadcastResult =
  | {
      ok: true;
      started: { agentId: string; turnId: string }[];
      skippedBusy: string[];
      /** Agents whose turn could not start (the rest still ran) */
      failed: { agentId: string; error: string }[];
    }
  | { ok: false; error: string };

/** the settings the user can change. Every field is optional; only the given ones change. */
export interface AgentSettingsPatch {
  name?: string;
  /** Role: 0..60 characters, no control characters. Allowed while the agent is busy. */
  role?: string;
  // Accent colour "#rrggbb". Allowed while the agent is busy.
  color?: string;
  adapter?: AdapterKind;
  model?: string | null;
  effort?: EffortLevel | null;
  /** Only a profile this agent's engine offers (shared/engines.ts `profilesFor`) */
  permissionProfile?: PermissionProfile;
  workspacePath?: string;
  /** Local voice name for narration; null = the first local voice. Allowed while the agent is busy. */
  voice?: string | null;
  voiceMuted?: boolean;
}

export type UpdateAgentResult =
  // `warning` is a soft heads-up for the UI ("Another agent is already called Scout."); the change
  // was made.
  { ok: true; agent: AgentState; warning?: string } | { ok: false; error: string };
export type CreateAgentResult =
  | {
      ok: true;
      agent: AgentState;
      notice?: string;
    }
  | { ok: false; error: string };
export type SimpleResult = { ok: true } | { ok: false; error: string };

export type RoomGoalResult = { ok: true; goal: RoomGoal } | { ok: false; error: string };

export interface DroppedFile {
  readonly name: string;
}

export interface VrmFile {
  path: string;
  name: string;
  data: Uint8Array;
}

// A character the user dropped into userData/characters: its folder name and the raw definition
// JSON
export interface UserCharacterFile {
  id: string;
  def: unknown;
}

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
  // Spend Beans on an item and put it in a slot of this room; it is then owned and may stand in
  // every room
  buyDecor(input: BuyDecorInput): Promise<RoomStyleResult>;
  /** Put something the room owns in a slot (free) */
  place(input: PlaceInput): Promise<RoomStyleResult>;
  // Take what stands in a slot out (free; it goes back to storage).
  remove(input: RemoveInput): Promise<RoomStyleResult>;
  move(input: MoveInput): Promise<RoomStyleResult>;
  turn(input: TurnInput): Promise<RoomStyleResult>;
  // Put the room back as it was (undo; free, and refused when the room changed in between).
  restore(input: RestoreInput): Promise<RoomStyleResult>;
  setOption(input: OptionInput): Promise<RoomStyleResult>;
}

export interface CrewApi {
  getState(): Promise<AppState>;
  onStateChanged(listener: (state: AppState) => void): () => void;
  toggleDeskMode(): Promise<void>;
  setOverlayInteractive(interactive: boolean): void;
  rebindHotkey(
    id: HotkeyId,
    accelerator: string | null,
  ): Promise<{ ok: true } | { ok: false; error: string }>;
  retryHotkeys(): Promise<void>;
  focusOffice(): void;
  setOverlayFocus(open: boolean): Promise<void>;
  onOverlayCursor(listener: (cursor: OverlayCursor | null) => void): () => void;
  onOverlayForeground(listener: (rect: Rect | null) => void): () => void;
  hideBuddies(mode: HideMode): void;
  /** office window only: reload the page (a switch between the Crew and Professional interfaces) */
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
  handoffTerminal(agentId: string): Promise<HandoffResult>;
  // Open this agent's session in the Claude app (only offered when HANDOFF_DESKTOP_ENABLED).
  handoffClaudeApp(agentId: string): Promise<HandoffResult>;
  // End the away state (needs Claude not to hold the session; otherwise a copy is offered).
  handoffTakeBack(agentId: string): Promise<HandoffResult>;
  handoffMakeCopy(agentId: string): Promise<HandoffResult>;

  getCliStatus(): Promise<CliStatus | null>;
  recheckCli(): Promise<CliStatus>;
  updateAgent(agentId: string, patch: AgentSettingsPatch): Promise<UpdateAgentResult>;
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
  /** Opens this agent's own folder in the file manager. Main finds the folder; no path is sent. */
  openAgentFolder(agentId: string): Promise<SimpleResult>;
  onAgentsChanged(listener: (agents: AgentState[]) => void): () => void;
  getMessages(agentId: string): Promise<ChatMessage[]>;
  defaultWorkspace(adapter: AdapterKind, name: string): Promise<string>;

  listAlwaysAllow(agentId: string): Promise<string[]>;
  revokeAlwaysAllow(agentId: string, key: string): Promise<SimpleResult>;

  pickVrmFile(): Promise<VrmFile | null>;
  getSavedVrm(agentId: string): Promise<VrmFile | null>;
  saveVrmChoice(agentId: string, path: string | null): Promise<void>;
  listUserCharacters(): Promise<UserCharacterFile[]>;
  /** Persist an agent's roster character (cosmetic: allowed while the agent is busy) */
  setAgentCharacter(
    agentId: string,
    characterId: string | null,
    source?: CharacterSource,
  ): Promise<SimpleResult>;
  // Custom characters (src/shared/customCharacter/)
  pickCharacterFile(): Promise<PickedModelFile | null>;
  importCharacter(path: string): Promise<ImportResult>;
  // Edit a custom character: name, height (`scale`), facing (`turn`), swapSides, credit.
  updateCustomCharacter(id: string, patch: CustomPatch): Promise<CustomEditResult>;
  // replace a custom character's model with the same one with smaller textures.
  replaceCharacterModel(id: string, model: Uint8Array): Promise<CustomEditResult>;
  removeCustomCharacter(id: string): Promise<RemoveCustomResult>;
  revealCharactersFolder(): Promise<void>;
  /** Fires when a custom character was added, edited or removed (in any window) */
  onCharactersChanged(listener: () => void): () => void;

  // The user confirmed in the modal. Resolves once the handoff is created (the turn starts on
  // arrival).
  startHandoff(input: StartHandoffInput): Promise<StartHandoffResult>;
  cancelHandoff(handoffId: string): Promise<SimpleResult>;
  /** The office finished the run animation for this handoff */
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
  /** The dry run: path, worst-case turns, rendered instructions, Check commands and gates */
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
  // Starts the download of the pinned whisper.cpp files. Only call this from the Download button.
  downloadVoiceFiles(): Promise<SimpleResult>;
  cancelVoiceDownload(): Promise<SimpleResult>;
  removeVoiceFiles(): Promise<SimpleResult>;
  transcribeVoice(wav: Uint8Array): Promise<TranscribeResult>;
  broadcastMessage(agentIds: string[], text: string): Promise<BroadcastResult>;
  onSystemLockChanged(listener: (locked: boolean) => void): () => void;

  inspectProject(path: string, agentName?: string): Promise<ProjectInfo>;
  listWorktrees(repoPath: string): Promise<WorktreeInfo[]>;
  removeWorktree(request: RemoveWorktreeRequest): Promise<RemoveWorktreeResult>;
  onWorktreesChanged(listener: (change: WorktreesChanged) => void): () => void;
  listSnapshots(agentId: string): Promise<SnapshotInfo[]>;
  onSnapshotsChanged(listener: (change: SnapshotsChanged) => void): () => void;
  /** The exact files a rewind to `turnId` would change, delete (created since) and restore */
  previewRewind(agentId: string, turnId: string): Promise<PreviewRewindResult>;
  rewind(agentId: string, turnId: string): Promise<RewindResult>;
  listCollisions(): Promise<CollisionState>;
  onCollisionsChanged(listener: (state: CollisionState) => void): () => void;
  dismissCollision(collisionId: string): Promise<SimpleResult>;
  pauseAgentForCollision(collisionId: string, agentId: string): Promise<SimpleResult>;
  /** Records "this agent owns this file". Starts no turn. */
  handFileTo(collisionId: string, agentId: string): Promise<SimpleResult>;

  listGuardRules(): Promise<GuardRule[]>;
  saveGuardRule(input: GuardRuleInput): Promise<SaveGuardRuleResult>;
  /** Built-in rules cannot be deleted (the result says so); switch them off instead */
  deleteGuardRule(ruleId: string): Promise<SimpleResult>;
  toggleGuardRule(ruleId: string, enabled: boolean): Promise<SaveGuardRuleResult>;
  onGuardRulesChanged(listener: (rules: GuardRule[]) => void): () => void;
  recentGuardBlocks(limit?: number): Promise<GuardBlock[]>;

  listReviews(): Promise<ReviewItem[]>;
  onReviewsChanged(listener: (reviews: ReviewItem[]) => void): () => void;
  getReviewDiff(reviewId: string): Promise<ReviewDiffResult>;
  // With `commit`, call this ONLY from the confirm button of a dialog showing the message and the
  // files
  acceptReview(request: AcceptReviewRequest): Promise<ReviewActionResult>;
  mergeWorktree(reviewId: string, message?: string): Promise<MergeWorktreeResult>;
  sendBackReview(reviewId: string, note: string): Promise<ReviewActionResult>;
  /** Call this ONLY from the confirm button of a dialog that listed what the rewind will change */
  discardReview(reviewId: string): Promise<ReviewActionResult>;

  listTimeline(): Promise<TimelineEntry[]>;

  listOffTrack(): Promise<OffTrackAlert[]>;
  onOffTrackChanged(listener: (alerts: OffTrackAlert[]) => void): () => void;
  /** The user's Dismiss. Resolves true when there was such an alert. */
  dismissOffTrack(alertId: string): Promise<boolean>;

  // Recorded turns that match the query, newest first, without their steps (at most 400).
  listRuns(query?: RunQuery): Promise<TurnSummary[]>;
  getRun(agentId: string, turnId: string): Promise<RunTurn | null>;
  clearRunHistory(): Promise<number>;

  getGithub(): Promise<GithubState>;
  onGithubChanged(listener: (state: GithubState) => void): () => void;
  recheckGithub(): Promise<GithubState>;
  setGithubIntake(roomId: string, on: boolean): Promise<GithubResult>;
  refreshGithubIssues(): Promise<GithubResult>;
  openGithubPage(url: string): Promise<GithubResult>;
  previewPullRequest(reviewId: string): Promise<PrPreviewResult>;
  // Call this ONLY from the confirm button of a dialog that shows the exact git and gh commands.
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
  getRoomGoal(roomId: string): Promise<RoomGoal>;
  setRoomGoal(roomId: string, input: RoomGoal): Promise<RoomGoalResult>;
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
  // the office should open the call panel for this agent (sent after openCall).
  onCallOpen(listener: (agentId: string) => void): () => void;
  devRingCall(agentId: string, category: CallCategory): Promise<SimpleResult>;

  setViewMode(mode: ViewMode): Promise<void>;
  toggleViewMode(): Promise<void>;
  focusAgentInOffice(agentId: string): Promise<void>;
  onSelectAgent(listener: (agentId: string) => void): () => void;

  // ---- Crew Home and Beans (none of these starts a turn or needs a confirm token) ----
  getHome(): Promise<HomeView | null>;
  onHomeChanged(listener: (view: HomeView) => void): () => void;
  // build mode "Done": validated and reachability-checked in main; refused with the reason and
  // blockers.
  saveLayout(input: SaveLayoutInput): Promise<SaveLayoutResult>;
  buyItem(input: BuyItemInput): Promise<BuyItemResult>;
  payFenceRepair(input: PayFenceRepairInput): Promise<PayFenceRepairResult>;
  upgradeTier(tier: TierId): Promise<UpgradeResult>;
  /** Live in another house the user owns (the starter, any tier bought) */
  moveHouse(tier: TierId): Promise<MoveHouseResult>;
  buyExpansion(slotId: string): Promise<UpgradeResult>;
  pinWorkSpot(agentId: string, itemUid: string | null): Promise<HomeActionResult>;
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
  exportHomeSnapshot(input: SnapshotExportInput): Promise<SnapshotExportResult>;
  externalHooksStatus(): Promise<ExternalHooksStatus>;
  externalHooksPreview(): Promise<ExternalHooksPreview | { error: string }>;
  externalHooksInstall(fingerprint: string): Promise<ExternalHooksResult>;
  externalHooksUninstall(): Promise<ExternalHooksResult>;
  externalDiscovery(): Promise<ExternalDiscoverySummary>;
  externalRefresh(): Promise<void>;
  foundProjects(): Promise<FoundResult>;
  folderSessions(folder: string): Promise<FolderSessions>;
  previewSession(ref: SessionRef): Promise<SessionPreview | null>;
  helperTranscript(agentId: string, helperId: string): Promise<HelperTranscript>;
  /** Make (or find) an agent bound to a past session */
  continueSession(input: { ref: SessionRef; fork?: boolean }): Promise<ContinueSessionResult>;
  /** What continueSession would do right now (carry on the same conversation, or not yet and why) */
  continueStatus(ref: SessionRef): Promise<ContinueStatus>;

  // Versions, folders (user data, logs, crash dumps) and the Claude Code CLI status.
  getAppInfo(): Promise<AppInfo>;
  openLogsFolder(): Promise<SimpleResult>;
  lookForNewerVersion(): Promise<{ latest: string; newer: boolean } | { error: string }>;
  // Opens the site's download page in the browser (a fixed address).
  openDownloadPage(): Promise<void>;
  openDataFolder(): Promise<SimpleResult>;

  /** Sizes of Crew's data (snapshots, database, logs, caches, workspaces) and what can be cleaned */
  getStorageUsage(): Promise<StorageUsage>;
  cleanUpStorage(): Promise<CleanupReport>;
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
