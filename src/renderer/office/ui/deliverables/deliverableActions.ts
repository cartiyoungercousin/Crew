// What the buttons of the Deliverables space do

import type { MarkCandidate } from '@shared/deliverables/ipc';
import type {
  DeliverableItem,
  DeliverableResult,
  DeliverableView,
} from '@shared/deliverables/types';

const api = () => window.crew.deliverables;

export const readView = (id: string): Promise<DeliverableView> => api().view(id);
export const readThumbnail = (id: string): Promise<string | null> => api().thumbnail(id);

export const openWithDefaultApp = (id: string): Promise<DeliverableResult> => api().open(id);
export const showInFolder = (id: string): Promise<DeliverableResult> => api().reveal(id);
export const copyPath = (id: string): Promise<DeliverableResult> => api().copyPath(id);
export const copyContents = (id: string): Promise<DeliverableResult> => api().copyText(id);

export const setPinned = (id: string, pinned: boolean): Promise<DeliverableResult> =>
  api().setPinned({ id, pinned });
export const setViewed = (id: string, viewed: boolean): Promise<DeliverableResult> =>
  api().setViewed({ id, viewed });
export const setHidden = (id: string, hidden: boolean): Promise<DeliverableResult> =>
  api().setHidden({ id, hidden });

export const markFile = (
  path: string,
  agentId?: string,
  turnId?: string,
): Promise<DeliverableResult> =>
  api().markFile({ path, ...(agentId ? { agentId } : {}), ...(turnId ? { turnId } : {}) });
export const pickFile = (roomId: string | null): Promise<DeliverableResult> =>
  api().pickFile({ roomId });
export const readCandidates = (): Promise<MarkCandidate[]> => api().candidates();

/** "Save reply as deliverable", from a chat message */
export const saveReplyMessage = (agentId: string, messageId: string): Promise<DeliverableResult> =>
  api().saveReply({ agentId, messageId });
export const saveReplyOfTurn = (agentId: string, turnId: string): Promise<DeliverableResult> =>
  api().saveReply({ agentId, turnId });

export function failureText(result: DeliverableResult): string | null {
  return result.ok ? null : result.error;
}

export type { DeliverableItem };
