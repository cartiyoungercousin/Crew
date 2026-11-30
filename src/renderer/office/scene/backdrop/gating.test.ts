// the background must never cost the office its calm

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = import.meta.dirname;
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');
const office = read('../OfficeScene.ts');
const backdrop = read('./Backdrop.ts');

function callBlock(source: string, needle: string): string {
  const start = source.indexOf(needle);
  expect(start, needle).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf('});', start) + 3);
}

describe('the background does not decide how fast the office renders', () => {
  it('has no say in whether the office is calm', () => {
    const calm = callBlock(office, 'const calm = isCalm({');
    expect(calm).not.toMatch(/backdrop|vignette|weather|celebrat/i);
    // it is the agents, the camera, the user's input and attention, and reduced motion: nothing
    // else
    expect(calm).toContain('actorsActive');
    expect(calm).toContain('cameraMoving');
    expect(calm).toContain('msSinceInput');
    expect(calm).toContain('ambientMotion: hasAmbientMotion(this.reducedMotion)');
    expect(calm).toContain('blurred');
    expect(calm).toContain('attended');
  });

  it('cannot wake the scheduler or ask for a frame: the backdrop never schedules anything itself', () => {
    for (const source of [
      backdrop,
      read('./weather.ts'),
      read('./vignettes/scheduler.ts'),
      read('./vignettes/engine.ts'),
    ]) {
      expect(source).not.toMatch(/requestAnimationFrame|setTimeout|setInterval|\.wake\(/);
    }
  });

  it('is told its time by the frames the office chose to render (it adds none)', () => {
    expect(office).toContain('this.backdrop.update(dt, this.backdropView())');
    // dt is measured between rendered frames and clamped for the calm mode
    expect(office).toContain('MAX_DT_CALM');
  });
});

describe('one gate for everything that moves', () => {
  it('opens only at a smooth, looked-at rate (full, or the steady 30), with motion allowed, graphics high and not in desk mode', () => {
    const gate = office.slice(office.indexOf('v.allowVignettes ='), office.indexOf('v.composer ='));
    expect(gate).toContain("this.scheduler.mode === 'full' || this.scheduler.mode === 'steady'");
    expect(gate).not.toContain("'reduced'");
    expect(gate).not.toContain("'calm'");
    expect(gate).toContain('!this.reducedMotion');
    expect(gate).toContain("this.quality === 'high'");
    expect(gate).toContain('this.auto.step < 2'); // the automatic steps pause the vignettes first
    expect(gate).toContain('!this.deskMode');
  });

  it('feeds the vignettes, the weather and the celebrations from that gate (and reduced motion clears them)', () => {
    expect(backdrop).toContain('const allowed = view.allowVignettes && !view.reduced;');
    expect(callBlock(backdrop, 'this.weather.tick(dt, {')).toContain('allowed,');
    expect(callBlock(backdrop, 'this.scheduler.tick(dt, {')).toContain('allowed,');
    const reduced = backdrop.slice(backdrop.indexOf('if (view.reduced) {'));
    expect(reduced.slice(0, 160)).toMatch(/scheduler\.clear\(\)[\s\S]*weather\.clear\(\)/);
    // a celebration is only a request to the same scheduler: it cannot start anything by itself
    expect(callBlock(backdrop, 'celebrate(now: number = Date.now()): boolean {')).toContain(
      'this.scheduler.queueEvent()',
    );
  });

  it('keeps Crew House (no floating room) free of all of it', () => {
    expect(read('../../../house/HouseScene.ts')).toContain('allowVignettes: false');
  });

  it('draws the weather before the room, in the particle batch (never over the room, one draw call)', () => {
    expect(backdrop).toContain('this.drawWeather(view);');
    expect(backdrop).toContain(
      'this.particles = new SpriteBatch(vignetteMaterial, PARTICLE_CAPACITY',
    );
    expect(backdrop).not.toMatch(/new SpriteBatch\([^)]*weather/i);
  });
});
