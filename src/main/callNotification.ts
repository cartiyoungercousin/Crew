// System notifications about an agent

import { Notification } from 'electron';
import type { Call } from '@shared/calls';
import { noticeTitle, type NoticeKey } from './noticeGate';

export function showAgentNotification(
  notice: { title: string; body: string; urgency?: 'normal' | 'critical' },
  onClick: () => void,
): (() => void) | void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({
    title: notice.title,
    body: notice.body,
    ...(notice.urgency ? { urgency: notice.urgency } : {}),
  });
  notification.on('click', onClick);
  notification.show();
  return () => notification.close();
}

export function callNotice(call: Call, place: string | null): { title: string; body: string } {
  return { title: noticeTitle(call.agentName, place), body: call.text };
}

export function callNoticeKey(call: Call): NoticeKey {
  return {
    agentId: call.agentId,
    state: `call:${call.category}`,
    ...(call.ref !== undefined ? { ref: call.ref } : {}),
  };
}

export function showCallNotification(
  call: Call,
  place: string | null,
  onClick: () => void,
): (() => void) | void {
  return showAgentNotification({ ...callNotice(call, place), urgency: 'critical' }, onClick);
}
