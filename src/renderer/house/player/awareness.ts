// Agents notice the user walking up to them (Crew House C6).

export const NOTICE_RADIUS = 3;
// Past this the agent lets go of the look (a little farther than it noticed, so it does not
// flicker)
export const LOSE_RADIUS = 3.6;
export const GREET_COOLDOWN_MS = 25_000;
export const HEAD_LIMIT = 1.0;

export interface NoticeInput {
  // Distance to the player (metres) and whether they are on the same level, in line of sight.
  distance: number;
  sameLevel: boolean;
  seeing: boolean;
  looking: boolean;
  // seated at work, or standing and idle with nothing to do (free to turn round).
  working: boolean;
  freeToTurn: boolean;
  nowMs: number;
  lastGreetMs: number;
}

export interface Notice {
  look: boolean;
  turnBody: boolean;
  greet: 'wave' | 'nod' | null;
}

export function noticeDecision(input: NoticeInput): Notice {
  const radius = input.looking ? LOSE_RADIUS : NOTICE_RADIUS;
  const look = input.sameLevel && input.seeing && input.distance <= radius;
  if (!look) return { look: false, turnBody: false, greet: null };
  const turnBody = input.freeToTurn && !input.working;
  let greet: Notice['greet'] = null;
  if (!input.looking && input.nowMs - input.lastGreetMs >= GREET_COOLDOWN_MS) {
    greet = input.working ? 'nod' : input.freeToTurn ? 'wave' : null;
  }
  return { look, turnBody, greet };
}

// The closest an agent keeps to a person walking the house (their radius plus the agent's, with a
// little air).
export const YIELD_GAP = 0.32;
export const YIELD_RANGE = 1.4;

export function yieldSpeed(
  agent: { x: number; z: number; yaw: number },
  person: { x: number; z: number; radius: number },
): number {
  const dx = person.x - agent.x;
  const dz = person.z - agent.z;
  const d = Math.hypot(dx, dz);
  if (d > YIELD_RANGE || d < 1e-3) return 1;
  const ahead = (dx * Math.sin(agent.yaw) + dz * Math.cos(agent.yaw)) / d;
  if (ahead < 0.35) return 1;
  return Math.min(1, Math.max(0.12, (d - (person.radius + 0.3)) / 0.85));
}

export function yieldPush(
  agent: { x: number; z: number },
  person: { x: number; z: number; radius: number },
): { x: number; z: number } {
  const dx = agent.x - person.x;
  const dz = agent.z - person.z;
  const d = Math.hypot(dx, dz);
  const room = person.radius + YIELD_GAP;
  if (d < 1e-3 || d >= room) return { x: 0, z: 0 };
  return { x: (dx / d) * (room - d), z: (dz / d) * (room - d) };
}
