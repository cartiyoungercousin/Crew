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

// A workflow Notify step that fired (shown as a buddy flag, a call, a sound or an OS notification).
export interface WorkflowNotice {
  runId: string;
  workflowName: string;
  stepName: string;
  channel: 'buddy' | 'call' | 'sound' | 'os';
  text: string;
}

export const IPC = {
  getState: 'state:get',
  /** main -> renderer (event): the AppState changed */
  stateChanged: 'state:changed',
  toggleDeskMode: 'desk:toggle',
  setOverlayInteractive: 'overlay:set-interactive',
  focusOffice: 'office:focus',
  setOverlayFocus: 'overlay:focus',
  overlayCursor: 'overlay:cursor',
  overlayForeground: 'overlay:foreground',
  hideBuddies: 'overlay:hide',
  reloadWindow: 'window:reload',
  // status strip -> main (send)
  stripResize: 'strip:resize',
  setFocusMode: 'focus:set',
  // renderer -> main (invoke)
  rebindHotkey: 'hotkeys:rebind',
  retryHotkeys: 'hotkeys:retry',

  listAgents: 'agents:list',
  /** main -> renderer (event): one agent event plus that agent's state after reducing it */
  agentEvent: 'agents:event',
  sendMessage: 'agents:send',
  stageAttachments: 'agents:stage-attachments',
  // renderer -> main (invoke): the user answered an approval card. Does not start a turn.
  answerApproval: 'agents:approve',
  // renderer -> main (invoke): the user pressed Stop.
  stopAgent: 'agents:stop',

  getCliStatus: 'cli:status',
  /** renderer -> main (invoke): the user pressed Re-check. Runs --version and auth status only. */
  recheckCli: 'cli:recheck',
  updateAgent: 'agents:update',
  moveAgentToRoom: 'agents:move-to-room',
  /** main -> renderer (event): an agent's settings changed; carries its new AgentState */
  agentUpdated: 'agents:updated',
  pickWorkspaceFolder: 'workspace:pick',
  newSession: 'agents:new-session',

  createAgent: 'agents:create',
  removeAgent: 'agents:remove',
  /** main -> renderer (event): an agent was added or removed; carries the full list, in desk order */
  agentsChanged: 'agents:changed',
  // renderer -> main (invoke): one agent's full chat history (used to resync after a missed event).
  getMessages: 'agents:messages',
  defaultWorkspace: 'agents:default-workspace',

  listAlwaysAllow: 'approvals:list-always',
  revokeAlwaysAllow: 'approvals:revoke-always',

  /** renderer -> main (invoke): show an open-file dialog for a .vrm and return its bytes */
  pickVrmFile: 'vrm:pick',
  /** renderer -> main (invoke): bytes of the VRM the user previously accepted for an agent */
  getSavedVrm: 'vrm:get-saved',
  saveVrmChoice: 'vrm:save-choice',
  // renderer -> main (invoke): the user's own character files (definition + model) in
  // userData/characters
  listUserCharacters: 'characters:list-user',
  // renderer -> main (invoke): remember which roster character an agent is (null = unassigned).
  setAgentCharacter: 'characters:set',
  pickCharacterFile: 'characters:pick-import',
  importCharacter: 'characters:import',
  updateCustomCharacter: 'characters:update-custom',
  replaceCharacterModel: 'characters:replace-model',
  removeCustomCharacter: 'characters:remove-custom',
  revealCharactersFolder: 'characters:reveal',
  charactersChanged: 'characters:changed',

  /** renderer -> main (invoke): the user confirmed a handoff */
  startHandoff: 'handoffs:start',
  cancelHandoff: 'handoffs:cancel',
  handoffArrived: 'handoffs:arrived',
  // renderer -> main (invoke): active and recent handoffs.
  listHandoffs: 'handoffs:list',
  handoffsChanged: 'handoffs:changed',

  /** renderer -> main (invoke): every saved workflow */
  listWorkflows: 'workflows:list',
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
  // renderer -> main (invoke): the user pressed Retry step.
  retryWorkflowStep: 'workflow-runs:retry',
  editRetryWorkflowStep: 'workflow-runs:edit-retry',
  /** renderer -> main (invoke): skip the failed step. Mints nothing. */
  skipWorkflowStep: 'workflow-runs:skip',
  decideWorkflowGate: 'workflow-runs:gate',
  topUpWorkflowRun: 'workflow-runs:top-up',
  previewWorkflow: 'workflows:preview',
  // renderer -> main (invoke): install a gallery template (disarmed) with roles mapped to agents.
  installWorkflowTemplate: 'workflows:install-template',
  listWorkflowHistory: 'workflow-history:list',
  getWorkflowReplay: 'workflow-history:replay',
  getArmSheet: 'arming:sheet',
  armWorkflow: 'arming:arm',
  disarmWorkflow: 'arming:disarm',
  pauseAllWorkflows: 'arming:pause-all',
  /** renderer -> main (invoke): "Re-arm N workflows?" and resume after Pause all */
  rearmAllWorkflows: 'arming:rearm-all',
  stopAllWorkflows: 'arming:stop-all',
  getAutomationStatus: 'arming:status',
  automationChanged: 'arming:changed',
  workflowNotice: 'workflow-runs:notice',
  /** main -> renderer (event): the run list changed; carries every active and recent run */
  workflowRunsChanged: 'workflow-runs:changed',
  getSettings: 'settings:get',
  // renderer -> main (invoke): change one setting (validated in main).
  setSetting: 'settings:set',
  /** main -> renderer (event): a setting changed; carries every setting. Goes to both windows. */
  settingsChanged: 'settings:changed',

  narration: 'narration:line',
  /** renderer -> main (invoke): the voice-input setup state (not installed, downloading, ready...) */
  getVoiceStatus: 'voice:status',
  voiceStatusChanged: 'voice:status-changed',
  // renderer -> main (invoke): the user clicked Download. The only way anything is downloaded.
  downloadVoiceFiles: 'voice:download',
  cancelVoiceDownload: 'voice:cancel-download',
  removeVoiceFiles: 'voice:remove',
  transcribeVoice: 'voice:transcribe',
  broadcastMessage: 'agents:broadcast',
  externalHooksStatus: 'external:hooks-status',
  externalHooksPreview: 'external:hooks-preview',
  externalHooksInstall: 'external:hooks-install',
  // renderer -> main (invoke): remove Crew's entries (and nothing else).
  externalHooksUninstall: 'external:hooks-uninstall',
  // Claude Code sessions already running in the user's rooms' folders, found in their transcripts
  // (read-only).
  externalDiscovery: 'external:discovery',
  // renderer -> main (invoke): look for new chats right now (one read-only scan; resolves when it
  // is done)
  externalRefresh: 'external:refresh',
  foundProjects: 'sessions:found',
  folderSessions: 'sessions:list',
  previewSession: 'sessions:preview',
  helperTranscript: 'helpers:transcript',
  continueSession: 'sessions:continue',
  // renderer -> main (invoke): what Continue in Crew would do now (same conversation, or not yet).
  continueStatus: 'sessions:continue-status',
  // main -> renderer (event): the screen was locked (true) or unlocked (false).
  systemLockChanged: 'system:lock-changed',

  getAppInfo: 'app:info',
  /** renderer -> main (invoke): open the folder with the log files in the file manager */
  openLogsFolder: 'app:open-logs-folder',
  openDataFolder: 'app:open-data-folder',

  // renderer -> main (invoke): what the New agent form should know about a picked folder
  // (read-only)
  inspectProject: 'git:inspect-project',
  listWorktrees: 'worktrees:list',
  removeWorktree: 'worktrees:remove',
  worktreesChanged: 'worktrees:changed',
  // renderer -> main (invoke): an agent's restore points in its current folder, newest first.
  listSnapshots: 'snapshots:list',
  snapshotsChanged: 'snapshots:changed',
  previewRewind: 'snapshots:preview-rewind',
  rewind: 'snapshots:rewind',
  // renderer -> main (invoke): collisions waiting for the user, plus the "hand this file to"
  // choices
  listCollisions: 'collisions:list',
  collisionsChanged: 'collisions:changed',
  dismissCollision: 'collisions:dismiss',
  /** renderer -> main (invoke): stop one of the two agents (the existing Stop). Starts no turn. */
  pauseAgentForCollision: 'collisions:pause-agent',
  handFileTo: 'collisions:hand-file',

  /** renderer -> main (invoke): every guard rule (built-ins first) */
  listGuardRules: 'guard:list',
  saveGuardRule: 'guard:save',
  deleteGuardRule: 'guard:delete',
  // renderer -> main (invoke): switch a rule on or off.
  toggleGuardRule: 'guard:toggle',
  guardRulesChanged: 'guard:changed',
  recentGuardBlocks: 'guard:recent-blocks',

  listReviews: 'reviews:list',
  /** main -> renderer (event): the review items changed; carries every item. Goes to both windows. */
  reviewsChanged: 'reviews:changed',
  getReviewDiff: 'reviews:diff',
  acceptReview: 'reviews:accept',
  mergeWorktree: 'reviews:merge',
  sendBackReview: 'reviews:send-back',
  discardReview: 'reviews:discard',

  listTimeline: 'timeline:list',

  listOffTrack: 'offtrack:list',
  // main -> renderer: the list of off-track alerts changed (the whole list).
  offTrackChanged: 'offtrack:changed',
  // renderer -> main (invoke): the user dismissed one alert; it stays dismissed until its pattern
  // resets
  dismissOffTrack: 'offtrack:dismiss',

  listRuns: 'runs:list',
  getRun: 'runs:get',
  clearRunHistory: 'runs:clear',

  getGithub: 'github:get',
  githubChanged: 'github:changed',
  // renderer -> main (invoke): "Check again": gh --version, gh auth status, each project's origin.
  recheckGithub: 'github:recheck',
  // renderer -> main (invoke): issue intake on or off for one project (off by default). Starts no
  // turn.
  setGithubIntake: 'github:set-intake',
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
  // renderer -> main (invoke): the user dropped a card on a character. Starts exactly ONE turn.
  assignTask: 'tasks:assign',

  listRooms: 'rooms:list',
  /** main -> renderer (event): the rooms changed; carries the whole list */
  roomsChanged: 'rooms:changed',
  createProject: 'rooms:create-project',
  inspectProjectPath: 'rooms:inspect-path',
  /** renderer -> main (invoke): a room for a folder the user picked ("Open existing folder") */
  openFolderAsRoom: 'rooms:open-folder',
  renameRoom: 'rooms:rename',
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
  previewClaudeMd: 'claudemd:preview',
  /** The user confirmed the diff: write the Crew block of CLAUDE.md */
  writeClaudeMd: 'claudemd:write',
  focusAgentInOffice: 'office:focus-agent',
  selectAgent: 'office:select-agent',

  // ---- Calls (an agent rings you
  // renderer -> main (invoke): the user picked up a ringing call: the office comes forward and
  // shows its agent.
  answerCall: 'calls:answer',
  snoozeCall: 'calls:snooze',
  dismissCall: 'calls:dismiss',
  openCall: 'calls:open',
  callOpen: 'calls:open-panel',
  // DEV ONLY (registered only in an unpackaged run with CREW_CALLS_DEV=1): make an agent ring.
  devRingCall: 'dev:calls-ring',

  getWallet: 'home:get-wallet',
  getLedger: 'home:ledger',
  walletChanged: 'home:wallet',
  /** main -> renderer (event): new ledger rows (earnings and spending). Goes to both windows. */
  ledgerAppended: 'home:ledger-appended',
  listAchievements: 'home:achievements',
  getUpkeep: 'home:upkeep',
  /** renderer -> main (invoke) */
  getRank: 'home:rank',
  rankChanged: 'home:rank-changed',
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
  messageCount: number;
}

export type SendMessageResult = { ok: true; turnId: string } | { ok: false; error: string };

export type StageAttachmentItem = { path: string } | { name: string; data: Uint8Array };
export type StageAttachmentsResult =
  { ok: true; refs: AttachmentRef[] } | { ok: false; error: string };

/** What a confirmed broadcast did: one started turn per idle agent, busy agents left out */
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
  /** null = the CLI's default model */
  model?: string | null;
  effort?: EffortLevel | null;
  /** Only a profile this agent's engine offers (shared/engines.ts `profilesFor`) */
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
  /** The parsed `<id>.char.json`; the renderer validates it again with validateCharacterDef */
  def: unknown;
}

/** What the preload script exposes to renderers as `window.crew` */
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
  /** Take what stands in a slot out (free; it goes back to storage) */
  remove(input: RemoveInput): Promise<RoomStyleResult>;
  move(input: MoveInput): Promise<RoomStyleResult>;
  turn(input: TurnInput): Promise<RoomStyleResult>;
  restore(input: RestoreInput): Promise<RoomStyleResult>;
  setOption(input: OptionInput): Promise<RoomStyleResult>;
}

export interface CrewApi {
  getState(): Promise<AppState>;
  onStateChanged(listener: (state: AppState) => void): () => void;
  toggleDeskMode(): Promise<void>;
  setOverlayInteractive(interactive: boolean): void;
  // Move a global shortcut to another combination (null: the default).
  rebindHotkey(
    id: HotkeyId,
    accelerator: string | null,
  ): Promise<{ ok: true } | { ok: false; error: string }>;
  retryHotkeys(): Promise<void>;
  focusOffice(): void;
  setOverlayFocus(open: boolean): Promise<void>;
  // Overlay only: the cursor relative to this overlay window, with the OS idle time (null: another
  // display)
  onOverlayCursor(listener: (cursor: OverlayCursor | null) => void): () => void;
  onOverlayForeground(listener: (rect: Rect | null) => void): () => void;
  /** Overlay only: hide the buddies for an hour or until tomorrow morning */
  hideBuddies(mode: HideMode): void;
  /** Office window only: reload the page (a switch between the Crew and Professional interfaces) */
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
    /** How it was chosen: 'user' (a pick in the picker, the default) or 'random' (the draw) */
    source?: CharacterSource,
  ): Promise<SimpleResult>;
  // Custom characters (src/shared/customCharacter/)
  // The open-file dialog for "Add character..." (null when cancelled).
  pickCharacterFile(): Promise<PickedModelFile | null>;
  importCharacter(path: string): Promise<ImportResult>;
  updateCustomCharacter(id: string, patch: CustomPatch): Promise<CustomEditResult>;
  // Replace a custom character's model with the same one with smaller textures.
  replaceCharacterModel(id: string, model: Uint8Array): Promise<CustomEditResult>;
  removeCustomCharacter(id: string): Promise<RemoveCustomResult>;
  revealCharactersFolder(): Promise<void>;
  /** Fires when a custom character was added, edited or removed (in any window) */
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
  /** The user confirmed "up to N agent turns" */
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
  // The dry run: path, worst-case turns, rendered instructions, Check commands and gates.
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

  // Template narration lines (both windows get them; only the office window speaks).
  onNarration(listener: (message: NarrationMessage) => void): () => void;
  onOwnerAction(listener: OwnerActionListener): () => void;
  getVoiceStatus(): Promise<VoiceSetupStatus>;
  onVoiceStatusChanged(listener: (status: VoiceSetupStatus) => void): () => void;
  /** Starts the download of the pinned whisper.cpp files. Only call this from the Download button. */
  downloadVoiceFiles(): Promise<SimpleResult>;
  cancelVoiceDownload(): Promise<SimpleResult>;
  removeVoiceFiles(): Promise<SimpleResult>;
  transcribeVoice(wav: Uint8Array): Promise<TranscribeResult>;
  broadcastMessage(agentIds: string[], text: string): Promise<BroadcastResult>;
  // Fires when the OS screen is locked (true) or unlocked (false).
  onSystemLockChanged(listener: (locked: boolean) => void): () => void;

  // Is this folder a git project, and where would an isolated copy for `agentName` go? Creates
  // nothing.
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
  handFileTo(collisionId: string, agentId: string): Promise<SimpleResult>;

  listGuardRules(): Promise<GuardRule[]>;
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
  discardReview(reviewId: string): Promise<ReviewActionResult>;

  // The timeline lines main kept (last 500 or 7 days), newest first: what a reloaded window shows
  // again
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
  // Pick up a ringing call: the office comes forward and shows the agent (its chat has the card or
  // the error).
  answerCall(callId: string): Promise<SimpleResult>;
  snoozeCall(callId: string): Promise<SimpleResult>;
  dismissCall(callId: string): Promise<SimpleResult>;
  openCall(agentId: string): Promise<void>;
  // the office should open the call panel for this agent (sent after openCall).
  onCallOpen(listener: (agentId: string) => void): () => void;
  devRingCall(agentId: string, category: CallCategory): Promise<SimpleResult>;

  focusAgentInOffice(agentId: string): Promise<void>;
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
  externalRefresh(): Promise<void>;
  foundProjects(): Promise<FoundResult>;
  // A project's past and present sessions, every engine, newest first. Read-only.
  folderSessions(folder: string): Promise<FolderSessions>;
  // The end of one session's conversation (null when it is gone). Read-only.
  previewSession(ref: SessionRef): Promise<SessionPreview | null>;
  helperTranscript(agentId: string, helperId: string): Promise<HelperTranscript>;
  continueSession(input: { ref: SessionRef; fork?: boolean }): Promise<ContinueSessionResult>;
  continueStatus(ref: SessionRef): Promise<ContinueStatus>;

  getAppInfo(): Promise<AppInfo>;
  openLogsFolder(): Promise<SimpleResult>;
  /** Opens Crew's data folder in the file manager. Local files only; nothing is uploaded. */
  openDataFolder(): Promise<SimpleResult>;

  quickStart: QuickStartApi;
  // ---- Room panel: levels, decor and the office shop.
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
}
