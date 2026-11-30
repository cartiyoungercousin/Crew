// "Copy status": the Dashboard's rows right now as plain text on the clipboard

import { buildDashboard, startOfDay } from '@shared/dashboard';
import { statusText } from '@shared/statusText';
import { agentStore } from '../../../../shared/agentStore';
import { offTrackStore } from '../../../../shared/offTrackStore';
import { roomStore } from '../../../../shared/roomStores';
import { timelineStore } from '../../../../shared/timelineStore';
import { reviewStore } from '../../../../shared/utilityStores';
import { observedClocks } from '../agentClocks';

export function currentStatusText(now = Date.now()): string {
  const dashboard = buildDashboard({
    agents: agentStore.getSnapshot(),
    rooms: roomStore.getSnapshot(),
    timeline: timelineStore.getSnapshot(),
    reviews: reviewStore.getSnapshot(),
    observed: observedClocks(),
    offTrack: offTrackStore.getSnapshot(),
    dayStart: startOfDay(now),
  });
  return statusText(dashboard, now);
}

export async function copyStatus(): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(currentStatusText());
    return true;
  } catch {
    return false;
  }
}
