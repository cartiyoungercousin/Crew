import { describe, expect, it } from 'vitest';
import { HELPER_LABELS_MAX, planLabel, samePlan, type LabelFacts } from './labelPlan';

const facts = (over: Partial<LabelFacts> = {}): LabelFacts => ({
  helper: false,
  visual: 'thinking',
  text: 'Thinking…',
  strong: false,
  engaged: false,
  helpers: 0,
  ...over,
});

describe('planLabel: a lead or an agent of its own', () => {
  it('says nothing after the name when the status only repeats the state', () => {
    const p = planLabel(facts());
    expect(p.show).toBe(true);
    expect(p.text).toBe('');
    expect(p.chip).toBe('');
  });
  it('keeps a status that adds something', () => {
    expect(planLabel(facts({ visual: 'editing', text: 'Editing cache.ts' })).text).toBe(
      'Editing cache.ts',
    );
    expect(
      planLabel(facts({ text: 'Waiting in the terminal (a prompt, or a tool still running)' }))
        .text,
    ).toBe('Waiting in the terminal');
  });
  it('says how many helpers it has once, not in the status as well', () => {
    const p = planLabel(facts({ visual: 'idle', text: 'Waiting on 7 helpers', helpers: 7 }));
    expect(p.chip).toBe('7 helpers');
    expect(p.text).toBe('');
    const rest = planLabel(
      facts({ visual: 'idle', text: 'Waiting on 2 helpers and a background command', helpers: 2 }),
    );
    expect(rest.chip).toBe('2 helpers');
    expect(rest.text).toBe('Waiting on a background command');
  });
  it('keeps the words of a label that needs the owner, even a bare state word', () => {
    const p = planLabel(facts({ visual: 'error', text: 'Error', strong: true }));
    expect(p.text).toBe('Error');
    expect(p.strong).toBe(true);
    expect(p.fade).toBe(false);
  });
  it('is never a quiet label that gives way', () => {
    expect(planLabel(facts()).fade).toBe(false);
  });
});

describe('planLabel: a helper with a character of its own', () => {
  const helper = (over: Partial<LabelFacts> = {}) => facts({ helper: true, ...over });

  it('is a quiet short name while its lead has only a couple of helpers', () => {
    for (let n = 1; n <= HELPER_LABELS_MAX; n++) {
      const p = planLabel(helper({ helpers: n }));
      expect(p.show, `${n} helpers`).toBe(true);
      expect(p.calm).toBe(true);
      expect(p.text).toBe('');
      expect(p.chip).toBe('');
      expect(p.fade).toBe(true);
    }
  });
  it('has no label at all once there are several: the lead says "N helpers"', () => {
    const p = planLabel(helper({ helpers: HELPER_LABELS_MAX + 1 }));
    expect(p.show).toBe(false);
    expect(planLabel(helper({ helpers: 7 })).show).toBe(false);
  });
  it('never repeats "Thinking…" or names its lead', () => {
    const p = planLabel(helper({ helpers: 1, text: 'Thinking…' }));
    expect(p.text).toBe('');
    expect(p.chip).toBe('');
  });
  it('comes back with the pointer: the whole title and what it does', () => {
    const p = planLabel(
      helper({ helpers: 7, engaged: true, visual: 'reading', text: 'Reading settings.ts' }),
    );
    expect(p.show).toBe(true);
    expect(p.fullName).toBe(true);
    expect(p.text).toBe('Reading settings.ts');
    expect(p.fade).toBe(false);
    expect(p.calm).toBe(false);
  });
  it('shows a helper that hit an error, in full, whatever the count', () => {
    const p = planLabel(helper({ helpers: 7, visual: 'error', text: 'Failed', strong: true }));
    expect(p.show).toBe(true);
    expect(p.text).toBe('Failed');
    expect(p.strong).toBe(true);
    expect(p.fade).toBe(false);
  });
  it('shows a helper that is done for the moments it takes to walk out', () => {
    const p = planLabel(helper({ helpers: 7, visual: 'done', text: 'Finished' }));
    expect(p.show).toBe(true);
    expect(p.text).toBe('');
  });
});

describe('samePlan', () => {
  it('is false for a label with no plan yet, and changes with what is said and only then', () => {
    const a = planLabel(facts({ text: 'Editing a.ts', visual: 'editing' }));
    expect(samePlan(null, a)).toBe(false);
    expect(samePlan(a, planLabel(facts({ text: 'Editing a.ts', visual: 'editing' })))).toBe(true);
    expect(samePlan(a, planLabel(facts({ text: 'Editing b.ts', visual: 'editing' })))).toBe(false);
    expect(samePlan(planLabel(facts()), planLabel(facts({ helpers: 3 })))).toBe(false);
  });
});

describe('planLabel: an agent that looks off track', () => {
  it('shows a short amber phrase over the quiet status', () => {
    const p = planLabel(
      facts({ visual: 'running', text: 'Running `npm test`', offTrack: 'Keeps failing' }),
    );
    expect(p.show).toBe(true);
    expect(p.text).toBe('Keeps failing');
    expect(p.offTrack).toBe(true);
    expect(p.strong).toBe(false); // quieter than an approval
    expect(p.calm).toBe(false);
  });
  it('shows the phrase for an agent whose status would have said nothing', () => {
    const p = planLabel(facts({ visual: 'thinking', text: 'Thinking…', offTrack: 'Stalled?' }));
    expect(p.text).toBe('Stalled?');
  });
  it('an approval or an error still wins over it', () => {
    const p = planLabel(
      facts({
        visual: 'needs_approval',
        text: 'Run npm test?',
        strong: true,
        offTrack: 'Keeps failing',
      }),
    );
    expect(p.text).toBe('Run npm test?');
    expect(p.strong).toBe(true);
    expect(p.offTrack).toBe(false);
  });
  it('keeps the helper count chip beside it', () => {
    const p = planLabel(
      facts({ helpers: 3, text: 'Waiting on 3 helpers', offTrack: 'Going in circles' }),
    );
    expect(p.chip).toBe('3 helpers');
    expect(p.text).toBe('Going in circles');
  });
  it('wins over the quiet label of a helper: it is shown, not faded', () => {
    const p = planLabel(facts({ helper: true, helpers: 5, offTrack: 'Keeps failing' }));
    expect(p.show).toBe(true);
    expect(p.text).toBe('Keeps failing');
    expect(p.fade).toBe(false);
    expect(p.offTrack).toBe(true);
  });
  it('is a different plan from the same label without it', () => {
    expect(samePlan(planLabel(facts()), planLabel(facts({ offTrack: 'Stalled?' })))).toBe(false);
  });
  it('says nothing special when off track is null', () => {
    expect(planLabel(facts({ offTrack: null })).offTrack).toBe(false);
  });
});

describe('planLabel: a scheduled limit continue', () => {
  it('says when it continues, instead of the status', () => {
    expect(planLabel(facts({ continues: 'Continues at 23:13' })).text).toBe('Continues at 23:13');
  });
  it('gives way to an approval and to an off-track note', () => {
    expect(
      planLabel(facts({ strong: true, text: 'Run del?', continues: 'Continues at 23:13' })).text,
    ).not.toBe('Continues at 23:13');
    expect(planLabel(facts({ offTrack: 'Stalled?', continues: 'Continues at 23:13' })).text).toBe(
      'Stalled?',
    );
  });
});
