// What each head label says, decided in one place so the room stays calm

import { helperCountText, labelStatus, withoutHelperClause } from '../../shared/labelText';

/** Up to this many helpers of one lead keep a quiet label of their own */
export const HELPER_LABELS_MAX = 2;

export interface LabelFacts {
  helper: boolean;
  visual: string;
  /** The raw status line of the agent */
  text: string;
  strong: boolean;
  engaged: boolean;
  /** A lead: its running helpers. A helper: how many helpers its lead has (itself included). */
  helpers: number;
  offTrack?: string | null;
  continues?: string | null;
}

export interface LabelPlan {
  show: boolean;
  text: string;
  /** "7 helpers" after a lead's name ('' = none) */
  chip: string;
  calm: boolean;
  // Gives way (fades out) where it would overlap another label, instead of being pushed away from
  // its character.
  fade: boolean;
  // The whole task title instead of the short name (a helper under the pointer).
  fullName: boolean;
  strong: boolean;
  // The agent looks off track: an amber "?" marks the label and its words stay whole (quieter than
  // `strong`).
  offTrack: boolean;
}

const plan = (over: Partial<LabelPlan>): LabelPlan => ({
  show: true,
  text: '',
  chip: '',
  calm: false,
  fade: false,
  fullName: false,
  strong: false,
  offTrack: false,
  ...over,
});

export function planLabel(f: LabelFacts): LabelPlan {
  if (f.helper) {
    if (f.strong) return plan({ text: labelStatus(f.text, true), strong: true });
    if (f.offTrack) return plan({ text: f.offTrack, offTrack: true });
    if (f.engaged) return plan({ text: labelStatus(f.text), fullName: true });
    if (f.visual === 'done') return plan({ fade: true });
    if (f.helpers <= HELPER_LABELS_MAX) return plan({ calm: true, fade: true });
    return plan({ show: false, fade: true });
  }
  const said = f.helpers > 0 ? withoutHelperClause(f.text) : f.text;
  const off = !f.strong && f.offTrack ? f.offTrack : null;
  return plan({
    text: off ?? (!f.strong && f.continues ? f.continues : labelStatus(said, f.strong)),
    chip: f.helpers > 0 ? helperCountText(f.helpers) : '',
    strong: f.strong,
    offTrack: off !== null,
  });
}

export function samePlan(a: LabelPlan | null, b: LabelPlan): boolean {
  return (
    a !== null &&
    a.show === b.show &&
    a.text === b.text &&
    a.chip === b.chip &&
    a.calm === b.calm &&
    a.fullName === b.fullName &&
    a.strong === b.strong &&
    a.offTrack === b.offTrack
  );
}
