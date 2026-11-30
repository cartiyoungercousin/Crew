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
import type { AchievementView, LedgerQuery, RankInfo, UpkeepView, WalletChange } from './home/ipc';

/** A workflow Notify step that fired (shown as a buddy flag, a call, a sound or an OS notification) */
export interface WorkflowNotice {
  runId: string;
  workflowName: string;
  stepName: string;
  channel: 'buddy' | 'call' | 'sound' | 'os';
  text: string;
}

export const IPC = {
  getState: 'state:get',
  // main -> renderer (event): the AppState changed.
  stateChanged: 'state:changed',
  toggleDeskMode: 'desk:toggle',
  /** overlay -> main (send): true = overlay captures the mouse, false = clicks pass through */
  setOverlayInteractive: 'overlay:set-interactive',
  /** overlay -> main (send): bring the office window to the front */
  focusOffice: 'office:focus',
  setOverlayFocus: 'overlay:focus',
  overlayCursor: 'overlay:cursor',
  overlayForeground: 'overlay:foreground',
  // overlay -> main (send): "Hide buddies for 1 hour / until tomorrow" from a mini's right-click
  // menu.
  hideBuddies: 'overlay:hide',
  reloadWindow: 'window:reload',
  stripResize: 'strip:resize',
  setFocusMode: 'focus:set',
  rebindHotkey: 'hotkeys:rebind',
  retryHotkeys: 'hotkeys:retry',

  // renderer -> main (invoke): snapshot of every agent's state.
  listAgents: 'agents:list',
  agentEvent: 'agents:event',
  sendMessage: 'agents:send',
  stageAttachments: 'agents:stage-attachments',
  answerApproval: 'agents:approve',
  stopAgent: 'agents:stop',
  handoffTerminal: 'handoff:terminal',
  handoffClaudeApp: 'handoff:claude-app',
  // renderer -> main (invoke): "Take back": end the away state, only when Claude no longer holds
  // the session.
  handoffTakeBack: 'handoff:take-back',
  handoffMakeCopy: 'handoff:make-copy',

  // renderer -> main (invoke): the last Claude Code setup check (null until the first finishes).
  getCliStatus: 'cli:status',
  recheckCli: 'cli:recheck',
  updateAgent: 'agents:update',
  // renderer -> main (invoke): "Move to room…": the agent joins another room (never starts
  // anything).
  moveAgentToRoom: 'agents:move-to-room',
  agentUpdated: 'agents:updated',
  pickWorkspaceFolder: 'workspace:pick',
  newSession: 'agents:new-session',

  /** renderer -> main (invoke): create an agent from the New agent form */
  createAgent: 'agents:create',
  /** renderer -> main (invoke): remove an agent (its chat and rules; never any files) */
  removeAgent: 'agents:remove',
  agentsChanged: 'agents:changed',
  getMessages: 'agents:messages',
  defaultWorkspace: 'agents:default-workspace',

  listAlwaysAllow: 'approvals:list-always',
  revokeAlwaysAllow: 'approvals:revoke-always',

  /** renderer -> main (invoke): show an open-file dialog for a .vrm and return its bytes */
  pickVrmFile: 'vrm:pick',
  getSavedVrm: 'vrm:get-saved',
  saveVrmChoice: 'vrm:save-choice',
  listUserCharacters: 'characters:list-user',
  // renderer -> main (invoke): remember which roster character an agent is (null = unassigned).
  setAgentCharacter: 'characters:set',
  // renderer -> main (invoke)
  pickCharacterFile: 'characters:pick-import',
  importCharacter: 'characters:import',
  updateCustomCharacter: 'characters:update-custom',
  replaceCharacterModel: 'characters:replace-model',
  /** renderer -> main (invoke) */
  removeCustomCharacter: 'characters:remove-custom',
  revealCharactersFolder: 'characters:reveal',
  charactersChanged: 'characters:changed',

  startHandoff: 'handoffs:start',
  // renderer -> main (invoke): the user cancelled a queued / in-flight handoff (its ticket is
  // discarded).
  cancelHandoff: 'handoffs:cancel',
  handoffArrived: 'handoffs:arrived',
  listHandoffs: 'handoffs:list',
  handoffsChanged: 'handoffs:changed',

  listWorkflows: 'workflows:list',
  saveWorkflow: 'workflows:save',
  renameWorkflow: 'workflows:rename',
  duplicateWorkflow: 'workflows:duplicate',
  deleteWorkflow: 'workflows:delete',
  // main -> renderer (event): the workflow list changed; carries every workflow.
  workflowsChanged: 'workflows:changed',
  listWorkflowRuns: 'workflow-runs:list',
  /** renderer -> main (invoke): the user confirmed Start */
  startWorkflow: 'workflow-runs:start',
  pauseWorkflowRun: 'workflow-runs:pause',
  resumeWorkflowRun: 'workflow-runs:resume',
  stopWorkflowRun: 'workflow-runs:stop',
  retryWorkflowStep: 'workflow-runs:retry',
  editRetryWorkflowStep: 'workflow-runs:edit-retry',
  skipWorkflowStep: 'workflow-runs:skip',
  /** renderer -> main (invoke): the user's decision at an open gate. Mints nothing. */
  decideWorkflowGate: 'workflow-runs:gate',
  topUpWorkflowRun: 'workflow-runs:top-up',
  previewWorkflow: 'workflows:preview',
  installWorkflowTemplate: 'workflows:install-template',
  /** renderer -> main (invoke): persisted run history, filtered */
  listWorkflowHistory: 'workflow-history:list',
  getWorkflowReplay: 'workflow-history:replay',
  /** renderer -> main (invoke): what the arming sheet shows */
  getArmSheet: 'arming:sheet',
  armWorkflow: 'arming:arm',
  disarmWorkflow: 'arming:disarm',
  /** renderer -> main (invoke): Pause all: snooze every grant, pause every run after its step */
  pauseAllWorkflows: 'arming:pause-all',
  rearmAllWorkflows: 'arming:rearm-all',
  stopAllWorkflows: 'arming:stop-all',
  getAutomationStatus: 'arming:status',
  /** main -> renderer (event): the automation status changed (counter, grants, recent drops) */
  automationChanged: 'arming:changed',
  workflowNotice: 'workflow-runs:notice',
  workflowRunsChanged: 'workflow-runs:changed',
  getSettings: 'settings:get',
  // renderer -> main (invoke): change one setting (validated in main).
  setSetting: 'settings:set',
  settingsChanged: 'settings:changed',

  /** main -> renderer (event): one narration line (template text) for the office window to speak */
  narration: 'narration:line',
  getVoiceStatus: 'voice:status',
  voiceStatusChanged: 'voice:status-changed',
  downloadVoiceFiles: 'voice:download',
  cancelVoiceDownload: 'voice:cancel-download',
  removeVoiceFiles: 'voice:remove',
  // renderer -> main (invoke): a recorded 16 kHz WAV in, local whisper.cpp transcript out.
  transcribeVoice: 'voice:transcribe',
  // renderer -> main (invoke): the user confirmed a broadcast. Mints ONE ticket per idle agent.
  broadcastMessage: 'agents:broadcast',
  // renderer -> main (invoke): is Crew's hook installed in Claude Code's settings.json?
  externalHooksStatus: 'external:hooks-status',
  // renderer -> main (invoke): the diff an install would write (writes nothing).
  externalHooksPreview: 'external:hooks-preview',
  externalHooksInstall: 'external:hooks-install',
  // renderer -> main (invoke): remove Crew's entries (and nothing else).
  externalHooksUninstall: 'external:hooks-uninstall',
  // Claude Code sessions already running in the user's rooms' folders, found in their transcripts
  // (read-only)
  externalDiscovery: 'external:discovery',
  externalRefresh: 'external:refresh',
  foundProjects: 'sessions:found',
  folderSessions: 'sessions:list',
  previewSession: 'sessions:preview',
  helperTranscript: 'helpers:transcript',
  continueSession: 'sessions:continue',
  // renderer -> main (invoke): what Continue in Crew would do now (same conversation, or not yet).
  continueStatus: 'sessions:continue-status',
  systemLockChanged: 'system:lock-changed',

  // renderer -> main (invoke): versions, folders and the Claude Code CLI status (no message
  // content)
  getAppInfo: 'app:info',
  openLogsFolder: 'app:open-logs-folder',
  openDataFolder: 'app:open-data-folder',
  /** renderer -> main (invoke): Crew's own disk use (sizes only; measured off the main thread) */
  getStorageUsage: 'storage:usage',
  cleanUpStorage: 'storage:clean-up',
  openStorageFolder: 'storage:open-folder',

  // renderer -> main (invoke): what the New agent form should know about a picked folder
  // (read-only).
  inspectProject: 'git:inspect-project',
  listWorktrees: 'worktrees:list',
  removeWorktree: 'worktrees:remove',
  // main -> renderer (event): a repository's worktrees changed. Goes to both windows.
  worktreesChanged: 'worktrees:changed',
  listSnapshots: 'snapshots:list',
  snapshotsChanged: 'snapshots:changed',
  // renderer -> main (invoke): which files a rewind would change, delete and restore. Read-only.
  previewRewind: 'snapshots:preview-rewind',
  // renderer -> main (invoke): rewind to the state before a turn.
  rewind: 'snapshots:rewind',
  listCollisions: 'collisions:list',
  /** main -> renderer (event): the collision state changed. Goes to both windows. */
  collisionsChanged: 'collisions:changed',
  dismissCollision: 'collisions:dismiss',
  pauseAgentForCollision: 'collisions:pause-agent',
  handFileTo: 'collisions:hand-file',

  listGuardRules: 'guard:list',
  saveGuardRule: 'guard:save',
  // renderer -> main (invoke): delete one of the user's own rules.
  deleteGuardRule: 'guard:delete',
  // renderer -> main (invoke): switch a rule on or off.
  toggleGuardRule: 'guard:toggle',
  /** main -> renderer (event): the rules changed; carries every rule. Goes to both windows. */
  guardRulesChanged: 'guard:changed',
  recentGuardBlocks: 'guard:recent-blocks',

  // renderer -> main (invoke): every review item (pending ones and the recent resolved ones),
  // newest first
  listReviews: 'reviews:list',
  reviewsChanged: 'reviews:changed',
  getReviewDiff: 'reviews:diff',
  // renderer -> main (invoke)
  acceptReview: 'reviews:accept',
  // renderer -> main (invoke): merge the agent's worktree branch into the base branch (its own
  // confirm click).
  mergeWorktree: 'reviews:merge',
  sendBackReview: 'reviews:send-back',
  // renderer -> main (invoke): throw the turn's changes away = confirmed rewind.
  discardReview: 'reviews:discard',

  listTimeline: 'timeline:list',

  listOffTrack: 'offtrack:list',
  offTrackChanged: 'offtrack:changed',
  dismissOffTrack: 'offtrack:dismiss',

  // renderer -> main (invoke): past and running turns matching a query (history list rows, newest
  // first).
  listRuns: 'runs:list',
  getRun: 'runs:get',
  clearRunHistory: 'runs:clear',

  getGithub: 'github:get',
  /** main -> renderer (event): that state changed. Goes to both windows. */
  githubChanged: 'github:changed',
  /** renderer -> main (invoke): "Check again": gh --version, gh auth status, each project's origin */
  recheckGithub: 'github:recheck',
  setGithubIntake: 'github:set-intake',
  refreshGithubIssues: 'github:refresh',
  openGithubPage: 'github:open',
  previewPullRequest: 'github:pr-preview',
  // renderer -> main (invoke): push the branch and open the pull request. Only from the confirm
  // button.
  createPullRequest: 'github:pr-create',

  listTasks: 'tasks:list',
  /** main -> renderer (event): the task cards changed; carries every card. Goes to both windows. */
  tasksChanged: 'tasks:changed',
  createTask: 'tasks:create',
  updateTask: 'tasks:update',
  deleteTask: 'tasks:delete',
  /** renderer -> main (invoke): the user dropped a card on a character. Starts exactly ONE turn. */
  assignTask: 'tasks:assign',

  listRooms: 'rooms:list',
  /** main -> renderer (event): the rooms changed; carries the whole list */
  roomsChanged: 'rooms:changed',
  createProject: 'rooms:create-project',
  inspectProjectPath: 'rooms:inspect-path',
  /** renderer -> main (invoke): a room for a folder the user picked ("Open existing folder") */
  openFolderAsRoom: 'rooms:open-folder',
  renameRoom: 'rooms:rename',
  // Removes an EMPTY room's rows (never a file); the window confirmed first.
  removeRoom: 'rooms:remove',
  /** renderer -> main (invoke) */
  pickFolder: 'folder:pick',
  listAgentTemplates: 'templates:list',
  agentTemplatesChanged: 'templates:changed',
  saveAgentTemplate: 'templates:save',
  deleteAgentTemplate: 'templates:delete',
  listNotes: 'notes:list',
  notesChanged: 'notes:changed',
  saveNote: 'notes:save',
  deleteNote: 'notes:delete',
  // What writing a room's pinned notes to CLAUDE.md would change (reads the file, writes nothing).
  previewClaudeMd: 'claudemd:preview',
  writeClaudeMd: 'claudemd:write',
  focusAgentInOffice: 'office:focus-agent',
  // main -> renderer (event, office scene only): select this agent (the answer to
  // office:focus-agent).
  selectAgent: 'office:select-agent',

  // ---- Calls (an agent rings you
  // renderer -> main (invoke): the user picked up a ringing call: the office comes forward and
  // shows its agent
  answerCall: 'calls:answer',
  snoozeCall: 'calls:snooze',
  dismissCall: 'calls:dismiss',
  openCall: 'calls:open',
  /** main -> renderer (event, office only): open the call panel for this agent */
  callOpen: 'calls:open-panel',
  /** DEV ONLY (registered only in an unpackaged run with CREW_CALLS_DEV=1): make an agent ring */
  devRingCall: 'dev:calls-ring',

  getWallet: 'home:get-wallet',
  getLedger: 'home:ledger',
  walletChanged: 'home:wallet',
  // main -> renderer (event): new ledger rows (earnings and spending). Goes to both windows.
  ledgerAppended: 'home:ledger-appended',
  listAchievements: 'home:achievements',
  getUpkeep: 'home:upkeep',
  getRank: 'home:rank',
  // main -> renderer (event)
  rankChanged: 'home:rank-changed',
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
      skippedBusy: string[];
      failed: { agentId: string; error: string }[];
    }
  | { ok: false; error: string };

export interface AgentSettingsPatch {
  name?: string;
  // Role: 0..60 characters, no control characters. Allowed while the agent is busy.
  role?: string;
  color?: string;
  adapter?: AdapterKind;
  model?: string | null;
  effort?: EffortLevel | null;
  // Only a profile this agent's engine offers (shared/engines.ts `profilesFor`).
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
  /** Spend Beans on the next level of the OFFICE (every room shows it) */
  buyLevel(input: BuyLevelInput): Promise<RoomStyleResult>;
  buyDecor(input: BuyDecorInput): Promise<RoomStyleResult>;
  place(input: PlaceInput): Promise<RoomStyleResult>;
  remove(input: RemoveInput): Promise<RoomStyleResult>;
  move(input: MoveInput): Promise<RoomStyleResult>;
  turn(input: TurnInput): Promise<RoomStyleResult>;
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
  rebindHotkey(
    id: HotkeyId,
    accelerator: string | null,
  ): Promise<{ ok: true } | { ok: false; error: string }>;
  // Try again the shortcuts another app was holding.
  retryHotkeys(): Promise<void>;
  focusOffice(): void;
  setOverlayFocus(open: boolean): Promise<void>;
  onOverlayCursor(listener: (cursor: OverlayCursor | null) => void): () => void;
  /** Overlay only: the foreground window's rectangle relative to this overlay, or null */
  onOverlayForeground(listener: (rect: Rect | null) => void): () => void;
  hideBuddies(mode: HideMode): void;
  // Office window only: reload the page (a switch between the Crew and Professional interfaces).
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
  /** fires when an agent is added or removed, with the full list in desk order */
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
  // Show the characters folder in the file manager.
  revealCharactersFolder(): Promise<void>;
  // Fires when a custom character was added, edited or removed (in any window).
  onCharactersChanged(listener: () => void): () => void;

  startHandoff(input: StartHandoffInput): Promise<StartHandoffResult>;
  cancelHandoff(handoffId: string): Promise<SimpleResult>;
  /** the office finished the run animation for this handoff */
  handoffArrived(handoffId: string): Promise<SimpleResult>;
  listHandoffs(): Promise<Handoff[]>;
  onHandoffsChanged(listener: (handoffs: Handoff[]) => void): () => void;
  /** Absolute path of a file dropped from the OS ("" if it has none) */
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
  downloadVoiceFiles(): Promise<SimpleResult>;
  cancelVoiceDownload(): Promise<SimpleResult>;
  removeVoiceFiles(): Promise<SimpleResult>;
  /** A 16 kHz mono WAV in, a transcript out (local whisper.cpp). Never starts a turn by itself. */
  transcribeVoice(wav: Uint8Array): Promise<TranscribeResult>;
  // Same message to several agents, one turn per idle agent (busy ones are skipped).
  broadcastMessage(agentIds: string[], text: string): Promise<BroadcastResult>;
  onSystemLockChanged(listener: (locked: boolean) => void): () => void;

  inspectProject(path: string, agentName?: string): Promise<ProjectInfo>;
  listWorktrees(repoPath: string): Promise<WorktreeInfo[]>;
  removeWorktree(request: RemoveWorktreeRequest): Promise<RemoveWorktreeResult>;
  onWorktreesChanged(listener: (change: WorktreesChanged) => void): () => void;
  listSnapshots(agentId: string): Promise<SnapshotInfo[]>;
  onSnapshotsChanged(listener: (change: SnapshotsChanged) => void): () => void;
  // The exact files a rewind to `turnId` would change, delete (created since) and restore.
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
  // call this ONLY from the confirm button of a dialog that listed what the rewind will change.
  discardReview(reviewId: string): Promise<ReviewActionResult>;

  listTimeline(): Promise<TimelineEntry[]>;

  listOffTrack(): Promise<OffTrackAlert[]>;
  onOffTrackChanged(listener: (alerts: OffTrackAlert[]) => void): () => void;
  dismissOffTrack(alertId: string): Promise<boolean>;

  listRuns(query?: RunQuery): Promise<TurnSummary[]>;
  getRun(agentId: string, turnId: string): Promise<RunTurn | null>;
  // Forget every recorded turn; returns how many. Only from a confirm button.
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
  // Pick up a ringing call: the office comes forward and shows the agent (its chat has the card or
  // the error).
  answerCall(callId: string): Promise<SimpleResult>;
  snoozeCall(callId: string): Promise<SimpleResult>;
  dismissCall(callId: string): Promise<SimpleResult>;
  openCall(agentId: string): Promise<void>;
  onCallOpen(listener: (agentId: string) => void): () => void;
  devRingCall(agentId: string, category: CallCategory): Promise<SimpleResult>;

  // Bring the office window forward, focus it and select the agent. Nothing else.
  focusAgentInOffice(agentId: string): Promise<void>;
  // The office scene should select this agent (sent after focusAgentInOffice).
  onSelectAgent(listener: (agentId: string) => void): () => void;

  // ---- Beans (none of these starts a turn or needs a confirm token) ----
  getWallet(): Promise<Wallet>;
  getLedger(query?: LedgerQuery): Promise<LedgerEntry[]>;
  onWalletChanged(listener: (change: WalletChange) => void): () => void;
  onLedgerAppended(listener: (entries: LedgerEntry[]) => void): () => void;
  listAchievements(): Promise<AchievementView[]>;
  getUpkeep(): Promise<UpkeepView>;
  getRank(): Promise<RankInfo>;
  onRankChanged(listener: (info: RankInfo) => void): () => void;
  externalHooksStatus(): Promise<ExternalHooksStatus>;
  externalHooksPreview(): Promise<ExternalHooksPreview | { error: string }>;
  externalHooksInstall(fingerprint: string): Promise<ExternalHooksResult>;
  externalHooksUninstall(): Promise<ExternalHooksResult>;
  externalDiscovery(): Promise<ExternalDiscoverySummary>;
  /** Look for new chats now (the Refresh button): one read-only scan of the transcript folders */
  externalRefresh(): Promise<void>;
  foundProjects(): Promise<FoundResult>;
  folderSessions(folder: string): Promise<FolderSessions>;
  // The end of one session's conversation (null when it is gone). Read-only.
  previewSession(ref: SessionRef): Promise<SessionPreview | null>;
  helperTranscript(agentId: string, helperId: string): Promise<HelperTranscript>;
  /** Make (or find) an agent bound to a past session */
  continueSession(input: { ref: SessionRef; fork?: boolean }): Promise<ContinueSessionResult>;
  continueStatus(ref: SessionRef): Promise<ContinueStatus>;

  getAppInfo(): Promise<AppInfo>;
  openLogsFolder(): Promise<SimpleResult>;
  // Opens Crew's data folder in the file manager. Local files only; nothing is uploaded.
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
