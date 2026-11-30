export interface NoticeKey {
  agentId: string;
  state: string;
  ref?: string;
}

export interface NoticeGateOptions {
  now?: () => number;
  ownerLooking?: (agentId: string) => boolean;
  /** The same agent and state again within this long is the same burst (a flip back and forth) */
  burstMs?: number;
  repeatMs?: number;
}

/** A state that comes back within this long is one alert */
export const NOTICE_BURST_MS = 10_000;
// The same agent and state with nothing more specific to tell them apart: once in this long.
export const NOTICE_REPEAT_MS = 10 * 60_000;
const MAX_REMEMBERED = 500;

export class NoticeGate {
  private readonly seen = new Map<string, number>();
  private readonly lastByState = new Map<string, number>();
  private readonly now: () => number;

  constructor(private readonly options: NoticeGateOptions = {}) {
    this.now = options.now ?? Date.now;
  }

  admit(key: NoticeKey): boolean {
    if (this.options.ownerLooking?.(key.agentId)) return false;
    const now = this.now();
    const state = `${key.agentId}|${key.state}`;
    const full = key.ref !== undefined ? `${state}|${key.ref}` : undefined;
    if (full !== undefined && this.seen.has(full)) return false;
    const last = this.lastByState.get(state);
    const window =
      key.ref !== undefined
        ? (this.options.burstMs ?? NOTICE_BURST_MS)
        : (this.options.repeatMs ?? NOTICE_REPEAT_MS);
    if (last !== undefined && now - last < window) {
      // a flip in the same burst still counts as seen, so its return later is not news either
      if (full !== undefined) remember(this.seen, full, now);
      return false;
    }
    if (full !== undefined) remember(this.seen, full, now);
    remember(this.lastByState, state, now);
    return true;
  }
}

function remember(map: Map<string, number>, key: string, at: number): void {
  map.delete(key);
  map.set(key, at);
  if (map.size > MAX_REMEMBERED) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export function noticeTitle(agentName: string, place: string | null | undefined): string {
  const name = agentName.trim() || 'An agent';
  const where = place?.trim();
  return where ? `${name} in ${where}` : name;
}

const baseName = (path: string): string => {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut >= 0 ? trimmed.slice(cut + 1) || trimmed : trimmed;
};

// Where an agent works, for a title: its room's name, else its folder's last part.
export function noticePlace(
  config: { roomId?: string | null; workspacePath?: string; external?: { cwd?: string } | null },
  roomName: (roomId: string) => string | null | undefined,
): string | null {
  const room = config.roomId ? roomName(config.roomId)?.trim() : undefined;
  if (room) return room;
  const dir = config.external?.cwd || config.workspacePath;
  return typeof dir === 'string' && dir.trim() !== '' ? baseName(dir.trim()) || null : null;
}

export function approvalWhat(request: { tool: string; kind: string; target: string }): string {
  const tool = request.tool.trim() || 'a tool';
  if ((request.kind === 'read' || request.kind === 'edit') && request.target.trim() !== '') {
    const file = baseName(request.target.trim());
    if (file && file.length <= 80) return `${tool} ${file}`;
  }
  return tool;
}
