export const COLLISION_WINDOW_MS = 30 * 60 * 1000;

export interface FileWriteEvent {
  agentId: string;
  workspaceRoot: string;
  // Set when the agent works in a worktree: the repository's main checkout.
  worktreeOf?: string;
  // Root of the agent's worktree when it differs from `workspaceRoot` (monorepo subfolder).
  worktreeRoot?: string;
  path: string;
  ts: number;
}

export interface Collision {
  /** stable for one file and one pair of agents */
  id: string;
  file: string;
  // [the agent that wrote first, the agent that wrote second].
  agents: [string, string];
  firstTs: number;
  lastTs: number;
}

export interface CollisionChoice {
  collisionId: string;
  file: string;
  agentId: string;
  ts: number;
}

export interface CollisionState {
  // Collisions waiting for the user.
  collisions: Collision[];
  choices: CollisionChoice[];
}

type Platform = 'win32' | 'posix';

function clean(path: string): string {
  const slashed = path.replace(/\\/g, '/');
  const drive = /^[a-zA-Z]:/.exec(slashed)?.[0] ?? '';
  const rest = slashed.slice(drive.length);
  const out: string[] = [];
  for (const part of rest.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `${drive}${rest.startsWith('/') ? '/' : ''}${out.join('/')}`;
}

const fold = (text: string, platform: Platform): string =>
  platform === 'win32' ? text.toLowerCase() : text;

export function relativeInside(root: string, path: string, platform: Platform): string | null {
  const r = clean(root).replace(/\/+$/, '');
  const p = clean(path);
  if (r === '' || !fold(p, platform).startsWith(fold(r, platform) + '/')) return null;
  const rel = p.slice(r.length + 1);
  return rel === '' ? null : rel;
}

interface WriteRecord {
  ts: number;
}

interface Entry {
  collision: Collision;
  status: 'active' | 'dismissed';
  keys: string[];
}

interface Key {
  key: string;
  display: string;
  rel: boolean;
}

export interface DetectorOptions {
  windowMs?: number;
  platform?: Platform;
}

export class CollisionDetector {
  // key -> agent -> last write. Keys: `rel:<repo>:<relpath>` and `abs:<path>`.
  private readonly writes = new Map<string, Map<string, WriteRecord>>();
  private readonly entries = new Map<string, Entry>();
  private readonly windowMs: number;
  private readonly platform: Platform;

  constructor(options: DetectorOptions = {}) {
    this.windowMs = options.windowMs ?? COLLISION_WINDOW_MS;
    this.platform = options.platform ?? 'posix';
  }

  record(event: FileWriteEvent): Collision[] {
    this.prune(event.ts);
    const keys = this.keysFor(event);
    for (const { key } of keys) {
      const byAgent = this.writes.get(key) ?? new Map<string, WriteRecord>();
      byAgent.set(event.agentId, { ts: event.ts });
      this.writes.set(key, byAgent);
    }

    const found: Collision[] = [];
    const pairsSeen = new Set<string>();
    for (const { key, display } of keys) {
      for (const [other, record] of this.writes.get(key) ?? []) {
        if (other === event.agentId || event.ts - record.ts > this.windowMs) continue;
        const [x, y] = [other, event.agentId].sort() as [string, string];
        if (pairsSeen.has(`${x}|${y}`)) continue;
        pairsSeen.add(`${x}|${y}`);

        const id = `${x}|${y}::${key}`;
        const existing = this.entries.get(id);
        if (existing) {
          // Already active (debounced) or dismissed (quiet): just remember it is still going on.
          existing.collision = {
            ...existing.collision,
            lastTs: Math.max(existing.collision.lastTs, event.ts),
          };
          continue;
        }
        const collision: Collision = {
          id,
          file: display,
          agents: record.ts <= event.ts ? [other, event.agentId] : [event.agentId, other],
          firstTs: Math.min(record.ts, event.ts),
          lastTs: event.ts,
        };
        this.entries.set(id, { collision, status: 'active', keys: keys.map((k) => k.key) });
        found.push(collision);
      }
    }
    return found;
  }

  active(now?: number): Collision[] {
    if (now !== undefined) this.prune(now);
    return [...this.entries.values()].filter((e) => e.status === 'active').map((e) => e.collision);
  }

  get(id: string): Collision | undefined {
    const entry = this.entries.get(id);
    return entry && entry.status === 'active' ? entry.collision : undefined;
  }

  // ignore this collision. It stays quiet while the agents keep writing the file.
  dismiss(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.status !== 'active') return false;
    entry.status = 'dismissed';
    return true;
  }

  resolve(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    for (const key of entry.keys) this.writes.delete(key);
    return true;
  }

  // An agent was removed: its writes and every collision it was part of go away.
  forgetAgent(agentId: string): boolean {
    let changed = false;
    for (const [id, entry] of this.entries) {
      if (!entry.collision.agents.includes(agentId)) continue;
      this.entries.delete(id);
      if (entry.status === 'active') changed = true;
    }
    for (const [key, byAgent] of this.writes) {
      byAgent.delete(agentId);
      if (byAgent.size === 0) this.writes.delete(key);
    }
    return changed;
  }

  private keysFor(event: FileWriteEvent): Key[] {
    const keys: Key[] = [];
    if (event.worktreeOf) {
      const rel = relativeInside(
        event.worktreeRoot ?? event.workspaceRoot,
        event.path,
        this.platform,
      );
      if (rel !== null) {
        keys.push({
          key: `rel:${fold(clean(event.worktreeOf), this.platform)}:${fold(rel, this.platform)}`,
          display: rel,
          rel: true,
        });
      }
    }
    keys.push({
      key: `abs:${fold(clean(event.path), this.platform)}`,
      display: event.path.replace(/\\/g, '/'),
      rel: false,
    });
    return keys;
  }

  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    for (const [key, byAgent] of this.writes) {
      for (const [agent, record] of byAgent) if (record.ts < cutoff) byAgent.delete(agent);
      if (byAgent.size === 0) this.writes.delete(key);
    }
    for (const [id, entry] of this.entries) {
      if (entry.collision.lastTs < cutoff) this.entries.delete(id);
    }
  }
}
