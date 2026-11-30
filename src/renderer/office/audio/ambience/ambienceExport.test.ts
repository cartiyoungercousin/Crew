import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { SETTING_DEFAULTS } from '@shared/settings';
import { describe, expect, it } from 'vitest';
import { round } from '../warm/analysis';
import { encodeWav16Channels } from '../warm/wav';
import { AMBIENCE_BUS_DB, AMBIENCE_DEFAULT } from './levels';
import {
  analyze,
  decimate2,
  downmix,
  OCTAVE_CENTERS,
  SPECTROGRAM_PALETTE,
  spectrogram,
  type BedMetrics,
} from './measure';
import { pinkNoise } from './noise';
import { buildReadme } from './readme';
import { ambienceGainDb, MUSIC_MOODS, musicMoodLufs } from './reference';
import { ALL_SCENARIOS } from './scenarios';

const dir = process.env['CREW_AMBIENCE_DIR'];
const outDir = process.env['CREW_AMBIENCE_OUT'];
const beforeDir = process.env['CREW_AMBIENCE_BEFORE'];
const run = dir ? describe : describe.skip;

/** Added to every WAV (the same for all of them) */
const WAV_MAKEUP_DB = 12;
const WAV_SECONDS = { bed: 20, fallback: 20, mix: 24 } as const;
// The scenes the soft-water pass touched, measured again from the old renders (BEFORE)
const BEFORE_SCENES = [
  'bed-waterfall',
  'bed-stream',
  'bed-fountain',
  'bed-rain',
  'mix-day-waterfall',
  'mix-home-view',
  'mix-night-stream',
];
const BEFORE_WAVS = new Set([
  'bed-waterfall',
  'bed-stream',
  'bed-fountain',
  'bed-rain',
  'mix-day-waterfall',
  'mix-home-view',
]);

function readF32(file: string): Float32Array {
  const b = readFileSync(file);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    crc ^= buf[n]!;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

export function encodeIndexedPng(
  width: number,
  height: number,
  indices: Uint8Array,
  palette: Uint8Array,
): Buffer {
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    rows[y * (width + 1)] = 0;
    Buffer.from(indices.buffer, indices.byteOffset + y * width, width).copy(
      rows,
      y * (width + 1) + 1,
    );
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 3;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('PLTE', palette),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

const f = (v: number, d = 1) => (Number.isFinite(v) ? String(round(v, d)) : '-inf');

function table(rows: { name: string; m: BedMetrics }[]): string {
  const head = [
    'scene',
    'LUFS',
    'mom.max',
    'RMS dB',
    'peak dB',
    'centroid',
    '>4k %',
    'breath',
    'range',
    'clicks',
    'worst',
    'loopRaw',
    'loopEnv@s',
    'L/R',
    '>8k %',
    'rolloff',
    'grain dB',
    'kurt',
    'zipper',
    'lines',
  ];
  const body = rows.map(({ name, m }) => [
    name,
    f(m.lufs),
    f(m.momentaryMaxLufs),
    f(m.rmsDb),
    f(m.peakDb),
    f(m.centroidHz, 0),
    f(m.above4kPct),
    f(m.breathDb, 2),
    f(m.breathRangeDb),
    String(m.clicks),
    f(m.worstStep),
    f(m.loopRaw, 3),
    `${f(m.loopEnvelope, 2)}@${f(m.loopEnvelopeLagS)}`,
    f(m.stereoCorrelation, 2),
    f(m.texture.above8kPct),
    f(m.texture.rolloffDbPerOct),
    f(m.texture.grainDb),
    f(m.texture.hfKurtosis),
    f(m.texture.zipperDb),
    String(m.texture.tonalLines),
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i]!.length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join('  ');
  const octHead = ['scene', ...OCTAVE_CENTERS.map(String)];
  const octBody = rows.map(({ name, m }) => [name, ...m.octaveDb.map((d) => f(d))]);
  const ow = octHead.map((h, i) => Math.max(h.length, ...octBody.map((b) => b[i]!.length)));
  const oline = (cells: string[]) => cells.map((c, i) => c.padEnd(ow[i]!)).join('  ');
  return [
    line(head),
    line(widths.map((w) => '-'.repeat(w))),
    ...body.map(line),
    '',
    'energy per octave band (centre Hz), dB re the whole signal:',
    oline(octHead),
    oline(ow.map((w) => '-'.repeat(w))),
    ...octBody.map(oline),
  ].join('\n');
}

function wavOf(
  name: string,
  a: { left: Float32Array; right: Float32Array; sr: number },
): { bytes: Uint8Array; seconds: number; channels: number } {
  const makeup = Math.pow(10, WAV_MAKEUP_DB / 20);
  const kind = name.startsWith('bed-') ? 'bed' : name.startsWith('fallback-') ? 'fallback' : 'mix';
  const seconds = WAV_SECONDS[kind];
  const cut = Math.min(a.left.length, Math.round(seconds * a.sr));
  const l = decimate2(a.left.subarray(0, cut)).map((v) => v * makeup);
  const r = decimate2(a.right.subarray(0, cut)).map((v) => v * makeup);
  // beds are written in mono (the sum of the two sides
  const channels = kind === 'bed' ? [l.map((v, i) => 0.5 * (v + r[i]!))] : [l, r];
  return {
    bytes: encodeWav16Channels(channels, Math.round(a.sr / 2)),
    seconds,
    channels: channels.length,
  };
}

function spectrogramPng(
  left: Float32Array,
  right: Float32Array,
  sr: number,
  refDb?: number,
): { png: Buffer; maxDb: number } {
  const img = spectrogram(downmix(left, right), sr, {
    fminHz: 60,
    fmaxHz: 11000,
    width: 900,
    nfft: 1024,
    ...(refDb !== undefined ? { refDb } : {}),
  });
  return {
    png: encodeIndexedPng(img.width, img.height, img.levels, SPECTROGRAM_PALETTE),
    maxDb: img.maxDb,
  };
}

interface CpuFile {
  secs: number;
  reps: number;
  summary: Record<string, string | number>[];
}

function readCpu(file: string): {
  meta: { secs: number; reps: number; floorRenderer: number };
  rows: {
    scene: string;
    beds: string;
    nodes: number;
    points: number;
    service: number;
    tick: string;
  }[];
} | null {
  if (!existsSync(file)) return null;
  const c = JSON.parse(readFileSync(file, 'utf8')) as CpuFile;
  const floor = c.summary.find((s) => s['scene'] === 'silent context');
  return {
    meta: {
      secs: c.secs,
      reps: c.reps,
      floorRenderer: Number(floor?.['renderer cpu % (mean)'] ?? 0),
    },
    rows: c.summary
      .filter((s) => s['scene'] !== 'silent context')
      .map((s) => ({
        scene: String(s['scene']),
        beds: String(s['beds']),
        nodes: Number(s['nodes']),
        points: Number(s['over the silent context (points of one core)']),
        service: Number(s['audio service cpu % over silent']),
        tick: String(s['tick ms (mean / max)']),
      })),
  };
}

function loopControls(): { looped: BedMetrics; fresh: BedMetrics } {
  const sr = 44100;
  const seconds = 90;
  const loop = pinkNoise(Math.round(6.7 * sr), 41);
  const looped = new Float32Array(seconds * sr);
  for (let i = 0; i < looped.length; i++) looped[i] = loop[i % loop.length]!;
  const fresh = pinkNoise(seconds * sr, 43);
  return {
    looped: analyze(looped, looped, sr, { maxLagS: 30, texture: false }),
    fresh: analyze(fresh, fresh, sr, { maxLagS: 30, texture: false }),
  };
}

run('ambience renders', () => {
  it('measures every scene, draws its spectrogram and writes the numbers', () => {
    const rows: { name: string; m: BedMetrics }[] = [];
    mkdirSync(join(dir!, 'png'), { recursive: true });
    if (outDir) mkdirSync(join(resolve(outDir), 'spectrograms'), { recursive: true });
    const files: { name: string; seconds: number; channels: number; bytes: number }[] = [];
    const audio = new Map<string, { left: Float32Array; right: Float32Array; sr: number }>();

    const beforeRows: Record<string, BedMetrics> = {};
    const beforeAudio = new Map<string, { left: Float32Array; right: Float32Array; sr: number }>();
    const beforeRef = new Map<string, number>();
    if (beforeDir) {
      for (const name of BEFORE_SCENES) {
        const scenario = ALL_SCENARIOS.find((s) => s.name === name);
        const lf = join(beforeDir, `${name}.L.f32`);
        if (!scenario || !existsSync(lf)) continue;
        const left = readF32(lf);
        const right = readF32(join(beforeDir, `${name}.R.f32`));
        const sr = Math.round(left.length / scenario.seconds);
        beforeRows[name] = analyze(left, right, sr);
        beforeAudio.set(name, { left, right, sr });
        const { png, maxDb } = spectrogramPng(left, right, sr);
        beforeRef.set(name, maxDb);
        writeFileSync(join(dir!, 'png', `${name}-before.png`), png);
        if (outDir) writeFileSync(join(resolve(outDir), 'spectrograms', `${name}-before.png`), png);
      }
      writeFileSync(join(dir!, 'report-before.json'), JSON.stringify(beforeRows, null, 2));
    }

    for (const scenario of ALL_SCENARIOS) {
      const lf = join(dir!, `${scenario.name}.L.f32`);
      if (!existsSync(lf)) continue;
      const left = readF32(lf);
      const right = readF32(join(dir!, `${scenario.name}.R.f32`));
      const sr = Math.round(left.length / scenario.seconds);
      const isLoop = scenario.name.startsWith('loop-');
      const m = analyze(left, right, sr, isLoop ? { maxLagS: 30, texture: false } : {});
      rows.push({ name: scenario.name, m });
      if (isLoop) continue;
      audio.set(scenario.name, { left, right, sr });
      const { png } = spectrogramPng(left, right, sr, beforeRef.get(scenario.name));
      writeFileSync(join(dir!, 'png', `${scenario.name}.png`), png);
      if (outDir) writeFileSync(join(resolve(outDir), 'spectrograms', `${scenario.name}.png`), png);
    }

    // the music as the app plays it, and the ambience against it at the default sliders
    const musicLines: string[] = [];
    const music: { name: string; lufs: number }[] = [];
    for (const mood of MUSIC_MOODS) {
      const lf = join(dir!, `music-${mood.track}.L.f32`);
      if (!existsSync(lf)) continue;
      const l = readF32(lf);
      const r = readF32(join(dir!, `music-${mood.track}.R.f32`));
      const lufs = musicMoodLufs(l, r, 22050, mood, SETTING_DEFAULTS['audio.music']);
      music.push({ name: mood.name, lufs });
      musicLines.push(
        `music ${mood.name}: ${f(lufs)} LUFS (default music slider ${SETTING_DEFAULTS['audio.music']})`,
      );
    }
    const gainDb = ambienceGainDb(AMBIENCE_DEFAULT, AMBIENCE_BUS_DB);
    musicLines.push(
      `ambience gain at the default slider ${AMBIENCE_DEFAULT} and bus ${AMBIENCE_BUS_DB} dB: ${f(gainDb)} dB`,
    );
    musicLines.push(
      '',
      'scene: LUFS as played at the default ambience slider, and dB re the music (calm | focused 1 | busy jazz | late night):',
    );
    for (const { name, m } of rows) {
      if (name.startsWith('loop-') || name === 'transition') continue;
      const played = m.lufs + gainDb;
      musicLines.push(
        `  ${name.padEnd(22)} ${f(played)}   ${music.map((x) => f(played - x.lufs)).join(' | ')}`,
      );
    }
    const controls = loopControls();
    musicLines.push(
      '',
      `loop control (a 6.7 s noise looped): fine ${f(controls.looped.loopRaw, 3)}, envelope ${f(controls.looped.loopEnvelope, 2)}; unlooped: fine ${f(controls.fresh.loopRaw, 3)}, envelope ${f(controls.fresh.loopEnvelope, 2)}`,
    );
    writeFileSync(join(dir!, 'report.json'), JSON.stringify(rows, null, 2));
    const beforeList = Object.entries(beforeRows).map(([name, m]) => ({
      name: `${name} (before)`,
      m,
    }));
    writeFileSync(
      join(dir!, 'report.txt'),
      `${table(rows)}\n\n${musicLines.join('\n')}` +
        (beforeList.length
          ? `\n\nbefore the latest change, measured the same way:\n${table(beforeList)}\n` +
            beforeList
              .map(
                ({ name, m }) =>
                  `  ${name.padEnd(30)} played ${f(m.lufs + gainDb)}   re calm music ${f(m.lufs + gainDb - (music[0]?.lufs ?? Number.NaN))}`,
              )
              .join('\n')
          : ''),
    );

    if (outDir) {
      const out = resolve(outDir);
      for (const [name, a] of audio) {
        if (name === 'transition') continue;
        const wav = wavOf(name, a);
        writeFileSync(join(out, `${name}.wav`), wav.bytes);
        files.push({
          name: `${name}.wav`,
          seconds: wav.seconds,
          channels: wav.channels,
          bytes: wav.bytes.length,
        });
      }
      for (const [name, a] of beforeAudio) {
        if (!BEFORE_WAVS.has(name)) continue;
        const wav = wavOf(name, a);
        writeFileSync(join(out, `${name}-before.wav`), wav.bytes);
        files.push({
          name: `${name}-before.wav`,
          seconds: wav.seconds,
          channels: wav.channels,
          bytes: wav.bytes.length,
        });
      }
      const rowMap: Record<string, BedMetrics> = {};
      for (const { name, m } of rows) rowMap[name] = m;
      const cpuNow = readCpu(join(dir!, 'cpu.json'));
      const cpuBefore = beforeDir ? readCpu(join(beforeDir, 'cpu.json')) : null;
      const cpu = cpuNow?.rows ?? null;
      const cpuMeta = cpuNow?.meta ?? null;
      const benchFile = join(dir!, 'bench.json');
      const bench = existsSync(benchFile)
        ? (
            JSON.parse(readFileSync(benchFile, 'utf8')) as {
              rows: {
                scene: string;
                runs: number;
                oldMin: number;
                newMin: number;
                oldMedian: number;
                newMedian: number;
              }[];
            }
          ).rows
        : null;
      const soakFile = join(dir!, 'cpu-soak.json');
      const soak = existsSync(soakFile)
        ? ((JSON.parse(readFileSync(soakFile, 'utf8')) as { soak: number[] | null }).soak ?? null)
        : null;
      files.sort((x, y) => (x.name < y.name ? -1 : 1));
      writeFileSync(
        join(out, 'README.md'),
        buildReadme({
          rows: rowMap,
          music,
          gainDb,
          wavMakeupDb: WAV_MAKEUP_DB,
          control: controls,
          cpu,
          cpuMeta,
          cpuBefore: cpuBefore?.rows ?? null,
          bench,
          soak,
          files,
          before: beforeRows,
        }),
      );
    }
    expect(rows.length).toBeGreaterThan(0);
  }, 900_000);
});
