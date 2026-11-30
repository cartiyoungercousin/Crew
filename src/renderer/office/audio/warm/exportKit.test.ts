import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeCue, round, type CueMetrics } from './analysis';
import { formatRows, measureKit } from './report';
import { renderCue } from './synth';
import { decodeWav, encodeWav16 } from './wav';

const EXPORT_RATE = 22050;
const exportDir = process.env['CREW_KIT_EXPORT'];
const oldDir = process.env['CREW_OLD_KIT_DIR'];
const reportFile = process.env['CREW_KIT_REPORT'];

type Part = { event: string; variant: number; at: number };

/** mix a list of cue plays (seconds from the start) into one signal */
function mix(parts: readonly Part[], tail = 0.3): Float32Array {
  const rendered = parts.map((p) => ({
    ...p,
    samples: renderCue(p.event, p.variant, EXPORT_RATE).samples,
  }));
  const length = Math.ceil(
    (Math.max(...rendered.map((r) => r.at + r.samples.length / EXPORT_RATE)) + tail) * EXPORT_RATE,
  );
  const out = new Float32Array(length);
  for (const r of rendered) {
    const start = Math.round(r.at * EXPORT_RATE);
    for (let i = 0; i < r.samples.length; i++)
      out[start + i] = (out[start + i] ?? 0) + r.samples[i]!;
  }
  return out;
}

const run = (event: string, count: number, gap: number, start = 0): Part[] =>
  Array.from({ length: count }, (_, i) => ({ event, variant: i, at: start + i * gap }));
const burst = (event: string, count: number, gap: number, variants: number, start = 0): Part[] =>
  Array.from({ length: count }, (_, i) => ({
    event,
    variant: (i * 2) % variants,
    at: start + i * gap,
  }));
const pair = (a: string, b: string, variant: number, at: number): Part[] => [
  { event: a, variant, at },
  { event: b, variant, at },
];

function files(): Record<string, Part[]> {
  const rings = [0, 1, 2].map((i) => ({ event: 'alarmRing', variant: 0, at: i * 0.64 }));
  return {
    hover: burst('hover', 3, 0.35, 3),
    keyboard: burst('keyboard', 10, 0.11, 5),
    'stream-pop': burst('streamPop', 8, 0.125, 5),
    press: burst('press', 3, 0.4, 3),
    'toggle-on': burst('toggleOn', 2, 0.5, 2),
    'toggle-off': burst('toggleOff', 2, 0.5, 2),
    'panel-open': [{ event: 'panelOpen', variant: 0, at: 0 }],
    'panel-close': [{ event: 'panelClose', variant: 0, at: 0 }],
    'subagent-pop': burst('subagentPop', 2, 0.5, 4),
    'command-clunk': [{ event: 'commandClunk', variant: 0, at: 0 }],
    'coin-combo': run('coin', 6, 0.17),
    done: pair('doneChime', 'stingerDone', 0, 0),
    approval: pair('approvalKnock', 'stingerApproval', 0, 0),
    error: pair('errorThud', 'stingerError', 0, 0),
    ring: [{ event: 'ring', variant: 0, at: 0 }],
    alarm: rings,
  };
}

function reel(): Part[] {
  const parts: Part[] = [];
  let t = 0;
  const add = (more: Part[], after: number) => {
    for (const p of more) parts.push({ ...p, at: p.at + t });
    t += after;
  };
  const f = files();
  add(f['hover']!, 1.3);
  add(f['press']!, 1.4);
  add(f['toggle-on']!, 0.9);
  add(f['toggle-off']!, 1.1);
  add(f['panel-open']!, 0.7);
  add(f['panel-close']!, 1);
  add(f['stream-pop']!, 1.3);
  add(f['keyboard']!, 1.3);
  add(f['subagent-pop']!, 1.1);
  add(f['command-clunk']!, 0.8);
  add(f['coin-combo']!, 1.9);
  add(f['done']!, 1.9);
  add(f['approval']!, 2.1);
  add(f['ring']!, 1.6);
  add(f['error']!, 2.4);
  add(f['alarm']!, 0);
  return parts;
}

describe.skipIf(!exportDir)('export the Warm kit as WAV files', () => {
  it('writes one file per cue, a demo reel and nothing over 2 MB in all', () => {
    const dir = resolve(exportDir!);
    mkdirSync(dir, { recursive: true });
    const signals = new Map<string, Float32Array>();
    for (const [name, parts] of Object.entries(files())) signals.set(name, mix(parts));
    signals.set('demo-reel', mix(reel(), 0.8));
    // one fixed gain for every file, so the loudness ordering is the app's: the loudest sample
    // lands at -3 dBFS
    let peak = 0;
    for (const s of signals.values()) for (const v of s) peak = Math.max(peak, Math.abs(v));
    const gain = 0.708 / peak;
    let bytes = 0;
    const lines: string[] = [];
    for (const [name, s] of [...signals.entries()].sort()) {
      const scaled = s.map((v) => v * gain);
      const wav = encodeWav16(scaled, EXPORT_RATE);
      writeFileSync(join(dir, `${name}.wav`), wav);
      bytes += wav.length;
      lines.push(`${name}.wav  ${(s.length / EXPORT_RATE).toFixed(1)} s`);
    }
    writeFileSync(
      join(dir, 'files.txt'),
      `${lines.join('\n')}\n\nmono 16-bit ${EXPORT_RATE} Hz, every file ${(20 * Math.log10(gain)).toFixed(1)} dB louder than the app plays it at unity gain (one gain for all of them, so hover is still the quietest and done the most present)\n`,
    );
    expect(bytes).toBeLessThan(2_000_000);
  });
});

interface IndexEntry {
  event: string;
  file: string;
  gainDb: number;
  style?: 'classic' | 'warm';
}

describe.skipIf(!oldDir)('the old kit, as played, next to the new one', () => {
  it('measures every recording of audio.json and writes the table', () => {
    const dir = resolve(oldDir!);
    const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as IndexEntry[];
    const byEvent = new Map<string, CueMetrics[]>();
    for (const e of index) {
      if (e.style === 'warm') continue;
      const { samples, sampleRate } = decodeWav(new Uint8Array(readFileSync(join(dir, e.file))));
      const m = analyzeCue(samples, sampleRate);
      // at unity of the effects bus: the event's own gain on top of the recording
      byEvent.set(e.event, [
        ...(byEvent.get(e.event) ?? []),
        { ...m, lufs: m.lufs + e.gainDb, peakDb: m.peakDb + e.gainDb, rmsDb: m.rmsDb + e.gainDb },
      ]);
    }
    const warmFoley = new Map<string, CueMetrics[]>();
    for (const e of index) {
      if (e.style !== 'warm') continue;
      const { samples, sampleRate } = decodeWav(new Uint8Array(readFileSync(join(dir, e.file))));
      const m = analyzeCue(samples, sampleRate);
      warmFoley.set(e.event, [
        ...(warmFoley.get(e.event) ?? []),
        { ...m, lufs: m.lufs + e.gainDb, peakDb: m.peakDb + e.gainDb, rmsDb: m.rmsDb + e.gainDb },
      ]);
    }
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const cell = (v: number, d: number, w: number) => String(round(v, d)).padStart(w);
    const row = (name: string, ms: CueMetrics[]) =>
      `${name.padEnd(16)}${cell(mean(ms.map((m) => m.centroidHz)), 0, 9)}${cell(mean(ms.map((m) => m.above4kPct)), 1, 8)}${cell(mean(ms.map((m) => m.peakDb)), 1, 9)}${cell(mean(ms.map((m) => m.rmsDb)), 1, 9)}${cell(mean(ms.map((m) => m.lufs)), 1, 8)}${cell(Math.min(...ms.map((m) => m.attackMs)), 1, 11)}  ${round(Math.min(...ms.map((m) => m.durationMs)), 0)}-${round(Math.max(...ms.map((m) => m.durationMs)), 0)}`;
    const head = `${'cue'.padEnd(16)}${'centroid'.padStart(9)}${'>4k %'.padStart(8)}${'peak dB'.padStart(9)}${'RMS dB'.padStart(9)}${'LUFS'.padStart(8)}${'attack ms'.padStart(11)}  dur ms`;
    const newRows = new Map(measureKit().map((r) => [r.event, r]));
    const compare = [
      'hover',
      'press',
      'toggleOn',
      'toggleOff',
      'panelOpen',
      'panelClose',
      'streamPop',
      'keyboard',
      'subagentPop',
      'commandClunk',
      'coin',
      'doneChime',
      'approvalKnock',
      'ring',
      'alarmRing',
      'errorThud',
      'stingerDone',
      'stingerApproval',
      'stingerError',
    ];
    const out: string[] = [
      'OLD (Classic recordings, as played: event rate, 4.2 kHz effects low-pass, event gain)',
      head,
    ];
    for (const e of compare) {
      const old = byEvent.get(e === 'toggleOn' || e === 'toggleOff' ? 'toggle' : e);
      if (old) out.push(row(e, old));
    }
    out.push('', 'NEW (Warm kit, at unity)', formatRows(measureKit()), '');
    out.push(
      'KEPT RECORDINGS (Classic as played, then Warm: with the soft low-pass and make-up gain)',
      head,
    );
    for (const e of ['footstepWood', 'chairCreak', 'handoffPaper', 'handoffWhoosh', 'pageFlip']) {
      const c = byEvent.get(e);
      if (c) out.push(row(e, c));
      const w = warmFoley.get(e);
      if (w) out.push(row(`${e} (warm)`, w));
    }
    expect(newRows.size).toBeGreaterThan(15);
    if (reportFile) writeFileSync(resolve(reportFile), `${out.join('\n')}\n`);
  });
});
