import { describe, expect, it } from 'vitest';
import type { OutputTail } from '@shared/agent';
import { shortModel } from '@shared/sessionMonitor';
import {
  IDLE_TAIL_MS,
  RedrawGate,
  TAIL_COLS,
  TAIL_MIN_INTERVAL_MS,
  TAIL_ROWS,
  cleanLine,
  easeToward,
  gaugeTarget,
  isTestRunning,
  lampsFor,
  layoutTail,
  mixHex,
  modelChipText,
  showsTail,
  tailCacheKey,
  tailChanged,
  trafficLightState,
} from './deskProps';

const tail = (text: string, isError = false, toolUseId = 't1'): OutputTail => ({
  toolUseId,
  tool: 'Bash',
  tail: text,
  isError,
  ts: 1000,
});

describe('layoutTail', () => {
  it('keeps the last 7 non-empty lines and adds a dim prompt line', () => {
    const text = Array.from({ length: 12 }, (_, i) => `line ${i + 1}\n\n`).join('');
    const rows = layoutTail(text, false);
    expect(rows).toHaveLength(TAIL_ROWS + 1);
    expect(rows[0]?.text).toBe('line 6');
    expect(rows[TAIL_ROWS - 1]?.text).toBe('line 12');
    expect(rows[TAIL_ROWS]).toEqual({ text: '$', kind: 'prompt' });
  });

  it('cuts long lines with an ellipsis', () => {
    const rows = layoutTail('x'.repeat(200), false);
    expect(rows[0]?.text.length).toBe(TAIL_COLS);
    expect(rows[0]?.text.endsWith('…')).toBe(true);
  });

  it('marks error tails', () => {
    const rows = layoutTail('FAIL src/a.test.ts', true);
    expect(rows[0]?.kind).toBe('error');
    expect(rows.at(-1)?.kind).toBe('prompt');
  });

  it('strips colour codes and control characters, and turns tabs into spaces', () => {
    expect(cleanLine('\u001b[31mred\u001b[0m\tok\u0007')).toBe('red  ok');
    expect(layoutTail('\u001b[32mPASS\u001b[0m a.ts', false)[0]?.text).toBe('PASS a.ts');
  });

  it('handles an empty tail: just the prompt', () => {
    expect(layoutTail('', false)).toEqual([{ text: '$', kind: 'prompt' }]);
  });

  it('treats carriage returns (progress bars) as line breaks', () => {
    const rows = layoutTail('10%\r50%\r100%', false);
    expect(rows.map((r) => r.text)).toEqual(['10%', '50%', '100%', '$']);
  });
});

describe('tailCacheKey / tailChanged', () => {
  it('is equal for equal rows and differs when the text or the error flag changes', () => {
    const a = tailCacheKey(layoutTail('a\nb', false));
    expect(tailCacheKey(layoutTail('a\nb', false))).toBe(a);
    expect(tailCacheKey(layoutTail('a\nc', false))).not.toBe(a);
    expect(tailCacheKey(layoutTail('a\nb', true))).not.toBe(a);
  });

  it('detects a new tail cheaply', () => {
    const one = tail('x');
    expect(tailChanged(one, one)).toBe(false);
    expect(tailChanged(one, { ...one })).toBe(false);
    expect(tailChanged(one, { ...one, tail: 'y' })).toBe(true);
    expect(tailChanged(one, { ...one, isError: true })).toBe(true);
    expect(tailChanged(one, { ...one, toolUseId: 't2' })).toBe(true);
    expect(tailChanged(null, one)).toBe(true);
    expect(tailChanged(one, null)).toBe(true);
    expect(tailChanged(null, null)).toBe(false);
  });
});

describe('showsTail', () => {
  const base = { hasTail: true, tailTs: 10_000, now: 12_000 };
  it('is off without a tail', () => {
    expect(showsTail({ ...base, hasTail: false, monitorIdle: false })).toBe(false);
  });
  it('is on while the agent is busy, however old the tail', () => {
    expect(showsTail({ ...base, now: 10_000 + IDLE_TAIL_MS * 5, monitorIdle: false })).toBe(true);
  });
  it('stays on for a minute while idle, then the screensaver returns', () => {
    expect(showsTail({ ...base, monitorIdle: true })).toBe(true);
    expect(showsTail({ ...base, now: 10_000 + IDLE_TAIL_MS - 1, monitorIdle: true })).toBe(true);
    expect(showsTail({ ...base, now: 10_000 + IDLE_TAIL_MS, monitorIdle: true })).toBe(false);
  });
});

describe('RedrawGate (4 Hz)', () => {
  it('lets the first redraw through, then one per 250 ms', () => {
    let clock = 5000;
    const gate = new RedrawGate();
    expect(gate.ready(clock)).toBe(true);
    gate.accept(clock);
    clock += 100;
    expect(gate.ready(clock)).toBe(false);
    clock += TAIL_MIN_INTERVAL_MS - 100 - 1;
    expect(gate.ready(clock)).toBe(false);
    clock += 1;
    expect(gate.ready(clock)).toBe(true);
  });

  it('never lets more than 4 redraws through in one second, polled every 16 ms', () => {
    const gate = new RedrawGate();
    let accepted = 0;
    for (let t = 0; t < 1000; t += 16) {
      if (gate.ready(t)) {
        gate.accept(t);
        accepted++;
      }
    }
    expect(accepted).toBeLessThanOrEqual(4);
    expect(accepted).toBeGreaterThanOrEqual(3);
  });

  it('keeps a change pending until the gate opens (nothing is lost)', () => {
    const gate = new RedrawGate(250);
    gate.accept(0);
    let pending = true;
    const drawn: number[] = [];
    for (let t = 16; t <= 400; t += 16) {
      if (pending && gate.ready(t)) {
        gate.accept(t);
        pending = false;
        drawn.push(t);
      }
    }
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toBeGreaterThanOrEqual(250);
  });
});

describe('mixHex', () => {
  it('mixes two colours', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('#102030', '#102030', 0.7)).toBe('#102030');
    expect(mixHex('#ff0000', '#0000ff', 0)).toBe('#ff0000');
    expect(mixHex('#ff0000', '#0000ff', 1)).toBe('#0000ff');
  });
});

describe('traffic light', () => {
  const idle = { label: 'Idle', activeTool: null };
  const running = (cmd: string) => ({
    label: `Running \`${cmd}\``,
    activeTool: { kind: 'command' },
  });

  it('is dim when no test has run', () => {
    expect(trafficLightState({ ...idle, lastTest: null })).toBe('none');
    expect(lampsFor('none')).toEqual({ red: false, yellow: false, green: false });
  });

  it('is green for a pass and red for a fail', () => {
    expect(trafficLightState({ ...idle, lastTest: { passed: true } })).toBe('pass');
    expect(trafficLightState({ ...idle, lastTest: { passed: false } })).toBe('fail');
    expect(lampsFor('pass')).toEqual({ red: false, yellow: false, green: true });
    expect(lampsFor('fail')).toEqual({ red: true, yellow: false, green: false });
  });

  it('is yellow while a test command is running, even over an older result', () => {
    expect(trafficLightState({ ...running('npm test'), lastTest: { passed: false } })).toBe(
      'running',
    );
    expect(trafficLightState({ ...running('npx vitest run'), lastTest: null })).toBe('running');
    expect(lampsFor('running')).toEqual({ red: false, yellow: true, green: false });
  });

  it('ignores commands that are not tests and tools that are not commands', () => {
    expect(isTestRunning(running('git status'))).toBe(false);
    expect(isTestRunning(running("git commit -m 'fix npm test'"))).toBe(false);
    expect(isTestRunning({ label: 'Running `npm test`', activeTool: { kind: 'edit' } })).toBe(
      false,
    );
    expect(isTestRunning({ label: 'Running `npm test`', activeTool: null })).toBe(false);
    expect(isTestRunning({ label: 'Reading npm test', activeTool: { kind: 'command' } })).toBe(
      false,
    );
  });

  it('still matches a label that was cut short for the head label', () => {
    expect(
      isTestRunning({
        label: 'Running `npm run test -- --coverage --rep…`',
        activeTool: { kind: 'command' },
      }),
    ).toBe(true);
    expect(
      isTestRunning({ label: 'Running `npm run test -- --cov…', activeTool: { kind: 'command' } }),
    ).toBe(true);
  });
});

describe('gauge', () => {
  it('is empty and dim without a context', () => {
    expect(gaugeTarget(null)).toEqual({ fill: 0, level: 'none' });
    expect(gaugeTarget({ used: 10, window: 0 })).toEqual({ fill: 0, level: 'none' });
  });

  it('follows the percentage and the level steps (warn from 70, high from 90)', () => {
    expect(gaugeTarget({ used: 24_000, window: 200_000 })).toEqual({ fill: 0.12, level: 'ok' });
    expect(gaugeTarget({ used: 140_000, window: 200_000 })).toEqual({ fill: 0.7, level: 'warn' });
    expect(gaugeTarget({ used: 152_000, window: 200_000 }).level).toBe('warn');
    expect(gaugeTarget({ used: 180_000, window: 200_000 })).toEqual({ fill: 0.9, level: 'high' });
    expect(gaugeTarget({ used: 400_000, window: 200_000 })).toEqual({ fill: 1, level: 'high' });
  });

  it('eases toward the target and then snaps', () => {
    let v = 0;
    let frames = 0;
    while (v !== 0.8 && frames < 600) {
      v = easeToward(v, 0.8, 1 / 60);
      frames++;
      expect(v).toBeLessThanOrEqual(0.8);
    }
    expect(v).toBe(0.8);
    expect(frames).toBeLessThan(200);
    expect(easeToward(0.5, 0.5, 1 / 60)).toBe(0.5);
    expect(easeToward(0.2, 0.9, 10)).toBe(0.9);
    expect(easeToward(0.9, 0.2, 0.5)).toBeLessThan(0.9);
  });
});

describe('modelChipText', () => {
  it('is the short model name, or nothing when unknown', () => {
    expect(modelChipText('claude-sonnet-5-5', shortModel)).toBe('Sonnet 5.5');
    expect(modelChipText(null, shortModel)).toBeNull();
    expect(modelChipText('  ', shortModel)).toBeNull();
  });
});
