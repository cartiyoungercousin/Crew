import {
  buildCron,
  defaultPicker,
  describeSchedule,
  describeTrigger,
  type Trigger,
} from './workflowTriggers';

/** One line for a trigger, with schedules in the picker's words ("Weekdays at 9:00") */
export const triggerSentence = (trigger: Trigger): string =>
  trigger.kind === 'schedule' ? describeSchedule(trigger.cron) : describeTrigger(trigger);

export type TriggerOptionId =
  | 'manual'
  | 'schedule'
  | 'tests_red'
  | 'tests_green'
  | 'folder'
  | 'branch'
  | 'review_accepted'
  | 'review_sent_back'
  | 'review_new'
  | 'terminal'
  | 'task'
  | 'github_issue'
  | 'github_pr'
  | 'github_ci'
  | 'linear';

export interface TriggerOption {
  id: TriggerOptionId;
  label: string;
  // One short line shown under the menu.
  hint: string;
  needsIntegration: boolean;
  group:
    'Start it yourself' | 'On a schedule' | 'When something happens here' | 'Needs an integration';
}

export const TRIGGER_OPTIONS: readonly TriggerOption[] = [
  {
    id: 'manual',
    label: 'Manual',
    hint: 'You press Run, or drop a card on the whiteboard.',
    needsIntegration: false,
    group: 'Start it yourself',
  },
  {
    id: 'schedule',
    label: 'On a schedule',
    hint: 'At set times, while Crew is open.',
    needsIntegration: false,
    group: 'On a schedule',
  },
  {
    id: 'tests_red',
    label: 'Tests go red',
    hint: 'When a test run fails.',
    needsIntegration: false,
    group: 'When something happens here',
  },
  {
    id: 'tests_green',
    label: 'Tests go green',
    hint: 'When a test run passes.',
    needsIntegration: false,
    group: 'When something happens here',
  },
  {
    id: 'folder',
    label: 'A folder changes',
    hint: 'A file changed in a folder (waits 30 seconds).',
    needsIntegration: false,
    group: 'When something happens here',
  },
  {
    id: 'branch',
    label: 'A branch is updated',
    hint: 'A local git branch moved.',
    needsIntegration: false,
    group: 'When something happens here',
  },
  {
    id: 'review_accepted',
    label: 'A review is accepted',
    hint: 'You accepted work on the review desk.',
    needsIntegration: false,
    group: 'When something happens here',
  },
  {
    id: 'review_sent_back',
    label: 'A review is sent back',
    hint: 'You sent work back on the review desk.',
    needsIntegration: false,
    group: 'When something happens here',
  },
  {
    id: 'review_new',
    label: 'New work to review',
    hint: 'The review desk got a new item.',
    needsIntegration: false,
    group: 'When something happens here',
  },
  {
    id: 'terminal',
    label: 'A terminal session ends',
    hint: 'A session in your own terminal finished.',
    needsIntegration: false,
    group: 'When something happens here',
  },
  {
    id: 'task',
    label: 'An agent finishes a task',
    hint: 'A task card was completed.',
    needsIntegration: false,
    group: 'When something happens here',
  },
  {
    id: 'github_issue',
    label: 'GitHub issue labelled',
    hint: 'Needs the GitHub integration.',
    needsIntegration: true,
    group: 'Needs an integration',
  },
  {
    id: 'github_pr',
    label: 'GitHub pull request opened',
    hint: 'Needs the GitHub integration.',
    needsIntegration: true,
    group: 'Needs an integration',
  },
  {
    id: 'github_ci',
    label: 'GitHub CI failed',
    hint: 'Needs the GitHub integration.',
    needsIntegration: true,
    group: 'Needs an integration',
  },
  {
    id: 'linear',
    label: 'Linear',
    hint: 'Needs the Linear integration, later.',
    needsIntegration: true,
    group: 'Needs an integration',
  },
];

export const optionInfo = (id: TriggerOptionId): TriggerOption =>
  TRIGGER_OPTIONS.find((o) => o.id === id) ?? TRIGGER_OPTIONS[0]!;

export function optionOf(trigger: Trigger): TriggerOptionId {
  switch (trigger.kind) {
    case 'manual':
      return 'manual';
    case 'schedule':
      return 'schedule';
    case 'tests':
      return trigger.on === 'red' ? 'tests_red' : 'tests_green';
    case 'folder':
      return 'folder';
    case 'branch':
      return 'branch';
    case 'review':
      return trigger.on === 'accepted'
        ? 'review_accepted'
        : trigger.on === 'sent_back'
          ? 'review_sent_back'
          : 'review_new';
    case 'terminal':
      return 'terminal';
    case 'task':
      return 'task';
    case 'github':
      return trigger.event === 'issue_labelled'
        ? 'github_issue'
        : trigger.event === 'pr_opened'
          ? 'github_pr'
          : 'github_ci';
    case 'linear':
      return 'linear';
  }
}

export function triggerFromOption(id: TriggerOptionId, previous: Trigger, room: string): Trigger {
  switch (id) {
    case 'manual':
      return { kind: 'manual' };
    case 'schedule':
      return previous.kind === 'schedule'
        ? previous
        : { kind: 'schedule', cron: buildCron(defaultPicker('weekdays')) };
    case 'tests_red':
      return { kind: 'tests', on: 'red' };
    case 'tests_green':
      return { kind: 'tests', on: 'green' };
    case 'folder':
      return previous.kind === 'folder' ? previous : { kind: 'folder', path: room, glob: '' };
    case 'branch':
      return previous.kind === 'branch' ? previous : { kind: 'branch', repo: room, branch: '' };
    case 'review_accepted':
      return { kind: 'review', on: 'accepted' };
    case 'review_sent_back':
      return { kind: 'review', on: 'sent_back' };
    case 'review_new':
      return { kind: 'review', on: 'new' };
    case 'terminal':
      return { kind: 'terminal' };
    case 'task':
      return previous.kind === 'task' ? previous : { kind: 'task', lane: '' };
    case 'github_issue':
      return {
        kind: 'github',
        event: 'issue_labelled',
        label: previous.kind === 'github' ? previous.label : '',
      };
    case 'github_pr':
      return {
        kind: 'github',
        event: 'pr_opened',
        label: previous.kind === 'github' ? previous.label : '',
      };
    case 'github_ci':
      return {
        kind: 'github',
        event: 'ci_failed',
        label: previous.kind === 'github' ? previous.label : '',
      };
    case 'linear':
      return { kind: 'linear', event: previous.kind === 'linear' ? previous.event : '' };
  }
}

// the menu groups in order, each with its choices.
export function triggerGroups(): { title: TriggerOption['group']; options: TriggerOption[] }[] {
  const out: { title: TriggerOption['group']; options: TriggerOption[] }[] = [];
  for (const option of TRIGGER_OPTIONS) {
    const group = out.find((g) => g.title === option.group);
    if (group) group.options.push(option);
    else out.push({ title: option.group, options: [option] });
  }
  return out;
}
