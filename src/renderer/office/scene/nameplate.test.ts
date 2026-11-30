import { describe, expect, it } from 'vitest';
import { identityKey } from '../character/identityKey';
import { drawNameplate } from './textures';

function fakeCanvas() {
  const drawn: { text: string; style: string }[] = [];
  let fill = '';
  let stripe = '';
  const ctx = {
    clearRect: () => undefined,
    fillRect: (x: number, _y: number, w: number) => {
      if (x === 0 && w === 22) stripe = fill;
    },
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText: (text: string) => drawn.push({ text, style: fill }),
    set fillStyle(v: string) {
      fill = v;
    },
    get fillStyle() {
      return fill;
    },
    textBaseline: '',
    font: '',
  };
  const canvas = { width: 512, height: 128, getContext: () => ctx } as unknown as HTMLCanvasElement;
  return { canvas, drawn, stripe: () => stripe };
}

describe('the desk nameplate', () => {
  it('draws the current name and role and the accent stripe', () => {
    const c = fakeCanvas();
    drawNameplate(c.canvas, 'Scout', 'Researcher', '#74b9e8');
    expect(c.drawn.map((d) => d.text)).toEqual(['Scout', 'Researcher']);
    expect(c.stripe()).toBe('#74b9e8');
  });

  it('redraws with the new name, role and colour after a rename (the same canvas is reused)', () => {
    const c = fakeCanvas();
    drawNameplate(c.canvas, 'Scout', 'Researcher', '#74b9e8');
    drawNameplate(c.canvas, 'Pathfinder', 'Maps the repo', '#ee8fb8');
    expect(c.drawn.map((d) => d.text).slice(2)).toEqual(['Pathfinder', 'Maps the repo']);
    expect(c.stripe()).toBe('#ee8fb8');
  });

  it('is redrawn only when something on it changed: the key follows name, role and colour', () => {
    const base = { name: 'Scout', role: 'Researcher', color: '#74b9e8' };
    expect(identityKey(base)).toBe(identityKey({ ...base }));
    expect(identityKey({ ...base, name: 'Scouty' })).not.toBe(identityKey(base));
    expect(identityKey({ ...base, role: '' })).not.toBe(identityKey(base));
    expect(identityKey({ ...base, color: '#ee8fb8' })).not.toBe(identityKey(base));
    // a name that moves a character between the fields cannot collide
    expect(identityKey({ name: 'a', role: 'bc', color: 'x' })).not.toBe(
      identityKey({ name: 'ab', role: 'c', color: 'x' }),
    );
  });
});
