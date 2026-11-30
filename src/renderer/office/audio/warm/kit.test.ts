// The Warm sound kit, held to numbers

import { describe, expect, it } from 'vitest';
import { analyzeCue } from './analysis';
import { measureKit, type CueRow } from './report';
import { VOICES, WARM_RECIPES, parseWarmId, recipeFor, warmId, type VoiceName } from './recipes';
import {
  COMBO_TOP_STEP,
  comboMidi,
  inKey,
  midiToHz,
  pitchClassOf,
  TONIC_PITCH_CLASS,
} from './scale';
import { KIT_SAMPLE_RATE, PEAK_CEILING, mixVariant, renderAll, renderCue } from './synth';

const rows = measureKit();
const row = (event: string): CueRow => {
  const r = rows.find((x) => x.event === event);
  if (!r) throw new Error(`no row for ${event}`);
  return r;
};
const ofKind = (...kinds: string[]) => rows.filter((r) => kinds.includes(r.kind));

describe('the recipes', () => {
  it('cover the cues the brief asks for, as 74 made variations in all', () => {
    const events = WARM_RECIPES.map((r) => r.event).sort();
    expect(events).toEqual(
      [
        'alarmRing',
        'approvalAllow',
        'approvalDeny',
        'approvalKnock',
        'coin',
        'commandClunk',
        'doneChime',
        'errorThud',
        'hover',
        'keyboard',
        'panelClose',
        'panelOpen',
        'press',
        'ring',
        'send',
        'stingerApproval',
        'stingerDone',
        'stingerError',
        'streamPop',
        'subagentPop',
        'toggleOff',
        'toggleOn',
        'uiNudge',
      ].sort(),
    );
    expect(WARM_RECIPES.reduce((n, r) => n + r.variants.length, 0)).toBe(74);
    // repeated cues (a typing burst, stream pops, hover) never sound machine-gunned: several
    // variations each
    for (const e of ['hover', 'keyboard', 'streamPop']) {
      expect(recipeFor(e)!.variants.length, e).toBeGreaterThanOrEqual(3);
    }
  });

  it('draw every pitch from the one key (F G A C D)', () => {
    for (const r of WARM_RECIPES) {
      r.variants.forEach((notes, v) => {
        for (const n of notes) expect(inKey(n.midi), `${r.event}/${v} midi ${n.midi}`).toBe(true);
      });
    }
  });

  it('keep fundamentals mostly in 200 to 900 Hz, and all of them in 170 to 900', () => {
    const hz = WARM_RECIPES.flatMap((r) =>
      r.variants.flatMap((notes) => notes.map((n) => midiToHz(n.midi))),
    );
    expect(Math.min(...hz)).toBeGreaterThan(170);
    expect(Math.max(...hz)).toBeLessThanOrEqual(900);
    const inside = hz.filter((f) => f >= 195 && f <= 900).length;
    expect(inside / hz.length).toBeGreaterThan(0.85);
  });

  it('land every done arpeggio on the tonic at one moment, so the stinger can bloom on it', () => {
    const done = recipeFor('doneChime')!;
    const lastAt = done.variants.map((notes) => Math.max(...notes.map((n) => n.at)));
    expect(new Set(lastAt).size).toBe(1);
    for (const notes of done.variants) {
      const last = notes.reduce((a, b) => (b.at >= a.at ? b : a));
      expect(pitchClassOf(last.midi)).toBe(TONIC_PITCH_CLASS);
      const times = notes.map((n) => n.at);
      expect(times).toEqual([...times].sort((a, b) => a - b));
      // rising
      const pitches = notes.map((n) => n.midi);
      expect(pitches).toEqual([...pitches].sort((a, b) => a - b));
    }
  });

  it('toggle goes up for on and down for off; the panels rise to open and fall to close', () => {
    const dir = (event: string) =>
      recipeFor(event)!.variants.map((notes) => Math.sign(notes[1]!.midi - notes[0]!.midi));
    expect(dir('toggleOn').every((d) => d > 0)).toBe(true);
    expect(dir('toggleOff').every((d) => d < 0)).toBe(true);
    expect(dir('panelOpen').every((d) => d > 0)).toBe(true);
    expect(dir('panelClose').every((d) => d < 0)).toBe(true);
  });

  it('make the attention cues a ding-dong a fourth or a fifth apart', () => {
    for (const event of ['approvalKnock', 'ring']) {
      for (const notes of recipeFor(event)!.variants) {
        expect([5, 7], event).toContain(Math.abs(notes[1]!.midi - notes[0]!.midi));
      }
    }
    // the knock falls (settled), the ring rises (a question)
    expect(recipeFor('approvalKnock')!.variants.every((n) => n[1]!.midi < n[0]!.midi)).toBe(true);
    expect(recipeFor('ring')!.variants.every((n) => n[1]!.midi > n[0]!.midi)).toBe(true);
  });

  it('make the error cues fall', () => {
    for (const notes of recipeFor('errorThud')!.variants) {
      expect(notes[notes.length - 1]!.midi).toBeLessThan(notes[0]!.midi);
    }
    for (const notes of recipeFor('stingerError')!.variants) {
      const pitches = notes.map((n) => n.midi);
      expect(pitches).toEqual([...pitches].sort((a, b) => b - a));
    }
  });

  it('name made sounds with ids the player can parse', () => {
    expect(warmId('doneChime', 2)).toBe('synth:warm/doneChime/2');
    expect(parseWarmId('synth:warm/doneChime/2')).toEqual({ event: 'doneChime', variant: 2 });
    expect(parseWarmId('audio/sfx/press/click_001')).toBeNull();
    expect(parseWarmId('synth:warm/doneChime/x')).toBeNull();
  });
});

describe('the synth', () => {
  it('is deterministic: the same cue renders to the same samples', () => {
    const a = renderCue('doneChime', 1).samples;
    const b = renderCue('doneChime', 1).samples;
    expect(a.length).toBe(b.length);
    expect(a.every((v, i) => v === b[i])).toBe(true);
  });

  it('plays each tonal voice at the pitch it was asked for (the spectrum peaks on the note)', () => {
    const voices: VoiceName[] = ['marimba', 'kalimba', 'vibes', 'felt'];
    for (const voice of voices) {
      for (const midi of [53, 60, 65, 69, 72, 77]) {
        const hz = midiToHz(midi);
        const { dominantHz } = analyzeCue(
          mixVariant([{ voice, midi, at: 0 }], KIT_SAMPLE_RATE, 5),
          KIT_SAMPLE_RATE,
        );
        expect(
          Math.abs(dominantHz / hz - 1),
          `${voice} ${hz.toFixed(1)} Hz -> ${dominantHz.toFixed(1)}`,
        ).toBeLessThan(0.02);
      }
    }
  });

  it('plays the glide voices (a bubble, a wood tok) within a few percent of their note', () => {
    for (const voice of ['bubble', 'wood'] as const) {
      for (const midi of [60, 65, 69, 74]) {
        const hz = midiToHz(midi);
        const { dominantHz } = analyzeCue(
          mixVariant([{ voice, midi, at: 0 }], KIT_SAMPLE_RATE, 5),
          KIT_SAMPLE_RATE,
        );
        expect(
          Math.abs(dominantHz / hz - 1),
          `${voice} ${hz.toFixed(1)} -> ${dominantHz.toFixed(1)}`,
        ).toBeLessThan(0.08);
      }
    }
  });

  it('keeps the top end out of every voice', () => {
    for (const [name, voice] of Object.entries(VOICES)) {
      const hi = analyzeCue(
        mixVariant([{ voice: name as VoiceName, midi: 77, at: 0 }], KIT_SAMPLE_RATE, 3),
        KIT_SAMPLE_RATE,
      );
      expect(hi.above4kPct, name).toBeLessThan(8);
      expect(voice.attackMs, name).toBeGreaterThanOrEqual(2.5);
    }
  });

  it('never starts or ends on a step, and never gets past the peak ceiling', () => {
    for (const { event, variant, cue } of renderAll()) {
      const s = cue.samples;
      const peak = s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      expect(peak, `${event}/${variant}`).toBeLessThanOrEqual(PEAK_CEILING + 1e-6);
      expect(Math.abs(s[0]!), `${event}/${variant} first sample`).toBeLessThan(peak * 1e-3);
      expect(Math.abs(s[s.length - 1]!), `${event}/${variant} last sample`).toBeLessThan(
        peak * 0.01,
      );
      let step = 0;
      for (let i = 1; i < s.length; i++) step = Math.max(step, Math.abs(s[i]! - s[i - 1]!));
      expect(step / peak, `${event}/${variant} biggest sample step`).toBeLessThan(0.45);
      expect(cue.peakLimited, `${event}/${variant}`).toBe(false);
    }
  });

  it('renders the whole kit quickly (generous bound; the live check measures the real number)', () => {
    const t0 = performance.now();
    renderAll();
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe('the combo (the coin)', () => {
  const coin = recipeFor('coin')!;

  it('has one variation per step, stepped, and each plays the note of its step', () => {
    expect(coin.stepped).toBe(true);
    expect(coin.variants).toHaveLength(COMBO_TOP_STEP + 1);
    coin.variants.forEach((notes, step) => {
      const main = notes[0]!;
      expect(main.midi).toBe(comboMidi(step));
      expect(inKey(main.midi)).toBe(true);
    });
  });

  it('climbs the scale: the rendered pitch rises step by step, F G A C D F', () => {
    const heard = coin.variants.map((_, step) => {
      const { samples } = renderCue('coin', step);
      return analyzeCue(samples, KIT_SAMPLE_RATE).dominantHz;
    });
    for (let step = 0; step < heard.length; step++) {
      expect(Math.abs(heard[step]! / midiToHz(comboMidi(step)) - 1), `step ${step}`).toBeLessThan(
        0.02,
      );
      if (step > 0) expect(heard[step]!).toBeGreaterThan(heard[step - 1]!);
    }
    // the climb is the major pentatonic: 0 2 4 7 9 12 semitones above the first clink
    const semis = heard.map((h) => Math.round(12 * Math.log2(h / heard[0]!)));
    expect(semis).toEqual([0, 2, 4, 7, 9, 12]);
  });

  it('resolves: the top clink is the tonic an octave up, rings longest and adds its low octave', () => {
    const top = coin.variants[COMBO_TOP_STEP]!;
    expect(pitchClassOf(top[0]!.midi)).toBe(TONIC_PITCH_CLASS);
    expect(top).toHaveLength(2);
    expect(top[1]!.midi).toBe(top[0]!.midi - 12);
    const durations = coin.variants.map(
      (_, s) => analyzeCue(renderCue('coin', s).samples, KIT_SAMPLE_RATE).durationMs,
    );
    expect(durations[COMBO_TOP_STEP]!).toBeGreaterThan(
      Math.max(...durations.slice(0, COMBO_TOP_STEP)),
    );
  });

  it('can run at the speed a burst of Beans lands (the cue allows a clink every 83 ms; the plan lands them at least 120 ms apart, the rest is timer jitter)', () => {
    expect(1000 / coin.maxPerSecond!).toBeLessThan(100);
  });
});

describe('measured against the brief', () => {
  it('has a clean pass for every cue: nothing is peak limited, variations of a cue sit at one loudness', () => {
    for (const r of rows) {
      expect(r.peakLimited, r.event).toBe(false);
      expect(r.lufsSpread, r.event).toBeLessThan(0.5);
    }
  });

  it('keeps the spectral centroid under 1.5 kHz for the interface cues and 2.2 kHz for chimes and stingers', () => {
    for (const r of ofKind('tick', 'interface'))
      expect(r.centroidHzMax, r.event).toBeLessThan(1500);
    for (const r of ofKind('chime', 'stinger')) expect(r.centroidHzMax, r.event).toBeLessThan(2200);
  });

  it('keeps under 8 % of every cue above 4 kHz', () => {
    for (const r of rows) expect(r.above4kPctMax, r.event).toBeLessThan(8);
  });

  it('has no attack under 1.5 ms (and none over 20)', () => {
    for (const r of rows) {
      expect(r.attackMsMin, r.event).toBeGreaterThanOrEqual(1.5);
      expect(r.attackMsMin, r.event).toBeLessThan(20);
    }
  });

  it('keeps the interface cues 60 to 250 ms, chimes under a second and stingers up to 1.2 s', () => {
    for (const r of ofKind('tick', 'interface')) {
      expect(r.durationMsMin, r.event).toBeGreaterThanOrEqual(60);
      expect(r.durationMsMax, r.event).toBeLessThanOrEqual(250);
    }
    for (const r of ofKind('chime')) expect(r.durationMsMax, r.event).toBeLessThanOrEqual(1000);
    for (const r of ofKind('stinger')) expect(r.durationMsMax, r.event).toBeLessThanOrEqual(1200);
  });

  it('orders the loudness: hover, stream pops and typing are quietest; done and approvals are the most present', () => {
    const quiet = ['hover', 'keyboard', 'streamPop'];
    const present = ['doneChime', 'approvalKnock', 'alarmRing'];
    const others = rows.filter((r) => !quiet.includes(r.event) && !present.includes(r.event));
    const loudestQuiet = Math.max(...quiet.map((e) => row(e).lufs));
    const quietestOther = Math.min(...others.map((r) => r.lufs));
    expect(quietestOther - loudestQuiet).toBeGreaterThanOrEqual(10);
    const loudestOther = Math.max(...others.map((r) => r.lufs));
    for (const e of present) expect(row(e).lufs - loudestOther, e).toBeGreaterThanOrEqual(2);
    // the interface sits between: presses and switches under the reward and the alerts
    expect(row('press').lufs).toBeLessThan(row('coin').lufs);
    expect(row('toggleOn').lufs).toBeLessThan(row('ring').lufs);
    // a stinger is the quiet tail of its cue
    expect(row('stingerDone').lufs).toBeLessThan(row('doneChime').lufs);
    expect(row('stingerApproval').lufs).toBeLessThan(row('approvalKnock').lufs);
    expect(row('stingerError').lufs).toBeLessThan(row('errorThud').lufs);
  });

  it('lands each cue on the loudness its recipe asks for (K-weighted, momentary maximum)', () => {
    for (const recipe of WARM_RECIPES) {
      expect(Math.abs(row(recipe.event).lufs - recipe.lufs), recipe.event).toBeLessThan(0.5);
    }
  });

  it('has the quiet cues genuinely quiet (at or under -50 LUFS) and the loudest under -25', () => {
    for (const e of ['hover', 'keyboard', 'streamPop'])
      expect(row(e).lufs, e).toBeLessThanOrEqual(-50);
    expect(Math.max(...rows.map((r) => r.lufs))).toBeLessThan(-25);
  });
});
