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
  agentsChanged: 'agents:changed',
  getMessages: 'agents:messages',
  // renderer -> main (invoke): the folder a new agent would get by default, for the New agent form.
  defaultWorkspace: 'agents:default-workspace',

  listAlwaysAllow: 'approvals:list-always',
  /** renderer -> main (invoke): remove one stored "always allow" key for an agent's workspace */
  revokeAlwaysAllow: 'approvals:revoke-always',

  pickVrmFile: 'vrm:pick',
  getSavedVrm: 'vrm:get-saved',
  saveVrmChoice: 'vrm:save-choice',
  // renderer -> main (invoke): the user's own character files (definition + model) in
  // userData/characters.
  listUserCharacters: 'characters:list-user',
  // renderer -> main (invoke): remember which roster character an agent is (null = unassigned).
  setAgentCharacter: 'characters:set',
  pickCharacterFile: 'characters:pick-import',
  importCharacter: 'characters:import',
  updateCustomCharacter: 'characters:update-custom',
  // renderer -> main (invoke): swap a custom character's model for the same one with smaller
  // textures
  replaceCharacterModel: 'characters:replace-model',
  removeCustomCharacter: 'characters:remove-custom',
  revealCharactersFolder: 'characters:reveal',
  /** main -> renderers: a custom character was added, edited or removed (rescan the roster) */
  charactersChanged: 'characters:changed',

  // renderer -> main (invoke): the user confirmed a handoff.
  startHandoff: 'handoffs:start',
  cancelHandoff: 'handoffs:cancel',
  handoffArrived: 'handoffs:arrived',
  listHandoffs: 'handoffs:list',
  /** main -> renderer (event): the handoff list changed; carries every active and recent handoff */
  handoffsChanged: 'handoffs:changed',

  listWorkflows: 'workflows:list',
  /** renderer -> main (invoke): create (no id) or update a workflow. Never starts anything. */
  saveWorkflow: 'workflows:save',
  renameWorkflow: 'workflows:rename',
  duplicateWorkflow: 'workflows:duplicate',
  deleteWorkflow: 'workflows:delete',
  workflowsChanged: 'workflows:changed',
  /** renderer -> main (invoke): active and recent workflow runs */
  listWorkflowRuns: 'workflow-runs:list',
  startWorkflow: 'workflow-runs:start',
  pauseWorkflowRun: 'workflow-runs:pause',
  resumeWorkflowRun: 'workflow-runs:resume',
  stopWorkflowRun: 'workflow-runs:stop',
  retryWorkflowStep: 'workflow-runs:retry',
  editRetryWorkflowStep: 'workflow-runs:edit-retry',
  /** renderer -> main (invoke): skip the failed step. Mints nothing. */
  skipWorkflowStep: 'workflow-runs:skip',
  decideWorkflowGate: 'workflow-runs:gate',
  topUpWorkflowRun: 'workflow-runs:top-up',
  previewWorkflow: 'workflows:preview',
  /** renderer -> main (invoke): install a gallery template (disarmed) with roles mapped to agents */
  installWorkflowTemplate: 'workflows:install-template',
  listWorkflowHistory: 'workflow-history:list',
  /** renderer -> main (invoke): the recorded events of a run (replay; zero turns) */
  getWorkflowReplay: 'workflow-history:replay',
  getArmSheet: 'arming:sheet',
  armWorkflow: 'arming:arm',
  disarmWorkflow: 'arming:disarm',
  pauseAllWorkflows: 'arming:pause-all',
  rearmAllWorkflows: 'arming:rearm-all',
  stopAllWorkflows: 'arming:stop-all',
  getAutomationStatus: 'arming:status',
  automationChanged: 'arming:changed',
  workflowNotice: 'workflow-runs:notice',
  /** main -> renderer (event): the run list changed; carries every active and recent run */
  workflowRunsChanged: 'workflow-runs:changed',
  // renderer -> main (invoke): every user setting, defaults filled in.
  getSettings: 'settings:get',
  setSetting: 'settings:set',
  /** main -> renderer (event): a setting changed; carries every setting. Goes to both windows. */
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
  /** renderer -> main (invoke): the user confirmed a broadcast. Mints ONE ticket per idle agent. */
  broadcastMessage: 'agents:broadcast',
  // renderer -> main (invoke): is Crew's hook installed in Claude Code's settings.json?
  externalHooksStatus: 'external:hooks-status',
  externalHooksPreview: 'external:hooks-preview',
  // renderer -> main (invoke): the user confirmed the preview; back up, then merge.
  externalHooksInstall: 'external:hooks-install',
  /** renderer -> main (invoke): remove Crew's entries (and nothing else) */
  externalHooksUninstall: 'external:hooks-uninstall',
  externalDiscovery: 'external:discovery',
  externalRefresh: 'external:refresh',
  foundProjects: 'sessions:found',
  folderSessions: 'sessions:list',
  previewSession: 'sessions:preview',
  helperTranscript: 'helpers:transcript',
  // renderer -> main (invoke): make an agent bound to a past session.
  continueSession: 'sessions:continue',
  continueStatus: 'sessions:continue-status',
  systemLockChanged: 'system:lock-changed',

  getAppInfo: 'app:info',
  openLogsFolder: 'app:open-logs-folder',
  // renderer -> main (invoke): open Crew's data folder (settings, database, voice files) in the
  // file manager
  openDataFolder: 'app:open-data-folder',
  getStorageUsage: 'storage:usage',
  cleanUpStorage: 'storage:clean-up',
  openStorageFolder: 'storage:open-folder',

  inspectProject: 'git:inspect-project',
  listWorktrees: 'worktrees:list',
  // renderer -> main (invoke): remove a Crew worktree.
  removeWorktree: 'worktrees:remove',
  worktreesChanged: 'worktrees:changed',
  listSnapshots: 'snapshots:list',
  // main -> renderer (event): an agent's restore points changed (a turn saved one).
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

  listGuardRules: 'guard:list',
  // renderer -> main (invoke): create (no id) or edit a rule. A rule can only block or ask; never
  // allow.
  saveGuardRule: 'guard:save',
  // renderer -> main (invoke): delete one of the user's own rules.
  deleteGuardRule: 'guard:delete',
  /** renderer -> main (invoke): switch a rule on or off */
  toggleGuardRule: 'guard:toggle',
  guardRulesChanged: 'guard:changed',
  recentGuardBlocks: 'guard:recent-blocks',

  listReviews: 'reviews:list',
  reviewsChanged: 'reviews:changed',
  // renderer -> main (invoke): the unified diff of what a turn changed (read-only, size-capped).
  getReviewDiff: 'reviews:diff',
  // renderer -> main (invoke)
  acceptReview: 'reviews:accept',
  mergeWorktree: 'reviews:merge',
  // renderer -> main (invoke): "changes requested", exactly ONE new turn (the click mints one
  // ticket).
  sendBackReview: 'reviews:send-back',
  /** renderer -> main (invoke): throw the turn's changes away = confirmed rewind */
  discardReview: 'reviews:discard',

  listTimeline: 'timeline:list',

  listOffTrack: 'offtrack:list',
  offTrackChanged: 'offtrack:changed',
  dismissOffTrack: 'offtrack:dismiss',

  listRuns: 'runs:list',
  getRun: 'runs:get',
  // renderer -> main (invoke): the user cleared the run history. Turns being recorded keep going.
  clearRunHistory: 'runs:clear',

  // renderer -> main (invoke): gh's status, the projects with their github.com remote and intake
  // switch
  getGithub: 'github:get',
  /** main -> renderer (event): that state changed. Goes to both windows. */
  githubChanged: 'github:changed',
  recheckGithub: 'github:recheck',
  setGithubIntake: 'github:set-intake',
  refreshGithubIssues: 'github:refresh',
  openGithubPage: 'github:open',
  // renderer -> main (invoke): what "Create pull request" would do for an accepted review. Read
  // only.
  previewPullRequest: 'github:pr-preview',
  createPullRequest: 'github:pr-create',

  listTasks: 'tasks:list',
  tasksChanged: 'tasks:changed',
  createTask: 'tasks:create',
  updateTask: 'tasks:update',
  deleteTask: 'tasks:delete',
  assignTask: 'tasks:assign',

  /** renderer -> main (invoke): every room, in the lobby's order */
  listRooms: 'rooms:list',
  roomsChanged: 'rooms:changed',
  createProject: 'rooms:create-project',
  // renderer -> main (invoke): read-only look at where the form would create a project. Creates
  // nothing.
  inspectProjectPath: 'rooms:inspect-path',
  openFolderAsRoom: 'rooms:open-folder',
  renameRoom: 'rooms:rename',
  /** Removes an EMPTY room's rows (never a file); the window confirmed first */
  removeRoom: 'rooms:remove',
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
  setViewMode: 'view:set',
  // renderer -> main (invoke): flip between the two. Same as the Ctrl+Alt+H hotkey.
  toggleViewMode: 'view:toggle',
  focusAgentInOffice: 'office:focus-agent',
  selectAgent: 'office:select-agent',

  // ---- Calls (an agent rings you
  // renderer -> main (invoke): the user picked up a ringing call: the office comes forward and
  // shows its agent
  answerCall: 'calls:answer',
  /** renderer -> main (invoke): quiet for 15 minutes for this agent and category */
  snoozeCall: 'calls:snooze',
  dismissCall: 'calls:dismiss',
  // renderer -> main (invoke)
  openCall: 'calls:open',
  // main -> renderer (event, office only): open the call panel for this agent.
  callOpen: 'calls:open-panel',
  devRingCall: 'dev:calls-ring',

  // ---- Crew Home and Beans (Home H1) ----
  // None of these mints a ticket or a confirm token: they never start a turn and never delete
  // anything the owner did not click. (Not "snapshots:*": that prefix is the undo snapshots.)
  getHome: 'home:get',
  // main -> renderer (event): the home changed; carries the whole HomeView. Goes to both windows.
  homeChanged: 'home:changed',
  saveHomeLayout: 'home:save-layout',
  buyHomeItem: 'home:buy',
  payFenceRepair: 'home:pay-fence-repair',
  upgradeHomeTier: 'home:upgrade-tier',
  buyHomeExpansion: 'home:buy-expansion',
  // pin an agent to a work-spot item (replaces home:assign-desk): the agent sits there when it
  // works
  pinHomeSpot: 'home:pin-spot',
  /** The local privacy settings (nobody / whitelist / friends). Stored on this computer, never sent. */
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
  // renderer -> main (invoke)
  getRank: 'home:rank',
  rankChanged: 'home:rank-changed',
  exportHomeSnapshot: 'home:snapshot-export',
} as const;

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
  // How many messages the agent has after this event (lets a window detect a missed update).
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
      // Selected agents that were busy: nothing was sent to them.
      skippedBusy: string[];
      failed: { agentId: string; error: string }[];
    }
  | { ok: false; error: string };

export interface AgentSettingsPatch {
  // Rename: 1..40 characters, no control characters. Allowed while the agent is busy.
  name?: string;
  role?: string;
  color?: string;
  adapter?: AdapterKind;
  /** null = the CLI's default model */
  model?: string | null;
  effort?: EffortLevel | null;
  permissionProfile?: PermissionProfile;
  workspacePath?: string;
  voice?: string | null;
  /** Mute / unmute this agent's narration. Allowed while the agent is busy. */
  voiceMuted?: boolean;
}

export type UpdateAgentResult =
  { ok: true; agent: AgentState; warning?: string } | { ok: false; error: string };
export type CreateAgentResult =
  | {
      ok: true;
      agent: AgentState;
      // Something the user should know: isolation was skipped, or uncommitted work is not in the
      // copy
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

// A character the user dropped into userData/characters: its folder name and the raw definition
// JSON.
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
  // every room.
  buyDecor(input: BuyDecorInput): Promise<RoomStyleResult>;
  place(input: PlaceInput): Promise<RoomStyleResult>;
  remove(input: RemoveInput): Promise<RoomStyleResult>;
  move(input: MoveInput): Promise<RoomStyleResult>;
  turn(input: TurnInput): Promise<RoomStyleResult>;
  restore(input: RestoreInput): Promise<RoomStyleResult>;
  setOption(input: OptionInput): Promise<RoomStyleResult>;
}

export interface CrewApi {
  getState(): Promise<AppState>;
  /** Subscribe to state changes. Returns an unsubscribe function. */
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
  /** overlay only: hide the buddies for an hour or until tomorrow morning */
  hideBuddies(mode: HideMode): void;
  reloadWindow(): Promise<void>;
  stripResize(height: number): void;
  // Focus mode (A10): dim everything except agents that need you or are in an error. Drawing only.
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
  onAgentsChanged(listener: (agents: AgentState[]) => void): () => void;
  getMessages(agentId: string): Promise<ChatMessage[]>;
  defaultWorkspace(adapter: AdapterKind, name: string): Promise<string>;

  listAlwaysAllow(agentId: string): Promise<string[]>;
  revokeAlwaysAllow(agentId: string, key: string): Promise<SimpleResult>;

  pickVrmFile(): Promise<VrmFile | null>;
  getSavedVrm(agentId: string): Promise<VrmFile | null>;
  saveVrmChoice(agentId: string, path: string | null): Promise<void>;
  listUserCharacters(): Promise<UserCharacterFile[]>;
  /** persist an agent's roster character (cosmetic: allowed while the agent is busy) */
  setAgentCharacter(
    agentId: string,
    characterId: string | null,
    /** How it was chosen: 'user' (a pick in the picker, the default) or 'random' (the draw) */
    source?: CharacterSource,
  ): Promise<SimpleResult>;
  // Custom characters (src/shared/customCharacter/)
  // the open-file dialog for "Add character..." (null when cancelled).
  pickCharacterFile(): Promise<PickedModelFile | null>;
  // Import the model at `path` (a picked or dropped file): validated, copied in, set up.
  importCharacter(path: string): Promise<ImportResult>;
  updateCustomCharacter(id: string, patch: CustomPatch): Promise<CustomEditResult>;
  replaceCharacterModel(id: string, model: Uint8Array): Promise<CustomEditResult>;
  removeCustomCharacter(id: string): Promise<RemoveCustomResult>;
  revealCharactersFolder(): Promise<void>;
  /** Fires when a custom character was added, edited or removed (in any window) */
  onCharactersChanged(listener: () => void): () => void;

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
  /** Resolves with the new settings, or an error if the key or value is not valid */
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

  // Is this folder a git project, and where would an isolated copy for `agentName` go? Creates
  // nothing.
  inspectProject(path: string, agentName?: string): Promise<ProjectInfo>;
  listWorktrees(repoPath: string): Promise<WorktreeInfo[]>;
  removeWorktree(request: RemoveWorktreeRequest): Promise<RemoveWorktreeResult>;
  onWorktreesChanged(listener: (change: WorktreesChanged) => void): () => void;
  listSnapshots(agentId: string): Promise<SnapshotInfo[]>;
  onSnapshotsChanged(listener: (change: SnapshotsChanged) => void): () => void;
  /** the exact files a rewind to `turnId` would change, delete (created since) and restore */
  previewRewind(agentId: string, turnId: string): Promise<PreviewRewindResult>;
  rewind(agentId: string, turnId: string): Promise<RewindResult>;
  listCollisions(): Promise<CollisionState>;
  onCollisionsChanged(listener: (state: CollisionState) => void): () => void;
  dismissCollision(collisionId: string): Promise<SimpleResult>;
  pauseAgentForCollision(collisionId: string, agentId: string): Promise<SimpleResult>;
  handFileTo(collisionId: string, agentId: string): Promise<SimpleResult>;

  listGuardRules(): Promise<GuardRule[]>;
  saveGuardRule(input: GuardRuleInput): Promise<SaveGuardRuleResult>;
  deleteGuardRule(ruleId: string): Promise<SimpleResult>;
  toggleGuardRule(ruleId: string, enabled: boolean): Promise<SaveGuardRuleResult>;
  onGuardRulesChanged(listener: (rules: GuardRule[]) => void): () => void;
  /** The newest `limit` blocks (a tool request or a turn the guard stopped), newest first */
  recentGuardBlocks(limit?: number): Promise<GuardBlock[]>;

  listReviews(): Promise<ReviewItem[]>;
  onReviewsChanged(listener: (reviews: ReviewItem[]) => void): () => void;
  getReviewDiff(reviewId: string): Promise<ReviewDiffResult>;
  acceptReview(request: AcceptReviewRequest): Promise<ReviewActionResult>;
  /** Call this ONLY from the confirm button of a dialog that names the branch and where it merges */
  mergeWorktree(reviewId: string, message?: string): Promise<MergeWorktreeResult>;
  /** Starts exactly one turn on the agent: "Changes requested: <note>" */
  sendBackReview(reviewId: string, note: string): Promise<ReviewActionResult>;
  discardReview(reviewId: string): Promise<ReviewActionResult>;

  // The timeline lines main kept (last 500 or 7 days), newest first: what a reloaded window shows
  // again
  listTimeline(): Promise<TimelineEntry[]>;

  listOffTrack(): Promise<OffTrackAlert[]>;
  onOffTrackChanged(listener: (alerts: OffTrackAlert[]) => void): () => void;
  /** The user's Dismiss. Resolves true when there was such an alert. */
  dismissOffTrack(alertId: string): Promise<boolean>;

  listRuns(query?: RunQuery): Promise<TurnSummary[]>;
  // one turn with its steps, or null when it is not (or no longer) recorded.
  getRun(agentId: string, turnId: string): Promise<RunTurn | null>;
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
  /** Quiet for 15 minutes for this agent and category */
  snoozeCall(callId: string): Promise<SimpleResult>;
  dismissCall(callId: string): Promise<SimpleResult>;
  /** Call an agent from the desk-mode card: the office comes forward and opens the call panel */
  openCall(agentId: string): Promise<void>;
  /** The office should open the call panel for this agent (sent after openCall) */
  onCallOpen(listener: (agentId: string) => void): () => void;
  devRingCall(agentId: string, category: CallCategory): Promise<SimpleResult>;

  // Switch the office window between monitoring mode and Crew House.
  setViewMode(mode: ViewMode): Promise<void>;
  toggleViewMode(): Promise<void>;
  focusAgentInOffice(agentId: string): Promise<void>;
  onSelectAgent(listener: (agentId: string) => void): () => void;

  // ---- Crew Home and Beans (none of these starts a turn or needs a confirm token) ----
  getHome(): Promise<HomeView | null>;
  onHomeChanged(listener: (view: HomeView) => void): () => void;
  saveLayout(input: SaveLayoutInput): Promise<SaveLayoutResult>;
  /** Spends Beans on one item (it goes to the inventory). The shop's Buy button. */
  buyItem(input: BuyItemInput): Promise<BuyItemResult>;
  payFenceRepair(input: PayFenceRepairInput): Promise<PayFenceRepairResult>;
  upgradeTier(tier: TierId): Promise<UpgradeResult>;
  buyExpansion(slotId: string): Promise<UpgradeResult>;
  pinWorkSpot(agentId: string, itemUid: string | null): Promise<HomeActionResult>;
  getPrivacy(): Promise<HousePrivacy>;
  setPrivacy(
    privacy: HousePrivacy,
  ): Promise<{ ok: true; privacy: HousePrivacy } | { ok: false; error: string }>;
  setAvatar(characterId: string | null): Promise<HomeActionResult>;
  /** Back to the starter look; moved furniture goes to the inventory. Call after a confirm. */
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
  // `fingerprint` comes from the preview the user just confirmed. Backs the file up first.
  externalHooksInstall(fingerprint: string): Promise<ExternalHooksResult>;
  externalHooksUninstall(): Promise<ExternalHooksResult>;
  externalDiscovery(): Promise<ExternalDiscoverySummary>;
  externalRefresh(): Promise<void>;
  foundProjects(): Promise<FoundResult>;
  folderSessions(folder: string): Promise<FolderSessions>;
  previewSession(ref: SessionRef): Promise<SessionPreview | null>;
  helperTranscript(agentId: string, helperId: string): Promise<HelperTranscript>;
  continueSession(input: { ref: SessionRef; fork?: boolean }): Promise<ContinueSessionResult>;
  /** What continueSession would do right now (carry on the same conversation, or not yet and why) */
  continueStatus(ref: SessionRef): Promise<ContinueStatus>;

  getAppInfo(): Promise<AppInfo>;
  openLogsFolder(): Promise<SimpleResult>;
  /** Opens Crew's data folder in the file manager. Local files only; nothing is uploaded. */
  openDataFolder(): Promise<SimpleResult>;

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
