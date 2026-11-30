import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Call } from '@shared/calls';

// Electron's Notification, faked: what was shown, with which title and line.
const shown: { title: string; body: string; urgency?: string }[] = [];
vi.mock('electron', () => ({
  Notification: class {
    static isSupported = () => true;
    constructor(private readonly o: { title: string; body: string; urgency?: string }) {}
    on() {}
    show() {
      shown.push(this.o);
    }
    close() {}
  },
}));

import {
  MAX_HELD_NOTIFICATIONS,
  callNotice,
  callNoticeKey,
  heldNotifications,
  showAgentNotification,
  showCallNotification,
} from './callNotification';

const call = (over: Partial<Call> = {}): Call => ({
  id: 'call-1',
  agentId: 'scout',
  agentName: 'Scout',
  category: 'dangerApproval',
  severity: 'critical',
  text: 'Scout needs an answer: a risky Bash request has waited 5 minutes',
  since: 1,
  ref: 'req-1',
  ...over,
});

beforeEach(() => {
  shown.length = 0;
});

describe('a notification waiting in the notification centre', () => {
  it('is held on to, so a click hours later still opens Crew; the oldest ones are let go', () => {
    const before = heldNotifications();
    showAgentNotification({ title: 'Scout', body: 'Finished' }, () => undefined);
    expect(heldNotifications()).toBe(before + 1);
    for (let i = 0; i < 60; i++) showAgentNotification({ title: 't', body: 'b' }, () => undefined);
    expect(heldNotifications()).toBe(MAX_HELD_NOTIFICATIONS);
  });
});

describe('call notifications', () => {
  it('the title names the agent and its room; the line is the call sentence', () => {
    expect(callNotice(call(), 'web-app')).toEqual({
      title: 'Scout in web-app',
      body: 'Scout needs an answer: a risky Bash request has waited 5 minutes',
    });
    showCallNotification(call(), 'web-app', () => undefined);
    expect(shown).toEqual([
      {
        title: 'Scout in web-app',
        body: 'Scout needs an answer: a risky Bash request has waited 5 minutes',
        urgency: 'critical',
      },
    ]);
    expect(shown[0]!.title).not.toBe('Crew');
  });

  it('keys a call by agent, category and the request it ties to', () => {
    expect(callNoticeKey(call())).toEqual({
      agentId: 'scout',
      state: 'call:dangerApproval',
      ref: 'req-1',
    });
    expect(callNoticeKey(call({ category: 'usageLimit', ref: undefined }))).toEqual({
      agentId: 'scout',
      state: 'call:usageLimit',
    });
  });
});
