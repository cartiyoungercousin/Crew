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

export interface WorkflowNotice {
  runId: string;
  workflowName: string;
  stepName: string;
  channel: 'buddy' | 'call' | 'sound' | 'os';
  text: string;
}

export const IPC = {
  /** renderer -> main (invoke): returns the current AppState */
  getState: 'state:get',
  stateChanged: 'state:changed',
  toggleDeskMode: 'desk:toggle',
  setOverlayInteractive: 'overlay:set-interactive',
  focusOffice: 'office:focus',
  setOverlayFocus: 'overlay:focus',
  overlayCursor: 'overlay:cursor',
  overlayForeground: 'overlay:foreground',
  hideBuddies: 'overlay:hide',
  reloadWindow: 'window:reload',
  /** status strip -> main (send) */
  stripResize: 'strip:resize',
  setFocusMode: 'focus:set',
  rebindHotkey: 'hotkeys:rebind',
  retryHotkeys: 'hotkeys:retry',

  /** renderer -> main (invoke): snapshot of every agent's state */
  listAgents: 'agents:list',
  agentEvent: 'agents:event',
  sendMessage: 'agents:send',
  stageAttachments: 'agents:stage-attachments',
  // renderer -> main (invoke): the user answered an approval card. Does not start a turn.
  answerApproval: 'agents:approve',
  stopAgent: 'agents:stop',
  handoffTerminal: 'handoff:terminal',
  /** renderer -> main (invoke): "Open in Claude app" (behind HANDOFF_DESKTOP_ENABLED) */
  handoffClaudeApp: 'handoff:claude-app',
  handoffTakeBack: 'handoff:take-back',
  handoffMakeCopy: 'handoff:make-copy',

  getCliStatus: 'cli:status',
  recheckCli: 'cli:recheck',
  /** renderer -> main (invoke): change an agent's engine / model / permissions / workspace */
  updateAgent: 'agents:update',
  moveAgentToRoom: 'agents:move-to-room',
  agentUpdated: 'agents:updated',
  /** renderer -> main (invoke): show a folder dialog and return the chosen path (or null) */
  pickWorkspaceFolder: 'workspace:pick',
  // renderer -> main (invoke): forget the agent's CLI session so the next message starts fresh.
  newSession: 'agents:new-session',

  createAgent: 'agents:create',
  removeAgent: 'agents:remove',
  agentsChanged: 'agents:changed',
  getMessages: 'agents:messages',
  /** renderer -> main (invoke): the folder a new agent would get by default, for the New agent form */
  defaultWorkspace: 'agents:default-workspace',

  listAlwaysAllow: 'approvals:list-always',
  /** renderer -> main (invoke): remove one stored "always allow" key for an agent's workspace */
  revokeAlwaysAllow: 'approvals:revoke-always',

  pickVrmFile: 'vrm:pick',
  getSavedVrm: 'vrm:get-saved',
  saveVrmChoice: 'vrm:save-choice',
  listUserCharacters: 'characters:list-user',
  setAgentCharacter: 'characters:set',
  pickCharacterFile: 'characters:pick-import',
  importCharacter: 'characters:import',
  /** renderer -> main (invoke): edit a custom character (name, height, facing, swap, credit) */
  updateCustomCharacter: 'characters:update-custom',
  // renderer -> main (invoke): swap a custom character's model for the same one with smaller
  // textures
  replaceCharacterModel: 'characters:replace-model',
  removeCustomCharacter: 'characters:remove-custom',
  revealCharactersFolder: 'characters:reveal',
  // main -> renderers: a custom character was added, edited or removed (rescan the roster).
  charactersChanged: 'characters:changed',

  startHandoff: 'handoffs:start',
  // renderer -> main (invoke): the user cancelled a queued / in-flight handoff (its ticket is
  // discarded)
  cancelHandoff: 'handoffs:cancel',
  handoffArrived: 'handoffs:arrived',
  listHandoffs: 'handoffs:list',
  /** main -> renderer (event): the handoff list changed; carries every active and recent handoff */
  handoffsChanged: 'handoffs:changed',

  listWorkflows: 'workflows:list',
  saveWorkflow: 'workflows:save',
  renameWorkflow: 'workflows:rename',
  duplicateWorkflow: 'workflows:duplicate',
  deleteWorkflow: 'workflows:delete',
  workflowsChanged: 'workflows:changed',
  // renderer -> main (invoke): active and recent workflow runs.
  listWorkflowRuns: 'workflow-runs:list',
  startWorkflow: 'workflow-runs:start',
  pauseWorkflowRun: 'workflow-runs:pause',
  resumeWorkflowRun: 'workflow-runs:resume',
  stopWorkflowRun: 'workflow-runs:stop',
  retryWorkflowStep: 'workflow-runs:retry',
  // renderer -> main (invoke): "Edit instruction and retry": like Retry, with the user's text for
  // this attempt.
  editRetryWorkflowStep: 'workflow-runs:edit-retry',
  skipWorkflowStep: 'workflow-runs:skip',
  decideWorkflowGate: 'workflow-runs:gate',
  topUpWorkflowRun: 'workflow-runs:top-up',
  previewWorkflow: 'workflows:preview',
  installWorkflowTemplate: 'workflows:install-template',
  // renderer -> main (invoke): persisted run history, filtered.
  listWorkflowHistory: 'workflow-history:list',
  getWorkflowReplay: 'workflow-history:replay',
  getArmSheet: 'arming:sheet',
  armWorkflow: 'arming:arm',
  disarmWorkflow: 'arming:disarm',
  pauseAllWorkflows: 'arming:pause-all',
  // renderer -> main (invoke): "Re-arm N workflows?" and resume after Pause all.
  rearmAllWorkflows: 'arming:rearm-all',
  stopAllWorkflows: 'arming:stop-all',
  getAutomationStatus: 'arming:status',
  automationChanged: 'arming:changed',
  workflowNotice: 'workflow-runs:notice',
  // main -> renderer (event): the run list changed; carries every active and recent run.
  workflowRunsChanged: 'workflow-runs:changed',
  /** renderer -> main (invoke): every user setting, defaults filled in */
  getSettings: 'settings:get',
  setSetting: 'settings:set',
  // main -> renderer (event): a setting changed; carries every setting. Goes to both windows.
  settingsChanged: 'settings:changed',

  narration: 'narration:line',
  getVoiceStatus: 'voice:status',
  voiceStatusChanged: 'voice:status-changed',
  /** renderer -> main (invoke): the user clicked Download. The only way anything is downloaded. */
  downloadVoiceFiles: 'voice:download',
  cancelVoiceDownload: 'voice:cancel-download',
  removeVoiceFiles: 'voice:remove',
  transcribeVoice: 'voice:transcribe',
  broadcastMessage: 'agents:broadcast',
  /** renderer -> main (invoke): is Crew's hook installed in Claude Code's settings.json? */
  externalHooksStatus: 'external:hooks-status',
  externalHooksPreview: 'external:hooks-preview',
  externalHooksInstall: 'external:hooks-install',
  externalHooksUninstall: 'external:hooks-uninstall',
  externalDiscovery: 'external:discovery',
  externalRefresh: 'external:refresh',
  // renderer -> main (invoke)
  foundProjects: 'sessions:found',
  // renderer -> main (invoke): every session that ran in one folder (read-only).
  folderSessions: 'sessions:list',
  previewSession: 'sessions:preview',
  helperTranscript: 'helpers:transcript',
  /** renderer -> main (invoke): make an agent bound to a past session */
  continueSession: 'sessions:continue',
  continueStatus: 'sessions:continue-status',
  systemLockChanged: 'system:lock-changed',

  getAppInfo: 'app:info',
  openLogsFolder: 'app:open-logs-folder',
  openDataFolder: 'app:open-data-folder',

  inspectProject: 'git:inspect-project',
  listWorktrees: 'worktrees:list',
  removeWorktree: 'worktrees:remove',
  /** main -> renderer (event): a repository's worktrees changed. Goes to both windows. */
  worktreesChanged: 'worktrees:changed',
  listSnapshots: 'snapshots:list',
  snapshotsChanged: 'snapshots:changed',
  /** renderer -> main (invoke): which files a rewind would change, delete and restore. Read-only. */
  previewRewind: 'snapshots:preview-rewind',
  rewind: 'snapshots:rewind',
  listCollisions: 'collisions:list',
  /** main -> renderer (event): the collision state changed. Goes to both windows. */
  collisionsChanged: 'collisions:changed',
  dismissCollision: 'collisions:dismiss',
  pauseAgentForCollision: 'collisions:pause-agent',
  // renderer -> main (invoke): record that one agent owns the file. Starts no turn, tells nobody.
  handFileTo: 'collisions:hand-file',

  listGuardRules: 'guard:list',
  // renderer -> main (invoke): create (no id) or edit a rule. A rule can only block or ask; never
  // allow.
  saveGuardRule: 'guard:save',
  deleteGuardRule: 'guard:delete',
  /** renderer -> main (invoke): switch a rule on or off */
  toggleGuardRule: 'guard:toggle',
  guardRulesChanged: 'guard:changed',
  recentGuardBlocks: 'guard:recent-blocks',

  listReviews: 'reviews:list',
  reviewsChanged: 'reviews:changed',
  // renderer -> main (invoke): the unified diff of what a turn changed (read-only, size-capped).
  getReviewDiff: 'reviews:diff',
  acceptReview: 'reviews:accept',
  mergeWorktree: 'reviews:merge',
  // renderer -> main (invoke): "changes requested", exactly ONE new turn (the click mints one
  // ticket).
  sendBackReview: 'reviews:send-back',
  /** renderer -> main (invoke): throw the turn's changes away = confirmed rewind */
  discardReview: 'reviews:discard',

  // renderer -> main (invoke): the monitor timeline main remembered (newest first). Read only.
  listTimeline: 'timeline:list',

  listOffTrack: 'offtrack:list',
  offTrackChanged: 'offtrack:changed',
  dismissOffTrack: 'offtrack:dismiss',

  listRuns: 'runs:list',
  // renderer -> main (invoke): one turn's recorded steps (the live record while it runs). Read
  // only.
  getRun: 'runs:get',
  // renderer -> main (invoke): the user cleared the run history. Turns being recorded keep going.
  clearRunHistory: 'runs:clear',

  getGithub: 'github:get',
  /** main -> renderer (event): that state changed. Goes to both windows. */
  githubChanged: 'github:changed',
  recheckGithub: 'github:recheck',
  setGithubIntake: 'github:set-intake',
  refreshGithubIssues: 'github:refresh',
  openGithubPage: 'github:open',
  previewPullRequest: 'github:pr-preview',
  // renderer -> main (invoke): push the branch and open the pull request. Only from the confirm
  // button.
  createPullRequest: 'github:pr-create',

  listTasks: 'tasks:list',
  tasksChanged: 'tasks:changed',
  createTask: 'tasks:create',
  updateTask: 'tasks:update',
  deleteTask: 'tasks:delete',
  assignTask: 'tasks:assign',

  listRooms: 'rooms:list',
  // main -> renderer (event): the rooms changed; carries the whole list.
  roomsChanged: 'rooms:changed',
  createProject: 'rooms:create-project',
  inspectProjectPath: 'rooms:inspect-path',
  // renderer -> main (invoke): a room for a folder the user picked ("Open existing folder").
  openFolderAsRoom: 'rooms:open-folder',
  renameRoom: 'rooms:rename',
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
  // The user confirmed the diff: write the Crew block of CLAUDE.md.
  writeClaudeMd: 'claudemd:write',
  focusAgentInOffice: 'office:focus-agent',
  selectAgent: 'office:select-agent',

  // ---- Calls (an agent rings you
  answerCall: 'calls:answer',
  // renderer -> main (invoke): quiet for 15 minutes for this agent and category.
  snoozeCall: 'calls:snooze',
  dismissCall: 'calls:dismiss',
  openCall: 'calls:open',
  /** main -> renderer (event, office only): open the call panel for this agent */
  callOpen: 'calls:open-panel',
  devRingCall: 'dev:calls-ring',

  getWallet: 'home:get-wallet',
  getLedger: 'home:ledger',
  walletChanged: 'home:wallet',
  ledgerAppended: 'home:ledger-appended',
  listAchievements: 'home:achievements',
  getUpkeep: 'home:upkeep',
  // renderer -> main (invoke)
  getRank: 'home:rank',
  rankChanged: 'home:rank-changed',
} as const;

/** what the folder dialog is for (only its title differs) */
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
      /** Selected agents that were busy: nothing was sent to them */
      skippedBusy: string[];
      failed: { agentId: string; error: string }[];
    }
  | { ok: false; error: string };

export interface AgentSettingsPatch {
  name?: string;
  role?: string;
  color?: string;
  adapter?: AdapterKind;
  model?: string | null;
  // null = the engine's default effort. Only a level this agent's engine takes.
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
  buyDecor(input: BuyDecorInput): Promise<RoomStyleResult>;
  place(input: PlaceInput): Promise<RoomStyleResult>;
  remove(input: RemoveInput): Promise<RoomStyleResult>;
  move(input: MoveInput): Promise<RoomStyleResult>;
  turn(input: TurnInput): Promise<RoomStyleResult>;
  // Put the room back as it was (undo; free, and refused when the room changed in between).
  restore(input: RestoreInput): Promise<RoomStyleResult>;
  // The window view or the lighting mood (free once the level opens it).
  setOption(input: OptionInput): Promise<RoomStyleResult>;
}

export interface CrewApi {
  getState(): Promise<AppState>;
  onStateChanged(listener: (state: AppState) => void): () => void;
  toggleDeskMode(): Promise<void>;
  setOverlayInteractive(interactive: boolean): void;
  /** Move a global shortcut to another combination (null: the default) */
  rebindHotkey(
    id: HotkeyId,
    accelerator: string | null,
  ): Promise<{ ok: true } | { ok: false; error: string }>;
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
  handoffTerminal(agentId: string): Promise<HandoffResult>;
  /** Open this agent's session in the Claude app (only offered when HANDOFF_DESKTOP_ENABLED) */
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
  pickCharacterFile(): Promise<PickedModelFile | null>;
  importCharacter(path: string): Promise<ImportResult>;
  // Edit a custom character: name, height (`scale`), facing (`turn`), swapSides, credit.
  updateCustomCharacter(id: string, patch: CustomPatch): Promise<CustomEditResult>;
  // Replace a custom character's model with the same one with smaller textures.
  replaceCharacterModel(id: string, model: Uint8Array): Promise<CustomEditResult>;
  removeCustomCharacter(id: string): Promise<RemoveCustomResult>;
  // show the characters folder in the file manager.
  revealCharactersFolder(): Promise<void>;
  onCharactersChanged(listener: () => void): () => void;

  // The user confirmed in the modal. Resolves once the handoff is created (the turn starts on
  // arrival).
  startHandoff(input: StartHandoffInput): Promise<StartHandoffResult>;
  cancelHandoff(handoffId: string): Promise<SimpleResult>;
  // The office finished the run animation for this handoff.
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
  // the user confirmed "up to N agent turns".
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
  transcribeVoice(wav: Uint8Array): Promise<TranscribeResult>;
  broadcastMessage(agentIds: string[], text: string): Promise<BroadcastResult>;
  // Fires when the OS screen is locked (true) or unlocked (false).
  onSystemLockChanged(listener: (locked: boolean) => void): () => void;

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
  // Stops the agent (nothing can resume it except the user sending a message).
  pauseAgentForCollision(collisionId: string, agentId: string): Promise<SimpleResult>;
  handFileTo(collisionId: string, agentId: string): Promise<SimpleResult>;

  listGuardRules(): Promise<GuardRule[]>;
  saveGuardRule(input: GuardRuleInput): Promise<SaveGuardRuleResult>;
  /** Built-in rules cannot be deleted (the result says so); switch them off instead */
  deleteGuardRule(ruleId: string): Promise<SimpleResult>;
  toggleGuardRule(ruleId: string, enabled: boolean): Promise<SaveGuardRuleResult>;
  onGuardRulesChanged(listener: (rules: GuardRule[]) => void): () => void;
  // The newest `limit` blocks (a tool request or a turn the guard stopped), newest first.
  recentGuardBlocks(limit?: number): Promise<GuardBlock[]>;

  listReviews(): Promise<ReviewItem[]>;
  onReviewsChanged(listener: (reviews: ReviewItem[]) => void): () => void;
  getReviewDiff(reviewId: string): Promise<ReviewDiffResult>;
  acceptReview(request: AcceptReviewRequest): Promise<ReviewActionResult>;
  /** Call this ONLY from the confirm button of a dialog that names the branch and where it merges */
  mergeWorktree(reviewId: string, message?: string): Promise<MergeWorktreeResult>;
  // Starts exactly one turn on the agent: "Changes requested: <note>".
  sendBackReview(reviewId: string, note: string): Promise<ReviewActionResult>;
  discardReview(reviewId: string): Promise<ReviewActionResult>;

  listTimeline(): Promise<TimelineEntry[]>;

  listOffTrack(): Promise<OffTrackAlert[]>;
  onOffTrackChanged(listener: (alerts: OffTrackAlert[]) => void): () => void;
  dismissOffTrack(alertId: string): Promise<boolean>;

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
  createPullRequest(request: CreatePrRequest): Promise<CreatePrResult>;

  listTasks(): Promise<Task[]>;
  onTasksChanged(listener: (tasks: Task[]) => void): () => void;
  createTask(input: CreateTaskInput): Promise<TaskResult>;
  updateTask(taskId: string, patch: UpdateTaskPatch): Promise<TaskResult>;
  deleteTask(taskId: string): Promise<SimpleResult>;
  /** Drop a card on a character: starts exactly one turn with the card's text */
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
  // The office should open the call panel for this agent (sent after openCall).
  onCallOpen(listener: (agentId: string) => void): () => void;
  devRingCall(agentId: string, category: CallCategory): Promise<SimpleResult>;

  // Bring the office window forward, focus it and select the agent. Nothing else.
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
  /** `fingerprint` comes from the preview the user just confirmed. Backs the file up first. */
  externalHooksInstall(fingerprint: string): Promise<ExternalHooksResult>;
  externalHooksUninstall(): Promise<ExternalHooksResult>;
  externalDiscovery(): Promise<ExternalDiscoverySummary>;
  externalRefresh(): Promise<void>;
  /** "Found on this computer": the folders with recent Claude Code, Codex or Gemini sessions */
  foundProjects(): Promise<FoundResult>;
  // A project's past and present sessions, every engine, newest first. Read-only.
  folderSessions(folder: string): Promise<FolderSessions>;
  previewSession(ref: SessionRef): Promise<SessionPreview | null>;
  helperTranscript(agentId: string, helperId: string): Promise<HelperTranscript>;
  // Make (or find) an agent bound to a past session.
  continueSession(input: { ref: SessionRef; fork?: boolean }): Promise<ContinueSessionResult>;
  continueStatus(ref: SessionRef): Promise<ContinueStatus>;

  getAppInfo(): Promise<AppInfo>;
  openLogsFolder(): Promise<SimpleResult>;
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
  // ---- Deliverable requests
  deliverableRequests: DeliverableRequestsApi;
}
