import { describe, expect, it } from 'vitest';
import {
  TRIGGER_OPTIONS,
  optionInfo,
  optionOf,
  triggerFromOption,
  triggerGroups,
  type TriggerOptionId,
} from './workflowTriggerOptions';
import {
  describeTrigger,
  triggerNeedsIntegration,
  triggerProblem,
  type Trigger,
} from './workflowTriggers';

const MANUAL: Trigger = { kind: 'manual' };

describe('the trigger editor menu', () => {
  it('every choice makes a trigger that is valid (the schedule starts on weekdays at 9:00) and maps back to itself', () => {
    for (const option of TRIGGER_OPTIONS) {
      const filled = triggerFromOption(option.id, MANUAL, 'C:/rooms/demo');
      if (filled.kind === 'github' || filled.kind === 'linear') {
        // These two need the user to fill in the label or event; they are only "needs integration".
        expect(optionOf(filled)).toBe(option.id);
        continue;
      }
      expect(triggerProblem(filled), option.id).toBeNull();
      expect(optionOf(filled), option.id).toBe(option.id);
    }
    expect(triggerFromOption('schedule', MANUAL, '')).toEqual({
      kind: 'schedule',
      cron: '0 9 * * 1-5',
    });
  });

  it('marks exactly GitHub and Linear as needing an integration, in step with the engine', () => {
    for (const option of TRIGGER_OPTIONS) {
      const trigger = triggerFromOption(option.id, MANUAL, '');
      expect(option.needsIntegration, option.id).toBe(triggerNeedsIntegration(trigger));
    }
    expect(TRIGGER_OPTIONS.filter((o) => o.needsIntegration).map((o) => o.id)).toEqual([
      'github_issue',
      'github_pr',
      'github_ci',
      'linear',
    ]);
  });

  it('keeps what the owner typed when the same kind is chosen again, and starts a folder in the room', () => {
    const folder: Trigger = { kind: 'folder', path: 'C:/x', glob: 'src/**' };
    expect(triggerFromOption('folder', folder, 'C:/room')).toBe(folder);
    expect(triggerFromOption('folder', MANUAL, 'C:/room')).toEqual({
      kind: 'folder',
      path: 'C:/room',
      glob: '',
    });
    const schedule: Trigger = { kind: 'schedule', cron: '0 16 * * 5' };
    expect(triggerFromOption('schedule', schedule, '')).toBe(schedule);
    const label: Trigger = { kind: 'github', event: 'issue_labelled', label: 'crew' };
    expect(triggerFromOption('github_ci', label, '')).toEqual({
      kind: 'github',
      event: 'ci_failed',
      label: 'crew',
    });
  });

  it('reads tests and review triggers as the right two or three choices', () => {
    const cases: [Trigger, TriggerOptionId][] = [
      [{ kind: 'tests', on: 'red' }, 'tests_red'],
      [{ kind: 'tests', on: 'green' }, 'tests_green'],
      [{ kind: 'review', on: 'accepted' }, 'review_accepted'],
      [{ kind: 'review', on: 'sent_back' }, 'review_sent_back'],
      [{ kind: 'review', on: 'new' }, 'review_new'],
      [{ kind: 'task', lane: 'todo', requireNext: true }, 'task'],
    ];
    for (const [trigger, id] of cases) expect(optionOf(trigger)).toBe(id);
  });

  it('groups the choices in four groups and gives each a short label and a hint', () => {
    const groups = triggerGroups();
    expect(groups.map((g) => g.title)).toEqual([
      'Start it yourself',
      'On a schedule',
      'When something happens here',
      'Needs an integration',
    ]);
    expect(groups.flatMap((g) => g.options)).toHaveLength(TRIGGER_OPTIONS.length);
    for (const o of TRIGGER_OPTIONS) {
      expect(o.label.split(' ').length, o.label).toBeLessThanOrEqual(5);
      expect(o.hint.length).toBeGreaterThan(0);
      expect(describeTrigger(triggerFromOption(o.id, MANUAL, 'C:/r'))).toBeTruthy();
    }
    expect(optionInfo('tests_red').label).toBe('Tests go red');
  });
});
