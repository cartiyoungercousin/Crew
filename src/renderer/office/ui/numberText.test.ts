import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { settledNumber, typedNumber } from './numberText';

/** Typing one character after another into a box that saves what `typedNumber` accepts */
const typing = (text: string, min: number, max: number): (number | null)[] =>
  [...text].map((_, i) => typedNumber(text.slice(0, i + 1), min, max));

describe('a number box', () => {
  it('lets a number through whose first digit alone is out of range', () => {
    expect(typing('55', 10, 600)).toEqual([null, 55]);
    expect(typing('10', 2, 10)).toEqual([null, 10]);
  });

  it('saves nothing for an emptied box, and settles what is left in range', () => {
    expect(typedNumber('', 1, 240)).toBeNull();
    expect(settledNumber('', 1, 240)).toBeNull();
    expect(settledNumber('5', 10, 600)).toBe(10);
    expect(settledNumber('900', 10, 600)).toBe(600);
    expect(settledNumber('42', 10, 600)).toBe(42);
  });

  it('is what the settings with a least value use', () => {
    for (const file of [
      'CallsSettings.tsx',
      'TerminalSessionsSettings.tsx',
      'WorkflowStepForm.tsx',
    ])
      expect(readFileSync(join(__dirname, file), 'utf8'), file).toContain('<NumberField');
  });
});
