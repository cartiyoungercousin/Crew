import { describe, expect, it } from 'vitest';
import {
  CALL_CATEGORIES,
  CATEGORY_LABEL,
  CATEGORY_SETTING,
  CATEGORY_SHORT,
  RING_CHIRPS,
  callKey,
  callText,
  compareCalls,
  notificationSeverity,
  type Call,
} from './calls';
import { SETTING_DEFAULTS } from './settings';

const call = (over: Partial<Call>): Call => ({
  id: 'c',
  agentId: 'a',
  agentName: 'Maya',
  category: 'slowApproval',
  severity: 'important',
  text: '',
  since: 0,
  ...over,
});

describe('call text', () => {
  it('is a fixed sentence with the name, the tool and the minutes filled in', () => {
    expect(callText('slowApproval', { name: 'Maya', minutes: 10 })).toBe(
      'Maya needs an answer: an approval has waited 10 minutes',
    );
    expect(callText('slowApproval', { name: 'Maya', minutes: 1 })).toBe(
      'Maya needs an answer: an approval has waited 1 minute',
    );
    expect(callText('dangerApproval', { name: 'Leo', tool: 'Bash', minutes: 2 })).toBe(
      'Leo needs an answer: a risky Bash request has waited 2 minutes',
    );
    expect(callText('toolFailures', { name: 'Maya', tool: 'Edit', count: 3 })).toBe(
      'Maya: Edit failed 3 times in a row',
    );
    expect(callText('collision', { name: 'Maya', other: 'Leo', file: 'app.ts' })).toBe(
      'Maya and Leo both changed app.ts',
    );
    expect(callText('offTrack', { name: 'Maya', reason: 'Stalled for 10 minutes' })).toBe(
      'Maya looks off track: Stalled for 10 minutes',
    );
    expect(callText('offTrack', { name: 'Maya' })).toBe('Maya looks off track');
  });

  it('has a sentence for every category, and each names the agent', () => {
    for (const category of CALL_CATEGORIES) {
      const text = callText(category, {
        name: 'Maya',
        other: 'Leo',
        tool: 'Bash',
        minutes: 3,
        count: 3,
      });
      expect(text, category).toContain('Maya');
      expect(text, category).not.toMatch(/undefined|NaN/);
      expect(CATEGORY_SHORT[category]).not.toBe('');
      expect(CATEGORY_LABEL[category].title).not.toBe('');
      // sentence case in Settings: no title-case words
      expect(CATEGORY_LABEL[category].title).toMatch(/^[A-Z][^A-Z]*$/);
    }
  });

  it('every category has a boolean setting, on by default', () => {
    for (const category of CALL_CATEGORIES) {
      expect(SETTING_DEFAULTS[CATEGORY_SETTING[category]]).toBe(true);
    }
  });
});

describe('call order', () => {
  it('puts critical first, then the one that has waited longest', () => {
    const list = [
      call({ id: 'late', since: 30 }),
      call({ id: 'info', severity: 'info', since: 1 }),
      call({ id: 'crit', severity: 'critical', since: 99 }),
      call({ id: 'early', since: 10 }),
    ].sort(compareCalls);
    expect(list.map((c) => c.id)).toEqual(['crit', 'early', 'late', 'info']);
  });

  it('keys on one agent and one category', () => {
    expect(callKey('a1', 'collision')).not.toBe(callKey('a1', 'guardBlock'));
    expect(callKey('a1', 'collision')).not.toBe(callKey('a2', 'collision'));
  });

  it('rates the notifications that block Claude Code as important and the rest as info', () => {
    expect(notificationSeverity('permission_prompt')).toBe('important');
    expect(notificationSeverity('elicitation_dialog')).toBe('important');
    expect(notificationSeverity('idle_prompt')).toBe('info');
    expect(notificationSeverity(undefined)).toBe('info');
  });

  it('rings a few times and then stops', () => {
    expect(RING_CHIRPS).toBeGreaterThan(1);
    expect(RING_CHIRPS).toBeLessThanOrEqual(6);
  });
});
