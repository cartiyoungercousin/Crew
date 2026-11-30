// Room names (Crew House)

export const ROOM_NAME_MAX = 32;

/** The user's names by room id (only rooms that have one) */
export type RoomNames = Record<string, string>;

// rename edits by room id: a new name, or null for "back to the default".
export type RoomNameEdits = Record<string, string | null>;

export type RoomNameCheck = { ok: true; name: string | null } | { ok: false; error: string };

// C0 and C1 controls (tabs and newlines included)
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/;

export function checkRoomName(raw: unknown, defaultName?: string): RoomNameCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'A room name is text.' };
  if (FORBIDDEN.test(raw))
    return { ok: false, error: 'A room name cannot have tabs, line breaks or control characters.' };
  const name = raw.trim();
  if (name === '') return { ok: true, name: null };
  if ([...name].length > ROOM_NAME_MAX)
    return { ok: false, error: `A room name is at most ${ROOM_NAME_MAX} characters.` };
  if (defaultName !== undefined && name === defaultName) return { ok: true, name: null };
  return { ok: true, name };
}

export function roomLabel(
  room: { id: string; name: string },
  names: Readonly<RoomNames> | null | undefined,
): string {
  const own = names && Object.hasOwn(names, room.id) ? names[room.id] : undefined;
  return typeof own === 'string' && own !== '' ? own : room.name;
}

export function cleanRoomNames(
  raw: unknown,
  rooms: ReadonlyMap<string, string> | Iterable<{ id: string; name: string }>,
): RoomNames {
  const defaults =
    rooms instanceof Map
      ? (rooms as ReadonlyMap<string, string>)
      : new Map([...(rooms as Iterable<{ id: string; name: string }>)].map((r) => [r.id, r.name]));
  const out: RoomNames = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const fallback = defaults.get(id);
    if (fallback === undefined) continue;
    const checked = checkRoomName(value, fallback);
    if (checked.ok && checked.name !== null) out[id] = checked.name;
  }
  return out;
}

export function applyRoomNameEdits(
  current: Readonly<RoomNames>,
  edits: Readonly<RoomNameEdits>,
): RoomNames {
  const out: RoomNames = { ...current };
  for (const [id, name] of Object.entries(edits)) {
    if (name === null) delete out[id];
    else out[id] = name;
  }
  return out;
}

export function sameRoomNames(
  a: Readonly<RoomNames> | null | undefined,
  b: Readonly<RoomNames> | null | undefined,
): boolean {
  const ka = Object.keys(a ?? {});
  const kb = Object.keys(b ?? {});
  return ka.length === kb.length && ka.every((k) => (a ?? {})[k] === (b ?? {})[k]);
}
