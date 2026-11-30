// System notifications about an agent

import { Notification } from 'electron';
import type { Call } from '@shared/calls';
import { noticeTitle, type NoticeKey } from './noticeGate';

const held: Notification[] = [];
export const MAX_HELD_NOTIFICATIONS = 50;
export const heldNotifications = (): number => held.length;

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
  held.push(notification);
  if (held.length > MAX_HELD_NOTIFICATIONS) held.shift();
  return () => notification.close();
}

export function callNotice(call: Call, place: string | null): { title: string; body: string } {
  return { title: noticeTitle(call.agentName, place), body: call.text };
}

// what a call's notification is about: one agent, one kind of call, and the request or collision it
// ties to.
export function callNoticeKey(call: Call): NoticeKey {
  return {
    agentId: call.agentId,
    state: `call:${call.category}`,
    ...(call.ref !== undefined ? { ref: call.ref } : {}),
  };
}

// Show the notification for a call
export function showCallNotification(
  call: Call,
  place: string | null,
  onClick: () => void,
): (() => void) | void {
  return showAgentNotification({ ...callNotice(call, place), urgency: 'critical' }, onClick);
}
