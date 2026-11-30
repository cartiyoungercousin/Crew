// Preload runs in an isolated context and is the ONLY bridge between the page and Electron.

import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import { IPC, type AgentEventMessage, type CrewApi } from '@shared/ipc';
import { FEEDBACK_IPC } from '@shared/feedback';
import { MUSIC_IPC, type MusicLibraryView } from '@shared/music/types';
import { QS_IPC, type QuickChatModeMessage } from '@shared/quickStart';
import { ROOM_STYLE_IPC, type RoomStyleView } from '@shared/roomStyle/ipc';
import { WRAPPED_IPC } from '@shared/wrapped/ipc';
import { MODULES_IPC } from '@shared/dashModules/ipc';
import { QUEUE_IPC } from '@shared/queue/ipc';
import type { QueueSnapshot } from '@shared/queue/types';
import { HISTORY_EXPORT_IPC } from '@shared/historyExport/ipc';
import { DELIVERABLES_IPC } from '@shared/deliverables/ipc';
import { DELIVERABLE_REQUESTS_IPC } from '@shared/deliverableRequests/ipc';
import type { RequestList } from '@shared/deliverableRequests/types';
import type { DeliverableItem, DeliverableList } from '@shared/deliverables/types';
import type { QuickReply } from '@shared/quickChat';
import type { AgentState } from '@shared/agent';
import type { AppState } from '@shared/state';
import type { Handoff } from '@shared/handoff';
import type { Workflow, WorkflowRunView } from '@shared/workflow';
import type { AutomationStatus } from '@shared/workflowArming';
import type { WorkflowNotice } from '@shared/ipc';
import type { SettingsValues } from '@shared/settings';
import type { NarrationMessage } from '@shared/narration';
import type { VoiceSetupStatus } from '@shared/voice';
import type { HideMode, OverlayCursor, Rect } from '@shared/overlay';
import type { SnapshotsChanged, WorktreesChanged } from '@shared/git';
import type { CollisionState } from '@shared/collisions';
import type { GuardRule } from '@shared/guard';
import type { ReviewItem } from '@shared/review';
import type { OffTrackAlert } from '@shared/offTrack';
import type { GithubState } from '@shared/github';
import type { Task } from '@shared/tasks';
import type { Room } from '@shared/rooms';
import type { AgentTemplate } from '@shared/agentTemplates';
import type { NotesChange } from '@shared/ipc';
import { createOwnerTap } from './ownerTap';

const ownerTap = createOwnerTap();
import type { LedgerEntry } from '@shared/home/economy';
import type { HomeView, RankInfo, WalletChange } from '@shared/home/ipc';

const api: CrewApi = {
  onOwnerAction: (listener) => ownerTap.subscribe(listener),
  getState: () => ipcRenderer.invoke(IPC.getState),

  onStateChanged: (listener) => {
    if (ipcRenderer.listenerCount(IPC.stateChanged) >= 10) ipcRenderer.setMaxListeners(50);
    const handler = (_event: IpcRendererEvent, state: AppState) => listener(state);
    ipcRenderer.on(IPC.stateChanged, handler);
    return () => ipcRenderer.removeListener(IPC.stateChanged, handler);
  },

  toggleDeskMode: () => ipcRenderer.invoke(IPC.toggleDeskMode),
  setOverlayInteractive: (interactive) => ipcRenderer.send(IPC.setOverlayInteractive, interactive),
  focusOffice: () => ipcRenderer.send(IPC.focusOffice),
  setOverlayFocus: (open) => ipcRenderer.invoke(IPC.setOverlayFocus, open),
  onOverlayCursor: (listener) => {
    const handler = (_event: IpcRendererEvent, cursor: OverlayCursor | null) => listener(cursor);
    ipcRenderer.on(IPC.overlayCursor, handler);
    return () => ipcRenderer.removeListener(IPC.overlayCursor, handler);
  },
  onOverlayForeground: (listener) => {
    const handler = (_event: IpcRendererEvent, rect: Rect | null) => listener(rect);
    ipcRenderer.on(IPC.overlayForeground, handler);
    return () => ipcRenderer.removeListener(IPC.overlayForeground, handler);
  },
  hideBuddies: (mode: HideMode) => ipcRenderer.send(IPC.hideBuddies, mode),
  reloadWindow: () => ipcRenderer.invoke(IPC.reloadWindow),
  stripResize: (height) => ipcRenderer.send(IPC.stripResize, height),
  setFocusMode: (on) => ipcRenderer.invoke(IPC.setFocusMode, on),
  rebindHotkey: (id, accelerator) => ipcRenderer.invoke(IPC.rebindHotkey, id, accelerator),
  retryHotkeys: () => ipcRenderer.invoke(IPC.retryHotkeys),

  // ---- Agents ----
  listAgents: () => ipcRenderer.invoke(IPC.listAgents),

  onAgentEvent: (listener) => {
    const handler = (_event: IpcRendererEvent, message: AgentEventMessage) => listener(message);
    ipcRenderer.on(IPC.agentEvent, handler);
    return () => ipcRenderer.removeListener(IPC.agentEvent, handler);
  },

  sendMessage: (agentId, text) => ipcRenderer.invoke(IPC.sendMessage, agentId, text),
  stageAttachments: (agentId, items) => ipcRenderer.invoke(IPC.stageAttachments, agentId, items),
  answerApproval: (agentId, requestId, decision) =>
    ipcRenderer.invoke(IPC.answerApproval, agentId, requestId, decision),
  stopAgent: (agentId) => ipcRenderer.invoke(IPC.stopAgent, agentId),
  handoffTerminal: (agentId) => ipcRenderer.invoke(IPC.handoffTerminal, agentId),
  handoffClaudeApp: (agentId) => ipcRenderer.invoke(IPC.handoffClaudeApp, agentId),
  handoffTakeBack: (agentId) => ipcRenderer.invoke(IPC.handoffTakeBack, agentId),
  handoffMakeCopy: (agentId) => ipcRenderer.invoke(IPC.handoffMakeCopy, agentId),

  // ---- Real agent ----
  getCliStatus: () => ipcRenderer.invoke(IPC.getCliStatus),
  recheckCli: () => ipcRenderer.invoke(IPC.recheckCli),
  updateAgent: (agentId, patch) => ipcRenderer.invoke(IPC.updateAgent, agentId, patch),
  moveAgentToRoom: (agentId, roomId, options) =>
    ipcRenderer.invoke(IPC.moveAgentToRoom, agentId, roomId, options),
  onAgentUpdated: (listener) => {
    const handler = (_event: IpcRendererEvent, agent: AgentState) => listener(agent);
    ipcRenderer.on(IPC.agentUpdated, handler);
    return () => ipcRenderer.removeListener(IPC.agentUpdated, handler);
  },
  pickWorkspaceFolder: () => ipcRenderer.invoke(IPC.pickWorkspaceFolder),
  newSession: (agentId) => ipcRenderer.invoke(IPC.newSession, agentId),

  // ---- Multiple agents ----
  createAgent: (input) => ipcRenderer.invoke(IPC.createAgent, input),
  removeAgent: (agentId) => ipcRenderer.invoke(IPC.removeAgent, agentId),
  toggleDoneWatch: (agentId) => ipcRenderer.invoke(IPC.toggleDoneWatch, agentId),
  openAgentFolder: (agentId) => ipcRenderer.invoke(IPC.openAgentFolder, agentId),
  onAgentsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, agents: AgentState[]) => listener(agents);
    ipcRenderer.on(IPC.agentsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.agentsChanged, handler);
  },
  getMessages: (agentId) => ipcRenderer.invoke(IPC.getMessages, agentId),
  defaultWorkspace: (adapter, name) => ipcRenderer.invoke(IPC.defaultWorkspace, adapter, name),

  // ---- Approvals ----
  listAlwaysAllow: (agentId) => ipcRenderer.invoke(IPC.listAlwaysAllow, agentId),
  revokeAlwaysAllow: (agentId, key) => ipcRenderer.invoke(IPC.revokeAlwaysAllow, agentId, key),

  // ---- Characters ----
  pickVrmFile: () => ipcRenderer.invoke(IPC.pickVrmFile),
  getSavedVrm: (agentId) => ipcRenderer.invoke(IPC.getSavedVrm, agentId),
  saveVrmChoice: (agentId, path) => ipcRenderer.invoke(IPC.saveVrmChoice, agentId, path),
  listUserCharacters: () => ipcRenderer.invoke(IPC.listUserCharacters),
  setAgentCharacter: (agentId, characterId, source) =>
    ipcRenderer.invoke(IPC.setAgentCharacter, agentId, characterId, source),
  pickCharacterFile: () => ipcRenderer.invoke(IPC.pickCharacterFile),
  importCharacter: (path) => ipcRenderer.invoke(IPC.importCharacter, path),
  updateCustomCharacter: (id, patch) => ipcRenderer.invoke(IPC.updateCustomCharacter, id, patch),
  replaceCharacterModel: (id, model) => ipcRenderer.invoke(IPC.replaceCharacterModel, id, model),
  removeCustomCharacter: (id) => ipcRenderer.invoke(IPC.removeCustomCharacter, id),
  revealCharactersFolder: () => ipcRenderer.invoke(IPC.revealCharactersFolder),
  onCharactersChanged: (listener) => {
    const handler = () => listener();
    ipcRenderer.on(IPC.charactersChanged, handler);
    return () => ipcRenderer.removeListener(IPC.charactersChanged, handler);
  },

  // ---- Handoffs ----
  startHandoff: (input) => ipcRenderer.invoke(IPC.startHandoff, input),
  cancelHandoff: (handoffId) => ipcRenderer.invoke(IPC.cancelHandoff, handoffId),
  handoffArrived: (handoffId) => ipcRenderer.invoke(IPC.handoffArrived, handoffId),
  listHandoffs: () => ipcRenderer.invoke(IPC.listHandoffs),
  onHandoffsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, handoffs: Handoff[]) => listener(handoffs);
    ipcRenderer.on(IPC.handoffsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.handoffsChanged, handler);
  },
  // ---- Settings ----
  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  setSetting: (key, value) => ipcRenderer.invoke(IPC.setSetting, key, value),
  onSettingsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, settings: SettingsValues) => listener(settings);
    ipcRenderer.on(IPC.settingsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.settingsChanged, handler);
  },
  // ---- Narration and voice ----
  onNarration: (listener) => {
    const handler = (_event: IpcRendererEvent, message: NarrationMessage) => listener(message);
    ipcRenderer.on(IPC.narration, handler);
    return () => ipcRenderer.removeListener(IPC.narration, handler);
  },
  getVoiceStatus: () => ipcRenderer.invoke(IPC.getVoiceStatus),
  onVoiceStatusChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, status: VoiceSetupStatus) => listener(status);
    ipcRenderer.on(IPC.voiceStatusChanged, handler);
    return () => ipcRenderer.removeListener(IPC.voiceStatusChanged, handler);
  },
  downloadVoiceFiles: () => ipcRenderer.invoke(IPC.downloadVoiceFiles),
  cancelVoiceDownload: () => ipcRenderer.invoke(IPC.cancelVoiceDownload),
  removeVoiceFiles: () => ipcRenderer.invoke(IPC.removeVoiceFiles),
  transcribeVoice: (wav) => ipcRenderer.invoke(IPC.transcribeVoice, wav),
  broadcastMessage: (agentIds, text) => ipcRenderer.invoke(IPC.broadcastMessage, agentIds, text),
  externalHooksStatus: () => ipcRenderer.invoke(IPC.externalHooksStatus),
  externalHooksPreview: () => ipcRenderer.invoke(IPC.externalHooksPreview),
  externalHooksInstall: (fingerprint) => ipcRenderer.invoke(IPC.externalHooksInstall, fingerprint),
  externalHooksUninstall: () => ipcRenderer.invoke(IPC.externalHooksUninstall),
  externalDiscovery: () => ipcRenderer.invoke(IPC.externalDiscovery),
  externalRefresh: () => ipcRenderer.invoke(IPC.externalRefresh),
  foundProjects: () => ipcRenderer.invoke(IPC.foundProjects),
  folderSessions: (folder) => ipcRenderer.invoke(IPC.folderSessions, folder),
  previewSession: (ref) => ipcRenderer.invoke(IPC.previewSession, ref),
  helperTranscript: (agentId, helperId) =>
    ipcRenderer.invoke(IPC.helperTranscript, agentId, helperId),
  continueSession: (input) => ipcRenderer.invoke(IPC.continueSession, input),
  continueStatus: (ref) => ipcRenderer.invoke(IPC.continueStatus, ref),
  getAppInfo: () => ipcRenderer.invoke(IPC.getAppInfo),
  openLogsFolder: () => ipcRenderer.invoke(IPC.openLogsFolder),
  lookForNewerVersion: () => ipcRenderer.invoke(IPC.lookForNewerVersion),
  openDownloadPage: () => ipcRenderer.invoke(IPC.openDownloadPage),
  openDonatePage: () => ipcRenderer.invoke(IPC.openDonatePage),
  openDataFolder: () => ipcRenderer.invoke(IPC.openDataFolder),
  getStorageUsage: () => ipcRenderer.invoke(IPC.getStorageUsage),
  cleanUpStorage: () => ipcRenderer.invoke(IPC.cleanUpStorage),
  openStorageFolder: (which) => ipcRenderer.invoke(IPC.openStorageFolder, which),
  onSystemLockChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, locked: boolean) => listener(locked);
    ipcRenderer.on(IPC.systemLockChanged, handler);
    return () => ipcRenderer.removeListener(IPC.systemLockChanged, handler);
  },
  // ---- Workspaces, snapshots and collisions ----
  inspectProject: (path, agentName) => ipcRenderer.invoke(IPC.inspectProject, path, agentName),
  listWorktrees: (repoPath) => ipcRenderer.invoke(IPC.listWorktrees, repoPath),
  removeWorktree: (request) => ipcRenderer.invoke(IPC.removeWorktree, request),
  onWorktreesChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, change: WorktreesChanged) => listener(change);
    ipcRenderer.on(IPC.worktreesChanged, handler);
    return () => ipcRenderer.removeListener(IPC.worktreesChanged, handler);
  },
  listSnapshots: (agentId) => ipcRenderer.invoke(IPC.listSnapshots, agentId),
  onSnapshotsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, change: SnapshotsChanged) => listener(change);
    ipcRenderer.on(IPC.snapshotsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.snapshotsChanged, handler);
  },
  previewRewind: (agentId, turnId) => ipcRenderer.invoke(IPC.previewRewind, agentId, turnId),
  rewind: (agentId, turnId) => ipcRenderer.invoke(IPC.rewind, agentId, turnId),
  listCollisions: () => ipcRenderer.invoke(IPC.listCollisions),
  onCollisionsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, state: CollisionState) => listener(state);
    ipcRenderer.on(IPC.collisionsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.collisionsChanged, handler);
  },
  dismissCollision: (collisionId) => ipcRenderer.invoke(IPC.dismissCollision, collisionId),
  pauseAgentForCollision: (collisionId, agentId) =>
    ipcRenderer.invoke(IPC.pauseAgentForCollision, collisionId, agentId),
  handFileTo: (collisionId, agentId) => ipcRenderer.invoke(IPC.handFileTo, collisionId, agentId),
  // ---- Guard rules ----
  listGuardRules: () => ipcRenderer.invoke(IPC.listGuardRules),
  saveGuardRule: (input) => ipcRenderer.invoke(IPC.saveGuardRule, input),
  deleteGuardRule: (ruleId) => ipcRenderer.invoke(IPC.deleteGuardRule, ruleId),
  toggleGuardRule: (ruleId, enabled) => ipcRenderer.invoke(IPC.toggleGuardRule, ruleId, enabled),
  onGuardRulesChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, rules: GuardRule[]) => listener(rules);
    ipcRenderer.on(IPC.guardRulesChanged, handler);
    return () => ipcRenderer.removeListener(IPC.guardRulesChanged, handler);
  },
  recentGuardBlocks: (limit) => ipcRenderer.invoke(IPC.recentGuardBlocks, limit),
  // ---- Review desk ----
  listReviews: () => ipcRenderer.invoke(IPC.listReviews),
  onReviewsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, reviews: ReviewItem[]) => listener(reviews);
    ipcRenderer.on(IPC.reviewsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.reviewsChanged, handler);
  },
  getReviewDiff: (reviewId) => ipcRenderer.invoke(IPC.getReviewDiff, reviewId),
  acceptReview: (request) => ipcRenderer.invoke(IPC.acceptReview, request),
  mergeWorktree: (reviewId, message) => ipcRenderer.invoke(IPC.mergeWorktree, reviewId, message),
  sendBackReview: (reviewId, note) => ipcRenderer.invoke(IPC.sendBackReview, reviewId, note),
  discardReview: (reviewId) => ipcRenderer.invoke(IPC.discardReview, reviewId),
  // ---- GitHub ----
  getGithub: () => ipcRenderer.invoke(IPC.getGithub),
  onGithubChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, state: GithubState) => listener(state);
    ipcRenderer.on(IPC.githubChanged, handler);
    return () => ipcRenderer.removeListener(IPC.githubChanged, handler);
  },
  recheckGithub: () => ipcRenderer.invoke(IPC.recheckGithub),
  setGithubIntake: (roomId, on) => ipcRenderer.invoke(IPC.setGithubIntake, roomId, on),
  refreshGithubIssues: () => ipcRenderer.invoke(IPC.refreshGithubIssues),
  openGithubPage: (url) => ipcRenderer.invoke(IPC.openGithubPage, url),
  previewPullRequest: (reviewId) => ipcRenderer.invoke(IPC.previewPullRequest, reviewId),
  createPullRequest: (request) => ipcRenderer.invoke(IPC.createPullRequest, request),
  // ---- Task inbox ----
  listTimeline: () => ipcRenderer.invoke(IPC.listTimeline),
  // ---- Off track ----
  listOffTrack: () => ipcRenderer.invoke(IPC.listOffTrack),
  onOffTrackChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, alerts: OffTrackAlert[]) => listener(alerts);
    ipcRenderer.on(IPC.offTrackChanged, handler);
    return () => ipcRenderer.removeListener(IPC.offTrackChanged, handler);
  },
  dismissOffTrack: (alertId) => ipcRenderer.invoke(IPC.dismissOffTrack, alertId),
  listRuns: (query) => ipcRenderer.invoke(IPC.listRuns, query),
  getRun: (agentId, turnId) => ipcRenderer.invoke(IPC.getRun, agentId, turnId),
  clearRunHistory: () => ipcRenderer.invoke(IPC.clearRunHistory),
  listTasks: () => ipcRenderer.invoke(IPC.listTasks),
  onTasksChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, tasks: Task[]) => listener(tasks);
    ipcRenderer.on(IPC.tasksChanged, handler);
    return () => ipcRenderer.removeListener(IPC.tasksChanged, handler);
  },
  createTask: (input) => ipcRenderer.invoke(IPC.createTask, input),
  updateTask: (taskId, patch) => ipcRenderer.invoke(IPC.updateTask, taskId, patch),
  deleteTask: (taskId) => ipcRenderer.invoke(IPC.deleteTask, taskId),
  assignTask: (taskId, agentId) => ipcRenderer.invoke(IPC.assignTask, taskId, agentId),
  // ---- Rooms, agent templates and pinned notes ----
  listRooms: () => ipcRenderer.invoke(IPC.listRooms),
  onRoomsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, rooms: Room[]) => listener(rooms);
    ipcRenderer.on(IPC.roomsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.roomsChanged, handler);
  },
  createProject: (input) => ipcRenderer.invoke(IPC.createProject, input),
  inspectProjectPath: (request) => ipcRenderer.invoke(IPC.inspectProjectPath, request),
  openFolderAsRoom: (folder) => ipcRenderer.invoke(IPC.openFolderAsRoom, folder),
  renameRoom: (roomId, name) => ipcRenderer.invoke(IPC.renameRoom, roomId, name),
  removeRoom: (roomId) => ipcRenderer.invoke(IPC.removeRoom, roomId),
  getRoomGoal: (roomId) => ipcRenderer.invoke(IPC.getRoomGoal, roomId),
  setRoomGoal: (roomId, input) => ipcRenderer.invoke(IPC.setRoomGoal, roomId, input),
  pickFolder: (purpose) => ipcRenderer.invoke(IPC.pickFolder, purpose),
  listAgentTemplates: () => ipcRenderer.invoke(IPC.listAgentTemplates),
  onAgentTemplatesChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, templates: AgentTemplate[]) => listener(templates);
    ipcRenderer.on(IPC.agentTemplatesChanged, handler);
    return () => ipcRenderer.removeListener(IPC.agentTemplatesChanged, handler);
  },
  saveAgentTemplate: (input, id) => ipcRenderer.invoke(IPC.saveAgentTemplate, input, id),
  deleteAgentTemplate: (id) => ipcRenderer.invoke(IPC.deleteAgentTemplate, id),
  listNotes: (roomId) => ipcRenderer.invoke(IPC.listNotes, roomId),
  onNotesChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, change: NotesChange) => listener(change);
    ipcRenderer.on(IPC.notesChanged, handler);
    return () => ipcRenderer.removeListener(IPC.notesChanged, handler);
  },
  saveNote: (input) => ipcRenderer.invoke(IPC.saveNote, input),
  deleteNote: (roomId, noteId) => ipcRenderer.invoke(IPC.deleteNote, roomId, noteId),
  previewClaudeMd: (roomId) => ipcRenderer.invoke(IPC.previewClaudeMd, roomId),
  writeClaudeMd: (roomId, fingerprint) =>
    ipcRenderer.invoke(IPC.writeClaudeMd, roomId, fingerprint),

  // ---- Calls ----
  answerCall: (callId) => ipcRenderer.invoke(IPC.answerCall, callId),
  snoozeCall: (callId) => ipcRenderer.invoke(IPC.snoozeCall, callId),
  dismissCall: (callId) => ipcRenderer.invoke(IPC.dismissCall, callId),
  openCall: (agentId) => ipcRenderer.invoke(IPC.openCall, agentId),
  onCallOpen: (listener) => {
    const handler = (_event: IpcRendererEvent, agentId: string) => listener(agentId);
    ipcRenderer.on(IPC.callOpen, handler);
    return () => ipcRenderer.removeListener(IPC.callOpen, handler);
  },
  devRingCall: (agentId, category) => ipcRenderer.invoke(IPC.devRingCall, agentId, category),

  // ---- Crew House view mode ----
  setViewMode: (mode) => ipcRenderer.invoke(IPC.setViewMode, mode),
  toggleViewMode: () => ipcRenderer.invoke(IPC.toggleViewMode),
  focusAgentInOffice: (agentId) => ipcRenderer.invoke(IPC.focusAgentInOffice, agentId),
  onSelectAgent: (listener) => {
    const handler = (_event: IpcRendererEvent, agentId: string) => listener(agentId);
    ipcRenderer.on(IPC.selectAgent, handler);
    return () => ipcRenderer.removeListener(IPC.selectAgent, handler);
  },

  // ---- Crew Home and Beans ----
  getHome: () => ipcRenderer.invoke(IPC.getHome),
  onHomeChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, view: HomeView) => listener(view);
    ipcRenderer.on(IPC.homeChanged, handler);
    return () => ipcRenderer.removeListener(IPC.homeChanged, handler);
  },
  saveLayout: (input) => ipcRenderer.invoke(IPC.saveHomeLayout, input),
  buyItem: (input) => ipcRenderer.invoke(IPC.buyHomeItem, input),
  payFenceRepair: (input) => ipcRenderer.invoke(IPC.payFenceRepair, input),
  upgradeTier: (tier) => ipcRenderer.invoke(IPC.upgradeHomeTier, tier),
  moveHouse: (tier) => ipcRenderer.invoke(IPC.moveHomeHouse, tier),
  buyExpansion: (slotId) => ipcRenderer.invoke(IPC.buyHomeExpansion, slotId),
  pinWorkSpot: (agentId, itemUid) => ipcRenderer.invoke(IPC.pinHomeSpot, agentId, itemUid),
  getPrivacy: () => ipcRenderer.invoke(IPC.getHomePrivacy),
  setPrivacy: (privacy) => ipcRenderer.invoke(IPC.setHomePrivacy, privacy),
  setAvatar: (characterId) => ipcRenderer.invoke(IPC.setHomeAvatar, characterId),
  resetRoom: (roomId) => ipcRenderer.invoke(IPC.resetHomeRoom, roomId),
  getWallet: () => ipcRenderer.invoke(IPC.getWallet),
  getLedger: (query) => ipcRenderer.invoke(IPC.getLedger, query),
  onWalletChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, change: WalletChange) => listener(change);
    ipcRenderer.on(IPC.walletChanged, handler);
    return () => ipcRenderer.removeListener(IPC.walletChanged, handler);
  },
  onLedgerAppended: (listener) => {
    const handler = (_event: IpcRendererEvent, entries: LedgerEntry[]) => listener(entries);
    ipcRenderer.on(IPC.ledgerAppended, handler);
    return () => ipcRenderer.removeListener(IPC.ledgerAppended, handler);
  },
  listAchievements: () => ipcRenderer.invoke(IPC.listAchievements),
  getUpkeep: () => ipcRenderer.invoke(IPC.getUpkeep),
  getRank: () => ipcRenderer.invoke(IPC.getRank),
  onRankChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, info: RankInfo) => listener(info);
    ipcRenderer.on(IPC.rankChanged, handler);
    return () => ipcRenderer.removeListener(IPC.rankChanged, handler);
  },
  exportHomeSnapshot: (input) => ipcRenderer.invoke(IPC.exportHomeSnapshot, input),
  // The only way to learn the real path of a file dropped from Explorer (File.path is gone).
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file as Parameters<typeof webUtils.getPathForFile>[0]);
    } catch {
      return '';
    }
  },

  // ---- Workflows ----
  listWorkflows: () => ipcRenderer.invoke(IPC.listWorkflows),
  saveWorkflow: (input) => ipcRenderer.invoke(IPC.saveWorkflow, input),
  renameWorkflow: (workflowId, name) => ipcRenderer.invoke(IPC.renameWorkflow, workflowId, name),
  duplicateWorkflow: (workflowId) => ipcRenderer.invoke(IPC.duplicateWorkflow, workflowId),
  deleteWorkflow: (workflowId) => ipcRenderer.invoke(IPC.deleteWorkflow, workflowId),
  onWorkflowsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, workflows: Workflow[]) => listener(workflows);
    ipcRenderer.on(IPC.workflowsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.workflowsChanged, handler);
  },
  listWorkflowRuns: () => ipcRenderer.invoke(IPC.listWorkflowRuns),
  startWorkflow: (workflowId, input) => ipcRenderer.invoke(IPC.startWorkflow, workflowId, input),
  pauseWorkflowRun: (runId) => ipcRenderer.invoke(IPC.pauseWorkflowRun, runId),
  resumeWorkflowRun: (runId) => ipcRenderer.invoke(IPC.resumeWorkflowRun, runId),
  stopWorkflowRun: (runId, stopCurrentTurn) =>
    ipcRenderer.invoke(IPC.stopWorkflowRun, runId, stopCurrentTurn),
  retryWorkflowStep: (runId) => ipcRenderer.invoke(IPC.retryWorkflowStep, runId),
  editRetryWorkflowStep: (runId, instruction) =>
    ipcRenderer.invoke(IPC.editRetryWorkflowStep, runId, instruction),
  skipWorkflowStep: (runId) => ipcRenderer.invoke(IPC.skipWorkflowStep, runId),
  decideWorkflowGate: (runId, decision) =>
    ipcRenderer.invoke(IPC.decideWorkflowGate, runId, decision),
  topUpWorkflowRun: (runId) => ipcRenderer.invoke(IPC.topUpWorkflowRun, runId),
  previewWorkflow: (workflowId, input) =>
    ipcRenderer.invoke(IPC.previewWorkflow, workflowId, input),
  installWorkflowTemplate: (templateId, assignments, workspacePath) =>
    ipcRenderer.invoke(IPC.installWorkflowTemplate, templateId, assignments, workspacePath),
  listWorkflowHistory: (filter) => ipcRenderer.invoke(IPC.listWorkflowHistory, filter),
  getWorkflowReplay: (runId) => ipcRenderer.invoke(IPC.getWorkflowReplay, runId),
  getArmSheet: (workflowId) => ipcRenderer.invoke(IPC.getArmSheet, workflowId),
  armWorkflow: (request) => ipcRenderer.invoke(IPC.armWorkflow, request),
  disarmWorkflow: (workflowId) => ipcRenderer.invoke(IPC.disarmWorkflow, workflowId),
  pauseAllWorkflows: () => ipcRenderer.invoke(IPC.pauseAllWorkflows),
  rearmAllWorkflows: () => ipcRenderer.invoke(IPC.rearmAllWorkflows),
  stopAllWorkflows: () => ipcRenderer.invoke(IPC.stopAllWorkflows),
  getAutomationStatus: () => ipcRenderer.invoke(IPC.getAutomationStatus),
  onAutomationChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, status: AutomationStatus) => listener(status);
    ipcRenderer.on(IPC.automationChanged, handler);
    return () => ipcRenderer.removeListener(IPC.automationChanged, handler);
  },
  onWorkflowNotice: (listener) => {
    const handler = (_event: IpcRendererEvent, notice: WorkflowNotice) => listener(notice);
    ipcRenderer.on(IPC.workflowNotice, handler);
    return () => ipcRenderer.removeListener(IPC.workflowNotice, handler);
  },
  onWorkflowRunsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, runs: WorkflowRunView[]) => listener(runs);
    ipcRenderer.on(IPC.workflowRunsChanged, handler);
    return () => ipcRenderer.removeListener(IPC.workflowRunsChanged, handler);
  },

  feedback: {
    prepare: () => ipcRenderer.invoke(FEEDBACK_IPC.prepare),
    save: (input) => ipcRenderer.invoke(FEEDBACK_IPC.save, input),
    open: (kind) => ipcRenderer.invoke(FEEDBACK_IPC.open, kind),
    reveal: () => ipcRenderer.invoke(FEEDBACK_IPC.reveal),
    discard: () => ipcRenderer.invoke(FEEDBACK_IPC.discard),
  },

  music: {
    library: () => ipcRenderer.invoke(MUSIC_IPC.library),
    rescan: () => ipcRenderer.invoke(MUSIC_IPC.rescan),
    pickFolder: () => ipcRenderer.invoke(MUSIC_IPC.pickFolder),
    clearFolder: () => ipcRenderer.invoke(MUSIC_IPC.clearFolder),
    openSpotify: (target) => ipcRenderer.invoke(MUSIC_IPC.openSpotify, target),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, view: MusicLibraryView) => listener(view);
      ipcRenderer.on(MUSIC_IPC.changed, handler);
      return () => ipcRenderer.removeListener(MUSIC_IPC.changed, handler);
    },
  },

  quickStart: {
    chat: {
      open: () => ipcRenderer.invoke(QS_IPC.open),
      close: () => ipcRenderer.send(QS_IPC.close),
      resize: (rows) => ipcRenderer.send(QS_IPC.resize, rows),
      expect: (agentId) => ipcRenderer.send(QS_IPC.expect, agentId),
      cancel: (agentId, failure) => ipcRenderer.send(QS_IPC.cancel, agentId, failure),
      shown: (openedAt, shownAt) => ipcRenderer.send(QS_IPC.shown, openedAt, shownAt),
      stats: () => ipcRenderer.invoke(QS_IPC.stats),
      onMode: (listener) => {
        const handler = (_event: IpcRendererEvent, message: QuickChatModeMessage) =>
          listener(message);
        ipcRenderer.on(QS_IPC.mode, handler);
        return () => ipcRenderer.removeListener(QS_IPC.mode, handler);
      },
      onReply: (listener) => {
        const handler = (_event: IpcRendererEvent, reply: QuickReply) => listener(reply);
        ipcRenderer.on(QS_IPC.reply, handler);
        return () => ipcRenderer.removeListener(QS_IPC.reply, handler);
      },
    },
    ensureScratch: (fresh) => ipcRenderer.invoke(QS_IPC.ensureScratch, fresh),
    defaultProjectParent: () => ipcRenderer.invoke(QS_IPC.defaultParent),
  },

  roomStyle: {
    get: () => ipcRenderer.invoke(ROOM_STYLE_IPC.get),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, view: RoomStyleView) => listener(view);
      ipcRenderer.on(ROOM_STYLE_IPC.changed, handler);
      return () => ipcRenderer.removeListener(ROOM_STYLE_IPC.changed, handler);
    },
    buyLevel: (input) => ipcRenderer.invoke(ROOM_STYLE_IPC.buyLevel, input),
    buyDecor: (input) => ipcRenderer.invoke(ROOM_STYLE_IPC.buyDecor, input),
    place: (input) => ipcRenderer.invoke(ROOM_STYLE_IPC.place, input),
    remove: (input) => ipcRenderer.invoke(ROOM_STYLE_IPC.remove, input),
    move: (input) => ipcRenderer.invoke(ROOM_STYLE_IPC.move, input),
    turn: (input) => ipcRenderer.invoke(ROOM_STYLE_IPC.turn, input),
    restore: (input) => ipcRenderer.invoke(ROOM_STYLE_IPC.restore, input),
    setOption: (input) => ipcRenderer.invoke(ROOM_STYLE_IPC.setOption, input),
  },

  wrapped: {
    get: (request) => ipcRenderer.invoke(WRAPPED_IPC.get, request),
    saveImage: (input) => ipcRenderer.invoke(WRAPPED_IPC.saveImage, input),
    copyImage: (input) => ipcRenderer.invoke(WRAPPED_IPC.copyImage, input),
    shareSite: (input) => ipcRenderer.invoke(WRAPPED_IPC.shareSite, input),
    shareNative: (input) => ipcRenderer.invoke(WRAPPED_IPC.shareNative, input),
    devSeed: (kind) => ipcRenderer.invoke(WRAPPED_IPC.devSeed, kind),
  },

  modules: {
    turns: (request) => ipcRenderer.invoke(MODULES_IPC.turns, request),
  },

  queue: {
    list: () => ipcRenderer.invoke(QUEUE_IPC.list),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, snapshot: QueueSnapshot) => listener(snapshot);
      ipcRenderer.on(QUEUE_IPC.changed, handler);
      return () => ipcRenderer.removeListener(QUEUE_IPC.changed, handler);
    },
    enqueue: (input) => ipcRenderer.invoke(QUEUE_IPC.enqueue, input),
    update: (input) => ipcRenderer.invoke(QUEUE_IPC.update, input),
    remove: (itemId) => ipcRenderer.invoke(QUEUE_IPC.remove, itemId),
    reorder: (input) => ipcRenderer.invoke(QUEUE_IPC.reorder, input),
    pin: (input) => ipcRenderer.invoke(QUEUE_IPC.pin, input),
    duplicate: (itemId) => ipcRenderer.invoke(QUEUE_IPC.duplicate, itemId),
    move: (input) => ipcRenderer.invoke(QUEUE_IPC.move, input),
    runNow: (itemId) => ipcRenderer.invoke(QUEUE_IPC.runNow, itemId),
    sendNow: (input) => ipcRenderer.invoke(QUEUE_IPC.sendNow, input),
    pause: (agentId) => ipcRenderer.invoke(QUEUE_IPC.pause, agentId),
    resume: (agentId) => ipcRenderer.invoke(QUEUE_IPC.resume, agentId),
    pauseAfterCurrent: (input) => ipcRenderer.invoke(QUEUE_IPC.pauseAfter, input),
    setConfig: (input) => ipcRenderer.invoke(QUEUE_IPC.setConfig, input),
    clearFinished: (agentId) => ipcRenderer.invoke(QUEUE_IPC.clearFinished, agentId),
  },

  historyExport: {
    read: (request) => ipcRenderer.invoke(HISTORY_EXPORT_IPC.read, request),
    save: (input) => ipcRenderer.invoke(HISTORY_EXPORT_IPC.save, input),
    copyText: (input) => ipcRenderer.invoke(HISTORY_EXPORT_IPC.copyText, input),
  },

  deliverables: {
    list: () => ipcRenderer.invoke(DELIVERABLES_IPC.list),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, list: DeliverableList) => listener(list);
      ipcRenderer.on(DELIVERABLES_IPC.changed, handler);
      return () => ipcRenderer.removeListener(DELIVERABLES_IPC.changed, handler);
    },
    onNew: (listener) => {
      const handler = (_event: IpcRendererEvent, items: DeliverableItem[]) => listener(items);
      ipcRenderer.on(DELIVERABLES_IPC.fresh, handler);
      return () => ipcRenderer.removeListener(DELIVERABLES_IPC.fresh, handler);
    },
    view: (id) => ipcRenderer.invoke(DELIVERABLES_IPC.view, id),
    thumbnail: (id) => ipcRenderer.invoke(DELIVERABLES_IPC.thumbnail, id),
    open: (id) => ipcRenderer.invoke(DELIVERABLES_IPC.open, id),
    reveal: (id) => ipcRenderer.invoke(DELIVERABLES_IPC.reveal, id),
    copyPath: (id) => ipcRenderer.invoke(DELIVERABLES_IPC.copyPath, id),
    copyText: (id) => ipcRenderer.invoke(DELIVERABLES_IPC.copyText, id),
    setPinned: (input) => ipcRenderer.invoke(DELIVERABLES_IPC.setPinned, input),
    setViewed: (input) => ipcRenderer.invoke(DELIVERABLES_IPC.setViewed, input),
    setHidden: (input) => ipcRenderer.invoke(DELIVERABLES_IPC.setHidden, input),
    markFile: (input) => ipcRenderer.invoke(DELIVERABLES_IPC.markFile, input),
    pickFile: (input) => ipcRenderer.invoke(DELIVERABLES_IPC.pickFile, input),
    saveReply: (input) => ipcRenderer.invoke(DELIVERABLES_IPC.saveReply, input),
    candidates: () => ipcRenderer.invoke(DELIVERABLES_IPC.candidates),
  },

  deliverableRequests: {
    list: () => ipcRenderer.invoke(DELIVERABLE_REQUESTS_IPC.list),
    onChanged: (listener) => {
      const handler = (_event: IpcRendererEvent, list: RequestList) => listener(list);
      ipcRenderer.on(DELIVERABLE_REQUESTS_IPC.changed, handler);
      return () => ipcRenderer.removeListener(DELIVERABLE_REQUESTS_IPC.changed, handler);
    },
    onOverdue: (listener) => {
      const handler = (_event: IpcRendererEvent, ids: string[]) => listener(ids);
      ipcRenderer.on(DELIVERABLE_REQUESTS_IPC.overdue, handler);
      return () => ipcRenderer.removeListener(DELIVERABLE_REQUESTS_IPC.overdue, handler);
    },
    create: (input) => ipcRenderer.invoke(DELIVERABLE_REQUESTS_IPC.create, input),
    markSent: (input) => ipcRenderer.invoke(DELIVERABLE_REQUESTS_IPC.markSent, input),
    update: (input) => ipcRenderer.invoke(DELIVERABLE_REQUESTS_IPC.update, input),
    reassign: (input) => ipcRenderer.invoke(DELIVERABLE_REQUESTS_IPC.reassign, input),
    cancel: (id) => ipcRenderer.invoke(DELIVERABLE_REQUESTS_IPC.cancel, id),
    remove: (id) => ipcRenderer.invoke(DELIVERABLE_REQUESTS_IPC.remove, id),
    markDelivered: (input) => ipcRenderer.invoke(DELIVERABLE_REQUESTS_IPC.markDelivered, input),
    reopen: (id) => ipcRenderer.invoke(DELIVERABLE_REQUESTS_IPC.reopen, id),
  },
};

ownerTap.install(api);
contextBridge.exposeInMainWorld('crew', api);
