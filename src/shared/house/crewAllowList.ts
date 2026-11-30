// What Crew House may ask of the app (user decision

export const HOUSE_HOME_WRITES = [
  'saveLayout',
  'buyItem',
  'upgradeTier',
  'moveHouse',
  'buyExpansion',
  'pinWorkSpot',
  'resetRoom',
] as const;

export type HouseHomeWrite = (typeof HOUSE_HOME_WRITES)[number];

export const HOUSE_CHAT_CALLS = ['sendMessage'] as const;

export type HouseChatCall = (typeof HOUSE_CHAT_CALLS)[number];

export const HOUSE_BOT_CALLS = ['payFenceRepair'] as const;

export type HouseBotCall = (typeof HOUSE_BOT_CALLS)[number];

export const HOUSE_PHOTO_CALLS = ['wrapped.saveImage'] as const;

export type HousePhotoCall = (typeof HOUSE_PHOTO_CALLS)[number];

// Namespaces of window.crew of which the house may call only the members named here (the scanner
// reads it).
const PARTIAL: ReadonlyMap<string, ReadonlySet<string>> = (() => {
  const out = new Map<string, Set<string>>();
  for (const call of HOUSE_PHOTO_CALLS) {
    const [ns, member] = call.split('.') as [string, string];
    const set = out.get(ns) ?? new Set<string>();
    set.add(member);
    out.set(ns, set);
  }
  return out;
})();

export const HOUSE_CREW_ALLOWLIST = [
  // state and view
  'getState',
  'onStateChanged',
  'setViewMode',
  'toggleViewMode',
  'focusAgentInOffice',
  // agents: visual state only (never chat history, never control)
  'listAgents',
  'onAgentEvent',
  'onAgentUpdated',
  'onAgentsChanged',
  'getSavedVrm',
  // the one approval call: Allow / Deny on the agent in the house
  'answerApproval',
  // the chat panel: the user's own message to an agent they picked (HOUSE_CHAT_CALLS)
  ...HOUSE_CHAT_CALLS,
  // settings and system (volume, mute, reduced motion, screen lock)
  'getSettings',
  'onSettingsChanged',
  'onSystemLockChanged',
  // home and economy: the writes are HOUSE_HOME_WRITES (build mode, shop, tiers, fit-outs, pins,
  // reset)
  ...HOUSE_HOME_WRITES,
  // the bot street: the user's own confirmed repair of a prank on their fence (HOUSE_BOT_CALLS)
  ...HOUSE_BOT_CALLS,
  'getHome',
  'onHomeChanged',
  'setAvatar',
  'getWallet',
  'getLedger',
  'onWalletChanged',
  'onLedgerAppended',
  'listAchievements',
  'getUpkeep',
  'getRank',
  'onRankChanged',
  'exportHomeSnapshot',
  'getPrivacy',
  'setPrivacy',
] as const;

export type HouseCrewCall = (typeof HOUSE_CREW_ALLOWLIST)[number];

export const HOUSE_CREW_FORBIDDEN = [
  'stopAgent',
  'removeAgent',
  'createAgent',
  'updateAgent',
  'newSession',
  'getMessages',
  'startHandoff',
  'cancelHandoff',
  'handoffArrived',
  'startWorkflow',
  'pauseWorkflowRun',
  'resumeWorkflowRun',
  'stopWorkflowRun',
  'retryWorkflowStep',
  'assignTask',
  'createTask',
  'updateTask',
  'deleteTask',
  'broadcastMessage',
  'listAlwaysAllow',
  'revokeAlwaysAllow',
  'externalHooksInstall',
  'externalHooksUninstall',
  'pickWorkspaceFolder',
  'pickVrmFile',
  'saveVrmChoice',
  'transcribeVoice',
  'downloadVoiceFiles',
] as const;

const ALLOWED = new Set<string>(HOUSE_CREW_ALLOWLIST);

export function findDisallowedCrewCalls(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const out: string[] = [];
  // crew.<name>, window.crew.<name>, globalThis.crew.<name>
  for (const m of code.matchAll(
    /\bcrew\s*\??\.\s*([A-Za-z_$][\w$]*)(?:\s*\??\.\s*([A-Za-z_$][\w$]*))?/g,
  )) {
    const name = m[1] as string;
    const members = PARTIAL.get(name);
    if (members) {
      if (!m[2] || !members.has(m[2])) out.push(`crew.${name}.${m[2] ?? '?'}`);
    } else if (!ALLOWED.has(name)) out.push(`crew.${name}`);
  }
  // crew used any other way: passed on, destructured, aliased, indexed
  for (const m of code.matchAll(/\bcrew\b(?!\s*\??\.\s*[A-Za-z_$])/g)) {
    const before = code.slice(Math.max(0, (m.index ?? 0) - 16), m.index ?? 0);
    // the word inside an import path or a string is not a use of the API
    if (/['"/\\@-]$/.test(before)) continue;
    // a property called crew on something other than the window is not the API either
    if (/\.\s*$/.test(before) && !/\b(window|globalThis|self)\s*\.\s*$/.test(before)) continue;
    out.push(
      `crew used without a method name near "${code.slice(m.index, (m.index ?? 0) + 24).replace(/\s+/g, ' ')}"`,
    );
  }
  if (/\bipcRenderer\b|from\s+['"]electron['"]|require\(\s*['"]electron['"]\s*\)/.test(code)) {
    out.push('direct electron / ipcRenderer access');
  }
  return out;
}
