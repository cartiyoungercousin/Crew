import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PendingApproval } from '@shared/agent';
import { ANSWER_SETTLE_MS } from '@shared/answerGate';
import { fakeDomGlobals, FakeElement } from '../../shared/fakeDomTestKit';
import { ApprovalBubble } from './ApprovalBubble';

const request = (id: string, extra: Partial<PendingApproval> = {}): PendingApproval => ({
  requestId: id,
  toolUseId: id,
  tool: 'Bash',
  kind: 'command',
  target: 'npm test',
  workspace: '/ws',
  alwaysAllowKey: null,
  ts: 1,
  ...extra,
});

let answered: string[];
let opened: number;
let bubble: ApprovalBubble;

const part = (name: string) => (bubble.element as unknown as FakeElement).find(name)!;

beforeEach(() => {
  vi.useFakeTimers();
  for (const [name, value] of Object.entries(fakeDomGlobals())) vi.stubGlobal(name, value);
  answered = [];
  opened = 0;
  bubble = new ApprovalBubble(new FakeElement('div') as unknown as HTMLElement, '#fff', {
    allow: (id) => answered.push(`allow ${id}`),
    deny: (id) => answered.push(`deny ${id}`),
    more: () => opened++,
  });
});

afterEach(() => {
  bubble.dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('one click answers one request', () => {
  it('a short command is one click', () => {
    bubble.setApproval([request('A')]);
    expect(part('ab-allow').textContent).toBe('Allow');
    expect(part('ab-allow').disabled).toBe(false);
    part('ab-allow').click();
    expect(answered).toEqual(['allow A']);
  });

  it('the second click of a double-click does not answer the next request unread', () => {
    const two = [request('A'), request('B', { target: 'rm -rf build' })];
    bubble.setApproval(two);
    part('ab-allow').click();
    bubble.setApproval(two.slice(1)); // main took A off the list
    vi.advanceTimersByTime(80);
    part('ab-allow').click();
    expect(answered).toEqual(['allow A']);
    expect(part('ab-allow').disabled).toBe(true); // and it looks it
    expect(part('ab-deny').disabled).toBe(true);
    vi.advanceTimersByTime(ANSWER_SETTLE_MS);
    expect(part('ab-allow').disabled).toBe(false);
    part('ab-allow').click();
    expect(answered).toEqual(['allow A', 'allow B']);
  });

  it('a request that takes its place on screen (answered in the terminal) waits too', () => {
    bubble.setApproval([request('A')]);
    bubble.setApproval([request('B')]);
    part('ab-deny').click();
    expect(answered).toEqual([]);
    vi.advanceTimersByTime(ANSWER_SETTLE_MS);
    part('ab-deny').click();
    expect(answered).toEqual(['deny B']);
  });

  it('never answers the same request twice, even before main takes it off', () => {
    bubble.setApproval([request('A')]);
    part('ab-allow').click();
    vi.advanceTimersByTime(ANSWER_SETTLE_MS * 2);
    part('ab-allow').click();
    part('ab-deny').click();
    expect(answered).toEqual(['allow A']);
  });
});

describe('what the bubble cannot show whole', () => {
  const cases: [string, Partial<PendingApproval>][] = [
    ['a long command', { target: `npm test && ${'x'.repeat(80)} && rm -rf ~` }],
    ['several lines', { target: 'cd a\nrm -rf b' }],
    ['an edit', { tool: 'Edit', kind: 'edit', target: 'a.ts', detail: 'Replace\na\n\nwith\nb' }],
    [
      'an unknown tool',
      { tool: 'mcp__tracker__create_issue', kind: 'other', target: '', detail: '{}' },
    ],
  ];
  for (const [name, extra] of cases) {
    it(`${name}: the button says Review, opens the chat and answers nothing`, () => {
      bubble.setApproval([request('A', extra)]);
      expect(part('ab-allow').textContent).toBe('Review');
      expect(part('ab-note').textContent).not.toBe('');
      expect(part('ab-note').style.display).toBe('');
      part('ab-allow').click();
      expect(opened).toBe(1);
      expect(answered).toEqual([]);
      part('ab-deny').click(); // refusing needs no reading
      expect(answered).toEqual(['deny A']);
    });
  }

  it('goes back to Allow for the next short one, and names an MCP tool plainly', () => {
    bubble.setApproval([
      request('A', { kind: 'other', tool: 'mcp__tracker__list', target: '', detail: '{}' }),
    ]);
    expect(part('ab-title').textContent).toBe('Use tracker: list?');
    bubble.setApproval([request('B')]);
    expect(part('ab-allow').textContent).toBe('Allow');
    expect(part('ab-note').style.display).toBe('none');
  });
});
