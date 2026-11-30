import { replyPreview, type QuickReply } from '@shared/quickChat';

export interface BubbleFailureTarget {
  agentId: string;
  agentName: string;
  isOpen: () => boolean;
  showError: (reason: string) => void;
  note: (reply: QuickReply) => void;
  now?: () => number;
}

export function reportBubbleFailure(reason: string, target: BubbleFailureTarget): void {
  if (target.isOpen()) {
    target.showError(reason);
    return;
  }
  target.note({
    agentId: target.agentId,
    agentName: target.agentName,
    kind: 'error',
    text: replyPreview(`Your message was not sent. ${reason}`),
    ts: (target.now ?? Date.now)(),
  });
}
