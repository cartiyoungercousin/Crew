export type Mood = 'calm' | 'focused' | 'attentive' | 'late-night';
export type PlaylistMood = Exclude<Mood, 'attentive'>;

export interface OfficeSummary {
  agents: number;
  // Agents mid-turn (including ones waiting for an approval: the attentive dip covers that).
  working: number;
  pendingApprovals: number;
}

export const NIGHT_START_HOUR = 19;
export const NIGHT_END_HOUR = 6;
export const DEFAULT_HOLD_MS = 10_000;
/** Working agents at which the energy dial is fully open */
export const FULL_ENERGY_WORKING = 5;
export const BUSY_WORKING = 2;

/** Real clock: 19:00 up to 06:00 is night */
export function isNightHour(hour: number): boolean {
  return hour >= NIGHT_START_HOUR || hour < NIGHT_END_HOUR;
}

// 0 when nothing is happening, 1 when five or more agents are busy.
export function energyFor(working: number): number {
  return Math.min(1, Math.max(0, working / FULL_ENERGY_WORKING));
}

export interface MoodSelection {
  /** The mood by the table in ART_PASS (attentive wins while an approval is pending) */
  mood: Mood;
  playlist: PlaylistMood;
  attentive: boolean;
  busy: boolean;
  energy: number;
  working: number;
  night: boolean;
}

export function selectMood(summary: OfficeSummary, hour: number): MoodSelection {
  const night = isNightHour(hour);
  const working = Math.max(0, summary.working);
  const playlist: PlaylistMood = night ? 'late-night' : working > 0 ? 'focused' : 'calm';
  const attentive = summary.pendingApprovals > 0;
  return {
    mood: attentive ? 'attentive' : playlist,
    playlist,
    attentive,
    busy: playlist === 'focused' && working >= BUSY_WORKING,
    energy: energyFor(working),
    working,
    night,
  };
}

export interface MoodFrame {
  playlist: PlaylistMood;
  busy: boolean;
  attentive: boolean;
  // Immediate: the continuous filter / level dial.
  energy: number;
  working: number;
  night: boolean;
  changed: boolean;
}

export class MoodMachine {
  private committed: { playlist: PlaylistMood; busy: boolean } | null = null;
  private candidateKey: string | null = null;
  private candidateSince = 0;

  constructor(private readonly holdMs: number = DEFAULT_HOLD_MS) {}

  private static key(sel: { playlist: PlaylistMood; busy: boolean }): string {
    return `${sel.playlist}:${sel.busy ? 'busy' : 'solo'}`;
  }

  update(summary: OfficeSummary, hour: number, nowMs: number): MoodFrame {
    const sel = selectMood(summary, hour);
    let changed = false;
    if (!this.committed) {
      this.committed = { playlist: sel.playlist, busy: sel.busy };
      changed = true;
    } else {
      const committedKey = MoodMachine.key(this.committed);
      const wantedKey = MoodMachine.key(sel);
      if (wantedKey === committedKey) {
        this.candidateKey = null;
      } else if (this.candidateKey !== wantedKey) {
        this.candidateKey = wantedKey;
        this.candidateSince = nowMs;
      } else if (nowMs - this.candidateSince >= this.holdMs) {
        this.committed = { playlist: sel.playlist, busy: sel.busy };
        this.candidateKey = null;
        changed = true;
      }
    }
    return {
      playlist: this.committed.playlist,
      busy: this.committed.busy,
      attentive: sel.attentive,
      energy: sel.energy,
      working: sel.working,
      night: sel.night,
      changed,
    };
  }

  reset(): void {
    this.committed = null;
    this.candidateKey = null;
  }
}

/** The audio-relevant settings (a subset of SettingsValues) */
export interface AudioLevels {
  master: number;
  music: number;
  sfx: number;
  voice: number;
  muted: boolean;
  musicInDeskMode: boolean;
}

export function musicAllowed(levels: AudioLevels, deskMode: boolean): boolean {
  if (levels.muted || levels.master <= 0 || levels.music <= 0) return false;
  return !deskMode || levels.musicInDeskMode;
}

export function sfxAllowed(levels: AudioLevels): boolean {
  return !levels.muted && levels.master > 0 && levels.sfx > 0;
}
