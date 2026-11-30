// How the windows read the list of off-track alerts

import type { OffTrackAlert, OffTrackKind } from './offTrack';

/** The tag on the Dashboard and the Board: amber, quiet next to an approval's red */
export const OFF_TRACK_TAG = 'Off track';

export const OFF_TRACK_SHORT: Readonly<Record<OffTrackKind, string>> = {
  failing: 'Keeps failing',
  circles: 'Going in circles',
  stalled: 'Stalled?',
  tokens: 'Using lots of tokens',
};

// The agent's own alert (not a helper's), or null.
export function alertOfAgent(
  alerts: readonly OffTrackAlert[],
  agentId: string,
): OffTrackAlert | null {
  return alerts.find((a) => a.agentId === agentId && a.helperId === undefined) ?? null;
}

/** A helper's alert, or null */
export function alertOfHelper(
  alerts: readonly OffTrackAlert[],
  agentId: string,
  helperId: string,
): OffTrackAlert | null {
  return alerts.find((a) => a.agentId === agentId && a.helperId === helperId) ?? null;
}

export function anyAlertOf(
  alerts: readonly OffTrackAlert[],
  agentId: string,
): OffTrackAlert | null {
  return alerts.find((a) => a.agentId === agentId) ?? null;
}
