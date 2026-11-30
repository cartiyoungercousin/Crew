// The system notification for a critical call (only when the user left "OS notification for
// critical calls" on)

import { Notification } from 'electron';
import type { Call } from '@shared/calls';

export function showCallNotification(call: Call, onClick: () => void): (() => void) | void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({
    title: call.agentName,
    body: call.text,
    urgency: 'critical',
  });
  notification.on('click', onClick);
  notification.show();
  return () => notification.close();
}
