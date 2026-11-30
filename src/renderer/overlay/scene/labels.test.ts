import { describe, expect, it } from 'vitest';
import {
  IDLE_FADE_AFTER,
  declutter,
  formatWait,
  labelOpacity,
  planBuddyLabel,
  statusText,
  type BuddyFacts,
} from './labels';

describe('statusText: at most three words, no "Waiting:" prefix', () => {
  it('keeps short statuses and drops the "Waiting:" prefix', () => {
    expect(statusText('editing', 'Editing src/app.ts', false)).toBe('Editing src/app.ts');
    expect(statusText('needs_approval', 'Waiting: edit app.ts', true)).toBe('edit app.ts?');
  });
  it('cuts to three words and 28 characters', () => {
    expect(statusText('thinking', 'Thinking about the best way to do it', false)).toBe(
      'Thinking about the…',
    );
    expect(
      statusText('editing', 'Editing a-very-long-file-name-that-keeps-going.tsx', false).length,
    ).toBeLessThanOrEqual(28);
  });
  it('falls back to the state text for an empty label', () => {
    expect(statusText('idle', '', false)).toBe('Idle');
  });
  it('only drops the "Waiting:" prefix (with its colon), never the first word of a sentence', () => {
    // these used to read "on 7 helpers" and "in the terminal…"
    expect(statusText('thinking', 'Waiting on 7 helpers', false)).toBe('Waiting on 7…');
    expect(statusText('thinking', 'Waiting in the terminal', false)).toBe('Waiting in the…');
    expect(statusText('thinking', 'Waiting for you in the terminal', false)).toBe(
      'Waiting for you…',
    );
    expect(statusText('needs_approval', 'Waiting: edit app.ts', true)).toBe('edit app.ts?');
    expect(statusText('needs_approval', 'waiting:   run tests', true)).toBe('run tests?');
  });
});

describe('planBuddyLabel (the strip says as little as it can)', () => {
  const facts = (over: Partial<BuddyFacts> = {}): BuddyFacts => ({
    helper: false,
    name: 'release-prep',
    visual: 'thinking',
    label: 'Thinking…',
    needsApproval: false,
    ringing: false,
    peeked: false,
    helpers: 0,
    ...over,
  });
  it('a helper that is fine is only a dot', () => {
    const p = planBuddyLabel(facts({ helper: true, name: 'Parser: edge cases and tests' }));
    expect(p).toMatchObject({ dotOnly: true, name: '', status: '', chip: '' });
  });
  it('the cursor on a helper brings its task and what it does, not "Thinking…"', () => {
    const idle = planBuddyLabel(
      facts({ helper: true, name: 'Parser: edge cases and tests', peeked: true }),
    );
    expect(idle).toMatchObject({ dotOnly: false, name: 'Parser: edge cases…', status: '' });
    const reading = planBuddyLabel(
      facts({
        helper: true,
        name: 'Migrate settings to the new schema',
        visual: 'reading',
        label: 'Reading settings.ts',
        peeked: true,
      }),
    );
    expect(reading).toMatchObject({ name: 'Migrate settings…', status: 'Reading settings.ts' });
  });
  it('a helper that hit an error says so without the cursor', () => {
    const p = planBuddyLabel(
      facts({ helper: true, name: 'Triage the flaky tests', visual: 'error', label: 'Failed' }),
    );
    expect(p.dotOnly).toBe(false);
    expect(p.strong).toBe(true);
    expect(p.status).toBe('Failed');
  });
  it('a lead is its name and how many helpers it has, not "Waiting on 7 helpers"', () => {
    const p = planBuddyLabel(facts({ label: 'Waiting on 7 helpers', helpers: 7 }));
    expect(p).toMatchObject({
      name: 'release-prep',
      chip: '7 helpers',
      status: '',
      dotOnly: false,
    });
  });
  it('a lead keeps a status that adds something, whole, without the broken last word of its name', () => {
    const p = planBuddyLabel(
      facts({
        name: 'Visual design pass with music refer…',
        label: 'Waiting in the terminal (a prompt, or a tool still running)',
      }),
    );
    // the name gives up some room for the words after it: one cut, and the words whole
    expect(p.name).toBe('Visual design pass…');
    expect(p.status).toBe('Waiting in the terminal');
    expect(planBuddyLabel(facts({ name: 'Visual design pass with music refer…' })).name).toBe(
      'Visual design pass with music…',
    );
    expect(p.name.match(/…/g)?.length).toBe(1);
    expect(p.status).not.toContain('…');
  });
  it('a lead that needs the owner always says it, with the question mark', () => {
    const p = planBuddyLabel(
      facts({ visual: 'needs_approval', label: 'Edit app.ts', needsApproval: true }),
    );
    expect(p.strong).toBe(true);
    expect(p.status).toBe('Edit app.ts?');
  });
  it('a ringing lead is strong even when its status is only the state', () => {
    expect(planBuddyLabel(facts({ ringing: true })).strong).toBe(true);
  });
});

describe('planBuddyLabel: an agent that looks off track is an amber dot, its words only with the cursor', () => {
  const facts = (over: Partial<BuddyFacts> = {}): BuddyFacts => ({
    helper: false,
    name: 'Scout',
    visual: 'running',
    label: 'Running `npm test`',
    needsApproval: false,
    ringing: false,
    peeked: false,
    helpers: 0,
    offTrack: 'Keeps failing',
    ...over,
  });
  it('is only the dot (and the usual quiet words) until the cursor rests on it', () => {
    const calm = planBuddyLabel(facts());
    expect(calm.offTrack).toBe(true);
    expect(calm.status).not.toBe('Keeps failing');
    const peeked = planBuddyLabel(facts({ peeked: true }));
    expect(peeked.status).toBe('Keeps failing');
    expect(peeked.offTrack).toBe(true);
  });
  it('a helper stays a dot, amber, and brings its words with the cursor', () => {
    const dot = planBuddyLabel(facts({ helper: true }));
    expect(dot.dotOnly).toBe(true);
    expect(dot.offTrack).toBe(true);
    expect(dot.status).toBe('');
    expect(planBuddyLabel(facts({ helper: true, peeked: true })).status).toBe('Keeps failing');
  });
  it('an approval wins: no amber, the approval words', () => {
    const p = planBuddyLabel(
      facts({ visual: 'needs_approval', label: 'Waiting: run npm test', needsApproval: true }),
    );
    expect(p.offTrack).toBe(false);
    expect(p.strong).toBe(true);
  });
  it('nothing special without an alert', () => {
    expect(planBuddyLabel(facts({ offTrack: null })).offTrack).toBe(false);
  });
  it('keeps its label up even when idle', () => {
    const base = {
      visual: 'idle' as const,
      needsApproval: false,
      idleFor: 60,
      hovered: false,
      selected: false,
    };
    expect(labelOpacity(base)).toBe(0);
    expect(labelOpacity({ ...base, offTrack: true })).toBe(1);
  });
});

describe('formatWait', () => {
  it('is m:ss', () => {
    expect(formatWait(0)).toBe('0:00');
    expect(formatWait(9.9)).toBe('0:09');
    expect(formatWait(125)).toBe('2:05');
    expect(formatWait(-3)).toBe('0:00');
  });
});

describe('labelOpacity (the label rules of the art direction)', () => {
  const base = {
    visual: 'idle' as const,
    needsApproval: false,
    idleFor: 0,
    hovered: false,
    selected: false,
  };
  it('idle buddies show the name at 0.6 opacity, fading to nothing after 10 s', () => {
    expect(labelOpacity({ ...base, idleFor: 2 })).toBe(0.6);
    expect(labelOpacity({ ...base, idleFor: IDLE_FADE_AFTER })).toBe(0.6);
    const fading = labelOpacity({ ...base, idleFor: IDLE_FADE_AFTER + 0.75 });
    expect(fading).toBeGreaterThan(0);
    expect(fading).toBeLessThan(0.6);
    expect(labelOpacity({ ...base, idleFor: IDLE_FADE_AFTER + 5 })).toBe(0);
  });
  it('comes back on hover or while the chat is open', () => {
    expect(labelOpacity({ ...base, idleFor: 60, hovered: true })).toBe(1);
    expect(labelOpacity({ ...base, idleFor: 60, selected: true })).toBe(1);
  });
  it('waiting and error labels are always visible', () => {
    expect(
      labelOpacity({ ...base, visual: 'needs_approval', needsApproval: true, idleFor: 999 }),
    ).toBe(1);
    expect(labelOpacity({ ...base, visual: 'error', idleFor: 999 })).toBe(1);
  });
  it('a working buddy shows its label', () => {
    expect(labelOpacity({ ...base, visual: 'editing' })).toBe(1);
  });
});

describe('declutter', () => {
  const box = (left: number, top: number) => ({ left, top, right: left + 80, bottom: top + 16 });
  it('leaves separate labels alone', () => {
    const out = declutter([box(0, 100), box(200, 100)]);
    expect(out[0]).toEqual(box(0, 100));
    expect(out[1]).toEqual(box(200, 100));
  });
  it('stacks overlapping labels upward, none on top of another', () => {
    const out = declutter([box(100, 100), box(110, 104), box(120, 98)]);
    for (let i = 0; i < out.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = out[i]!;
        const b = out[j]!;
        const hit = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        expect(hit, `${i} vs ${j}`).toBe(false);
      }
    }
    expect(out[0]).toEqual(box(100, 100)); // the first keeps its place
  });
});
