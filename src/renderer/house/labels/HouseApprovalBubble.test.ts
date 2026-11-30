import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PendingApproval } from '@shared/agent';
import { ANSWER_SETTLE_MS } from '@shared/answerGate';
import { fakeDomGlobals, FakeElement } from '../../shared/fakeDomTestKit';
import { HouseApprovalBubble } from './HouseApprovalBubble';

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
let bubble: HouseApprovalBubble;

const part = (name: string) => (bubble.element as unknown as FakeElement).find(name)!;

beforeEach(() => {
  vi.useFakeTimers();
  for (const [name, value] of Object.entries(fakeDomGlobals())) vi.stubGlobal(name, value);
  answered = [];
  opened = 0;
  bubble = new HouseApprovalBubble(new FakeElement('div') as unknown as HTMLElement, '#fff', {
    allow: (id) => answered.push(`allow ${id}`),
    deny: (id) => answered.push(`deny ${id}`),
    openInOffice: () => opened++,
  });
});

afterEach(() => {
  bubble.dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the house bubble answers like the office's", () => {
  it('a double-click answers one request; the next one waits, shown disabled', () => {
    const two = [request('A'), request('B')];
    bubble.setApproval(two);
    part('ab-allow').click();
    bubble.setApproval(two.slice(1));
    part('ab-allow').click();
    expect(answered).toEqual(['allow A']);
    expect(part('ab-allow').disabled).toBe(true);
    vi.advanceTimersByTime(ANSWER_SETTLE_MS);
    part('ab-allow').click();
    expect(answered).toEqual(['allow A', 'allow B']);
  });

  it('shows a command its line under the question holds, with one click to allow', () => {
    const target = `npm run build -- --mode production ${'--flag '.repeat(10)}`.trim();
    bubble.setApproval([request('A', { target })]);
    expect(part('ab-exact').textContent).toBe(target);
    expect(part('ab-allow').textContent).toBe('Allow');
  });

  it('a longer one is cut where the eye can see it, and is reviewed in the office', () => {
    bubble.setApproval([request('A', { target: 'x'.repeat(400) })]);
    expect(part('ab-exact').textContent.endsWith('…')).toBe(true);
    expect(part('ab-allow').textContent).toBe('Review');
    part('ab-allow').click();
    expect(opened).toBe(1);
    expect(answered).toEqual([]);
  });

  it("an edit's text is only in the office, so it is reviewed there", () => {
    bubble.setApproval([
      request('A', {
        tool: 'Write',
        kind: 'edit',
        target: 'a.ts',
        detail: 'Writes 1 character:\nx',
      }),
    ]);
    expect(part('ab-allow').textContent).toBe('Review');
    expect(part('ab-note').textContent).not.toBe('');
  });
});
