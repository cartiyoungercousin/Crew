import { describe, expect, it } from 'vitest';
import type { TodoItem } from './events';
import {
  PLAN_COLLAPSE_AFTER,
  sameTodos,
  buildPlanView,
  isExpanded,
  planHeadline,
  planKeys,
  planLabel,
  planSummary,
} from './planChecklist';

const todo = (
  content: string,
  status: TodoItem['status'],
  extra: Partial<TodoItem> = {},
): TodoItem => ({
  content,
  status,
  ...extra,
});

describe('buildPlanView', () => {
  it('has nothing to pin without a plan', () => {
    expect(buildPlanView(undefined)).toBeNull();
    expect(buildPlanView([])).toBeNull();
  });

  it('counts done steps and finds the one in progress', () => {
    const view = buildPlanView([
      todo('Read the code', 'completed'),
      todo('Fix the bug', 'in_progress', { activeForm: 'Fixing the bug' }),
      todo('Run the tests', 'pending'),
    ])!;
    expect(view).toMatchObject({
      done: 1,
      total: 3,
      percent: 33,
      summary: '1/3 done',
      allDone: false,
      longList: false,
    });
    expect(view.current).toMatchObject({ content: 'Fix the bug', label: 'Fixing the bug' });
    expect(planHeadline(view)).toBe('Fixing the bug');
  });

  it('falls back to the first step not done when nothing is in progress', () => {
    const view = buildPlanView([
      todo('A', 'completed'),
      todo('B', 'pending'),
      todo('C', 'pending'),
    ])!;
    expect(view.current?.content).toBe('B');
  });

  it('is finished when every step is done', () => {
    const view = buildPlanView([todo('A', 'completed'), todo('B', 'completed')])!;
    expect(view).toMatchObject({ allDone: true, percent: 100, current: null, summary: '2/2 done' });
    expect(planHeadline(view)).toBe('All steps done');
  });

  it('shows the present-tense words only while a step runs', () => {
    expect(planLabel(todo('Run tests', 'in_progress', { activeForm: 'Running tests' }))).toBe(
      'Running tests',
    );
    expect(planLabel(todo('Run tests', 'pending', { activeForm: 'Running tests' }))).toBe(
      'Run tests',
    );
    expect(planLabel(todo('Run tests', 'in_progress'))).toBe('Run tests');
    expect(planLabel(todo('Run tests', 'completed', { activeForm: 'Running tests' }))).toBe(
      'Run tests',
    );
  });

  it('collapses a list longer than five steps', () => {
    const five = Array.from({ length: PLAN_COLLAPSE_AFTER }, (_, i) => todo(`s${i}`, 'pending'));
    expect(buildPlanView(five)!.longList).toBe(false);
    const six = [...five, todo('s5', 'pending')];
    const view = buildPlanView(six)!;
    expect(view.longList).toBe(true);
    const short = buildPlanView(five)!;
    expect(isExpanded(short, false)).toBe(true);
    expect(isExpanded(short, null)).toBe(true);
    expect(isExpanded(view, null)).toBe(false);
    expect(isExpanded(view, true)).toBe(true);
  });

  it('says "3/7 done"', () => {
    expect(planSummary(3, 7)).toBe('3/7 done');
  });
});

describe('sameTodos', () => {
  it('is true for a fresh copy of the same list, false for any change', () => {
    const a = [
      todo('A', 'pending', { id: '1' }),
      todo('B', 'in_progress', { activeForm: 'Doing B' }),
    ];
    const copy = JSON.parse(JSON.stringify(a)) as TodoItem[];
    expect(sameTodos(a, copy)).toBe(true);
    expect(sameTodos(a, a)).toBe(true);
    expect(sameTodos(a, [a[0]!, todo('B', 'completed', { activeForm: 'Doing B' })])).toBe(false);
    expect(sameTodos(a, [a[0]!])).toBe(false);
    expect(sameTodos(a, [todo('A', 'pending', { id: '2' }), a[1]!])).toBe(false);
    expect(sameTodos(a, [a[0]!, todo('B', 'in_progress', { activeForm: 'Doing it' })])).toBe(false);
    expect(sameTodos(undefined, [])).toBe(false);
    expect(sameTodos(undefined, undefined)).toBe(true);
  });
});

describe('planKeys: rows stay put when only a status changes', () => {
  it('uses the CLI task id when there is one', () => {
    const keys = planKeys([todo('A', 'pending', { id: '1' }), todo('B', 'pending', { id: '2' })]);
    expect(keys).toEqual(['id:1', 'id:2']);
    // a task that is renamed or finished keeps its key
    expect(planKeys([todo('A renamed', 'completed', { id: '1' })])).toEqual(['id:1']);
  });

  it('uses the words, numbered, for a TodoWrite list', () => {
    const before = planKeys([todo('Run tests', 'pending'), todo('Ship', 'pending')]);
    const after = planKeys([todo('Run tests', 'completed'), todo('Ship', 'in_progress')]);
    expect(after).toEqual(before);
  });

  it('keeps two steps with the same words apart', () => {
    const keys = planKeys([
      todo('Run tests', 'completed'),
      todo('Fix', 'pending'),
      todo('Run tests', 'pending'),
    ]);
    expect(new Set(keys).size).toBe(3);
  });

  it('gives a reordered list the same keys to the same steps', () => {
    const a = buildPlanView([todo('One', 'pending'), todo('Two', 'pending')])!;
    const b = buildPlanView([todo('Two', 'pending'), todo('One', 'pending')])!;
    expect(new Set(a.items.map((i) => i.key))).toEqual(new Set(b.items.map((i) => i.key)));
  });
});
