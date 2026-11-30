// "What's new": a few plain lines per version, shipped inside the app (no network)

export const WHATS_NEW_MAX_LINES = 5;

export const WHATS_NEW: Readonly<Record<string, readonly string[]>> = {
  '0.1.8': [
    'The sky now has a golden hour and drifts to your local time.',
    'More detail in the office and the house, and you can rename the house rooms.',
    'Doors, fences, seating and cars are fixed.',
    '"Tell me when it’s done" is on an agent’s menu.',
    'A taskbar badge shows when an agent needs you.',
  ],
  '0.1.9': [
    'New hires walk in with a box and unpack at their desk; leavers pack up and wave goodbye.',
    'Eight buddies to pick from, including Maple, Flurry, Puddle, Smudge and Posy.',
    'Lots of small fixes across the office, the overlay and the house.',
  ],
  '0.1.10': [
    'A room you make shows your office level right away, so the Level tab no longer offers a level you already have.',
  ],
  '0.1.11': [
    'Desks now sit in small L-shaped pods with their own warm light, instead of a grid with an empty middle.',
    'Closing the window keeps Crew in the tray, with an amber dot when someone needs you (you can turn this off in Settings).',
    'Coming back after a while? A small card says what each agent did while you were away.',
    'Right-click an agent that hit its usage limit to send one "continue" a minute after the limit resets.',
    'Give a room a goal and an optional daily token budget; the budget is only a meter and never stops anything.',
    'Live in any house you have bought: "Your houses" in the House panel moves you for free, and each house keeps its furniture.',
    'Each chat says which Claude Code session it is and offers Open in Claude and Copy resume command.',
    'New soft sounds and small effects for sending, approvals and level-ups, and a calmer, more polished interface.',
  ],
  '0.1.12': [
    'Each desk pod now stands on its own rug, with a calmer floor, and the interface goes dark with dark pages.',
    'Notifications name the agent and project, never repeat for the same thing, and stay quiet while you are in the office.',
    'A finished terminal session no longer shows as needing you.',
    'When an agent finishes but its last test run failed, the Board, Updates and the away card say "Last test run failed".',
    'An agent waiting on a limit reset shows "Continues at 23:13", and the away card says when it resumed.',
    'New setting: Let agents use my API key (off by default, so your Claude sign-in is always used).',
    'Desk buddy labels are easier to read on any wallpaper, and the house controls look cleaner.',
  ],
  '0.1.13': [
    'Crew Wrapped is now an embossed metal card: drag it to see the edges, spin it, or turn it over.',
    'The big houses have new rooms, each house in its own style. Your free furniture is rearranged; what you bought stays yours.',
    'Cars and bikes can be driven: walk up to one and press E.',
    'Pool, hoops, arcade, garden, swing, snowballs and spray paint in the house now really work.',
    'Ranks have their own card, a progress ring in the toolbar and a moment when you reach the next one.',
  ],
  '0.1.14': [
    'A Codex session in your terminal raises its hand when it asks you something or waits for a yes.',
    'Codex usage limits show with their reset time, and an agent can continue when the limit resets.',
    'The taskbar dot and the tray badge light up the moment an agent needs you.',
    'House music goes quiet when you close the window, and Crew closes when Windows asks it to.',
    'About 80 fixes: Stop, approvals, copies, workflows, the elevator, build mode and more.',
  ],
  '0.1.15': [
    'Drag anything you placed in your office room to move it.',
    'Click a piece to turn it, copy it or put it away, right where it stands.',
    'Undo and redo go back through your last 60 changes in the room.',
    'With the Room panel closed, click a piece for Edit, or right-click it.',
    'Building in the house: a click in the 3D view picks the piece you clicked.',
  ],
  '0.1.16': [
    'Safer with other people’s projects: looking at a folder never runs anything in it.',
    'Approvals show what will really run, and one click answers one request.',
    'Many new Wrapped cards, earned by rank or by all the tokens you have used.',
    'The first three houses are furnished again, and agents take your cars for a drive.',
    'Terminal history, usage limits, drafts and unsaved rooms: about 30 bugs fixed.',
  ],
};

export function parseVersion(v: string): number[] | null {
  const m = /^(\d+(?:\.\d+){0,3})(?:[-+].*)?$/.exec(v.trim());
  if (!m) return null;
  return m[1]!.split('.').map(Number);
}

export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a) ?? [0];
  const pb = parseVersion(b) ?? [0];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export function whatsNewFor(
  current: string,
  lastSeen: string,
  notes: Readonly<Record<string, readonly string[]>> = WHATS_NEW,
): string[] {
  if (lastSeen === '' || parseVersion(current) === null) return [];
  const versions = Object.keys(notes)
    .filter((v) => parseVersion(v) !== null)
    .filter((v) => compareVersions(v, lastSeen) > 0 && compareVersions(v, current) <= 0)
    .sort((a, b) => compareVersions(b, a));
  return versions.flatMap((v) => notes[v] ?? []).slice(0, WHATS_NEW_MAX_LINES);
}
