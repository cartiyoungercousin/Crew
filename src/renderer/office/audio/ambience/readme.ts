import { round } from '../warm/analysis';
import { AMBIENCE_BUS_DB, AMBIENCE_DEFAULT } from './levels';
import type { BedMetrics } from './measure';
import { OCTAVE_CENTERS } from './measure';
import {
  AMBIENT_KINDS,
  BED_KINDS,
  BED_TRIM_DB,
  TOTAL_POWER_CAP,
  computeTargets,
  type BedKind,
} from './mixer';
import { BED_CALIBRATION_DB } from './beds/calibration';
import type { AmbientSource } from './ambientSources';
import { MIX_SCENARIOS } from './scenarios';

export interface ReadmeInput {
  rows: Record<string, BedMetrics>;
  music: { name: string; lufs: number }[];
  gainDb: number;
  wavMakeupDb: number;
  /** the loop test's control: a deliberately looped noise measured the same way */
  control: { looped: BedMetrics; fresh: BedMetrics };
  cpu:
    | {
        scene: string;
        beds: string;
        nodes: number;
        points: number;
        service: number;
        tick: string;
      }[]
    | null;
  cpuMeta: { secs: number; reps: number; floorRenderer: number } | null;
  // The same cost table measured before the latest change to the beds (for the before and after
  // columns)
  cpuBefore?:
    | {
        scene: string;
        beds: string;
        nodes: number;
        points: number;
        service: number;
        tick: string;
      }[]
    | null;
  soak: number[] | null;
  bench?:
    | {
        scene: string;
        runs: number;
        oldMin: number;
        newMin: number;
        oldMedian: number;
        newMedian: number;
      }[]
    | null;
  files: { name: string; seconds: number; channels: number; bytes: number }[];
  before?: Record<string, BedMetrics>;
}

const f = (v: number, d = 1): string => (Number.isFinite(v) ? String(round(v, d)) : '-inf');

const MAKE: Record<BedKind, { made: string; moves: string }> = {
  waterfall: {
    made: 'a far-off fall in two layers of pink noise, each with a steep low-pass: a body (a hump around 400 Hz, gone by 2 kHz) and a hush above it (around 1 kHz, gone by 3 kHz); nothing above 3 kHz, no white hiss; left and right are different noise',
    moves:
      'each layer swells and eases on its own slow random signals (0.1 to 1 Hz); nothing fast moves it',
  },
  stream: {
    made: 'a pink body around 800 Hz and two soft babbling bands (pink, 1.7 kHz and a resonant 1.2 kHz), all three through one low-pass at 2.4 kHz, and bubbles: five reused sine voices, each a chirp that rises 22 to 90 % in 30 to 90 ms',
    moves:
      'the babble flutters gently at 4 to 14 Hz; 9 to 26 bubbles a second, the rate wandering; small bubbles high (up to 1.5 kHz), short and quiet',
  },
  fountain: {
    made: 'a steady jet and splash of hiss around 2.4 kHz (low-passed at 3.6 kHz), the low resonance of a basin (380 Hz) and six reused voices of droplets (1 to 3.6 kHz) with the odd low plop',
    moves: '22 to 46 droplets a second, the splash flutters gently, the basin breathes',
  },
  rain: {
    made: 'a hiss (white, 2 kHz, low-passed at 4.2 kHz) and a wash (pink, 1.1 kHz), and four reused noise voices that tick single drops (a 4 to 14 ms band-passed burst, starting over 1.2 ms, somewhere in 1.1 to 5.2 kHz)',
    moves:
      '40 to 80 drops a second, loudness log-normal (mostly small, a few big), each placed anywhere across the stereo field; the intensity drifts',
  },
  waves: {
    made: 'a quiet sea (pink, 380 Hz) and two alternating swell voices: noise whose low-pass opens from 220-320 Hz to 1.7-3 kHz on a sine-squared swell and then runs out, with a foam fizz after the crest',
    moves:
      'one wave every 6.5 to 12 s (never evenly), each with its own length, height, brightness and place',
  },
  wind: {
    made: 'two layers (a body at 420 Hz and the air in the gust at 1.5 kHz) that follow gust signals at different strengths, so a stronger gust is higher and brighter without sweeping any filter',
    moves: 'slow gusts (0.1 Hz) with rare peaks, a gust of its own for each layer',
  },
  leaves: {
    made: 'two crackle layers (noise bands at 2 and 4.2 kHz) multiplied by a spiky signal',
    moves: '10 to 30 bursts a second, the whole thing rising and falling with the gusts',
  },
  birds: {
    made: "seven species-like patterns (sparrow, robin, chickadee, dove, warbler, blackbird, tit): every note is a sine oscillator with a periodic wave (fundamental plus second and third harmonic), a pitch curve and an amplitude curve; every phrase has its own place, distance (loudness and low-pass) and a dark two-tap echo; the robin sings on the music's F pentatonic",
    moves:
      'a phrase every 4.5 s (a full dawn chorus) to 26 s (a faint presence), exponential gaps, lulls and flurries over minutes, an answer from somewhere else now and then; the species follow the hour',
  },
  'night-insects': {
    made: 'four crickets: a 4.1 to 5.0 kHz carrier switched on in 3 to 5 short pulses (30 to 38 a second), each with its own pitch, tempo and place',
    moves:
      '1.5 to 2.7 chirps a second each, a pause for breath now and then; more crickets join as the presence rises',
  },
  city: {
    made: 'a murmur and body (pink, 260 Hz, 60 to 800 Hz) and a car going by on a far road: a 7 to 12 s swell whose pitch arcs up and down while it crosses the field',
    moves: 'the murmur breathes on two signals; a car every 14 to 40 s',
  },
  fire: {
    made: 'a flame body (pink, 500 Hz), a 5.5 kHz sizzle, and four reused voices that tick embers: log-normal loudness, clusters, an occasional bigger snap with a low thump',
    moves: '3 to 9 crackles a second, in waves',
  },
  room: {
    made: 'air (pink, 200 Hz) and a faint body (800 Hz)',
    moves: 'a slow breathing of a couple of dB',
  },
};

const BED_ORDER: BedKind[] = [
  'waterfall',
  'stream',
  'fountain',
  'rain',
  'waves',
  'wind',
  'leaves',
  'birds',
  'night-insects',
  'city',
  'fire',
  'room',
];

export function buildReadme(input: ReadmeInput): string {
  const { rows, music, gainDb } = input;
  const lines: string[] = [];
  const out = (s = ''): void => void lines.push(s);

  out('# The ambience layer: renders, measurements, checks');
  out();
  out(
    "Birds, water, wind and the other quiet beds that match what the window shows (`src/renderer/office/audio/ambience/`). All of it is made in code with Web Audio: no recording is downloaded, bundled or sampled. The files here are what the layer produces, rendered with an `OfflineAudioContext` inside the app's own Chromium from the same engine, beds and mixer steps the app plays, so you can hear and measure them without running the app.",
  );
  out();
  out('Regenerate everything (about two minutes, nothing leaves the machine):');
  out();
  out('```');
  out('npx electron-vite build');
  out(
    'node scripts/e2e/ambience-render.mjs --out <dir>          # the scenes, as raw float32 channel files',
  );
  out(
    'node scripts/e2e/ambience-music-dump.mjs --out <dir>      # the two music tracks, decoded, for the comparison',
  );
  out(
    'CREW_AMBIENCE_DIR=<dir> CREW_AMBIENCE_OUT=docs/audio/ambience npx vitest run src/renderer/office/audio/ambience/ambienceExport.test.ts',
  );
  out('```');
  out();
  out(
    'To compare with an earlier state of the beds, render that state into another folder first (the same two commands, and `ambience-cpu.mjs --out <dir>/cpu.json` for the cost) and add `CREW_AMBIENCE_BEFORE=<that folder>` to the last command: the `*-before.wav` files, the before and after tables and the `*-before.png` spectrograms come from it. `node scripts/e2e/ambience-probe.mjs` reruns the probes of how the browser plays noise at a drifting speed (below).',
  );
  out();
  out(
    'Every WAV is 16-bit PCM at 22.05 kHz (nothing of interest is above 11 kHz) with the same +' +
      input.wavMakeupDb +
      ' dB added, so they are comfortable to audition and their levels stay comparable with each other. In the app the layer is then brought down by the bus trim and the Ambience slider (below).',
  );
  out();
  out('## The files');
  out();
  out('| file | what | length | channels | size |');
  out('|---|---|---|---|---|');
  for (const file of input.files)
    out(
      `| \`${file.name}\` | ${describeFile(file.name)} | ${file.seconds} s | ${file.channels === 1 ? 'mono' : 'stereo'} | ${f(file.bytes / 1e6, 2)} MB |`,
    );
  out();
  out(
    'Spectrograms of every scene are in `spectrograms/` (60 Hz to 11 kHz, time left to right, 72 dB of range, each scaled to its own loudest cell, except that the scenes of the soft-water pass below are drawn on the same scale as their `*-before.png`, so a quieter, softer render looks it).',
  );
  out();

  out("## Where the owner's birds come from");
  out();
  out(
    'The brief said there are no bird recordings in the repo, so the birds the owner hears must be inside the music. I looked, and could not confirm that.',
  );
  out();
  out(
    '- **No bird files.** `assets/audio/` holds the two music tracks (`lofi-hip-hop-loop`, `jazz-improvisation-looped`) and the sound-effect folders; nothing in `assets/manifest.json`, `ASSETS.md` or the code names a bird, a chirp or a nature sound (the one "chirp" is the call ring, whose manifest note says "a gentle two-note question chirp").',
  );
  out(
    '- **The lo-fi track** (decoded in the renderer and drawn as spectrograms of its whole length): a drum loop of short ticks every half second, instruments, a noisy riser, and in its quiet intro and breakdown a few faint, short, curved blips between about 7.7 and 8.7 kHz (around 4.4 s, 60 s, 65 s and 76 s, 26 to 35 dB under the loudest high-band peak) that could be a distant chirp layer or high synth plucks. A strict detector for thin, short, swept tones above 6.5 kHz finds nothing in either track; a loose one finds 22 candidates in the lo-fi track and 6 in the jazz track, most within a few hundred hertz of the band edge (hi-hat and string harmonics, not birds). Nothing reads as a bird recording.',
  );
  out(
    '- **They would not be audible anyway.** The music director low-passes the lo-fi track at 1.8 kHz in the calm mood, 1.2 kHz late at night and 6 kHz with one agent working, so anything at 7 to 9 kHz is 26 dB down or more even before it was faint.',
  );
  out(
    '- **The likeliest chirps the owner already hears** are the Warm kit\'s own sounds: the stream pop is "a tiny, very quiet bubble" (a rising 26 ms glide on A4 to G5) played up to eight times a second while an agent streams, and the subagent pop and call ring are rising pairs: all of them read as bird-like chirps. That is a guess, not a finding; the owner can say which.',
  );
  out();
  out(
    'Whatever it was, the layer now has birds of its own (and the fallback keeps them by day even when the backdrop publishes nothing).',
  );
  out();

  out('## How each bed is made');
  out();
  out('| bed | made of | what moves |');
  out('|---|---|---|');
  for (const kind of BED_ORDER) out(`| ${kind} | ${MAKE[kind].made} | ${MAKE[kind].moves} |`);
  out();
  out('What every bed shares, and why none of it loops or clicks:');
  out();
  out(
    "- **Seamless noise, made once.** The noise buffers (pink 11.3 s and 15.7 s at 24 kHz, white 5.3 s and 7.1 s at the context's rate; prime lengths, so no two share a loop period) are generated with their filters primed on their own tails, so the sample after the last is the one the filter would have made next; the right channel is the left started 41 % of the way round, which is as far from it as a second noise. They and six slow control signals (0.1 Hz to 22 Hz; 11 to 97 s long) are made one buffer per idle moment (about 15 MB in all) and shared by every bed.",
  );
  out(
    "- **Nothing plays the same way twice.** Every noise source starts at a random point and picks a new playback speed within 7 % every 2.5 to 5 s (reached smoothly), each band has its own slow modulators, taken in turn from two shared sources of each kind that pick new speeds every 18 to 30 s, so the buffers' loop points never line up. The events (bubbles, drops, crackles, chirps, phrases, waves, cars) are Poisson-spaced and drawn from log-normal and per-species distributions.",
  );
  out(
    '- **Cheap.** A bed is a handful of nodes: each layer is one chain (a two-channel source, a band-pass and often a low-pass, a gain) that carries both sides; the slow signals are shared by the whole layer (a dozen sources however many beds); short events ring on pools of reused voices (automation only); sources are started once and stopped when a bed has faded out, and every node is disconnected a moment later, so a silenced layer costs nothing; no ScriptProcessor, no per-sample JavaScript, no swept filters (a swept filter costs a coefficient update per sample). The only JavaScript at run time is a 200 ms tick (a fraction of a millisecond).',
  );
  out(
    '- **No clicks.** Levels move by exponential glides of seconds (rise 1.8 s, fall 2.6 s, a silenced layer 0.5 s) and are handed to the audio thread as `setTargetAtTime`; every note and pulse starts and ends at zero.',
  );
  out(
    "- **Soft tops.** Every hiss is behind a real low-pass (a flat Butterworth, so nothing rings), the far-off water has nothing above 3 kHz and no white noise at all, and nothing moves a top end faster than a few hertz. A wide band-pass is not a roll-off (Q 0.5 lets everything above its centre through at 6 dB an octave), and a noise whose speed drifts is brightened and dulled by the browser's linear interpolation, which is only inaudible below about 4 kHz (`Bag.noise` says why).",
  );
  out();

  out('## Loudness: next to the music');
  out();
  out(
    `Every bed is calibrated to about -32 LUFS at full presence (\`beds/calibration.ts\`), the mixer weights them against each other by ear (\`BED_TRIM_DB\`), and the engine's ambience bus is ${AMBIENCE_BUS_DB} dB with the Ambience slider at ${AMBIENCE_DEFAULT} (the slider's curve is the app's, \`sliderGain\`): **${f(gainDb)} dB at the default**. The music is measured as the app plays it (the director's low-pass, the mood's trim, the energy dial, the default music slider; stereo, BS.1770-4 integrated loudness of the whole track).`,
  );
  out();
  out('| music | LUFS |');
  out('|---|---|');
  for (const m of music) out(`| ${m.name} | ${f(m.lufs)} |`);
  out();
  out(
    '| scene (full presence unless noted) | solo, LUFS | played at the default, LUFS | dB re calm music | re late night | re busy (jazz) |',
  );
  out('|---|---|---|---|---|---|');
  const relNum = (lufs: number, i: number): number =>
    music[i] ? lufs + gainDb - music[i]!.lufs : Number.NaN;
  const rel = (lufs: number, i: number): string =>
    Number.isNaN(relNum(lufs, i)) ? '-' : f(relNum(lufs, i));
  for (const kind of BED_ORDER) {
    const m = rows[kind === 'room' ? 'bed-room' : `bed-${kind}`];
    if (m)
      out(
        `| ${kind} | ${f(m.lufs)} | ${f(m.lufs + gainDb)} | ${rel(m.lufs, 0)} | ${rel(m.lufs, 3)} | ${rel(m.lufs, 2)} |`,
      );
  }
  const MIX_NAMES = [
    'fallback-day',
    'fallback-night',
    'mix-home-view',
    'mix-day-waterfall',
    'mix-rainy-afternoon',
    'mix-night-stream',
  ];
  for (const name of MIX_NAMES) {
    const m = rows[name];
    if (m)
      out(
        `| **${name}** | ${f(m.lufs)} | ${f(m.lufs + gainDb)} | ${rel(m.lufs, 0)} | ${rel(m.lufs, 3)} | ${rel(m.lufs, 2)} |`,
      );
  }
  out();
  const loudest = (names: string[]): { name: string; lufs: number } => {
    let best = { name: '-', lufs: Number.NEGATIVE_INFINITY };
    for (const n of names) {
      const m = rows[n];
      if (m && m.lufs > best.lufs) best = { name: n, lufs: m.lufs };
    }
    return best;
  };
  const loudBed = loudest(BED_ORDER.filter((k) => k !== 'room').map((k) => `bed-${k}`));
  const loudMix = loudest(MIX_NAMES.filter((n) => n.startsWith('mix-')));
  out(
    `The loudest single bed (${loudBed.name.replace('bed-', '')}) sits ${f(Math.abs(relNum(loudBed.lufs, 0)))} dB under the calm music; the loudest mix (${loudMix.name}) is ${f(Math.abs(relNum(loudMix.lufs, 0)))} dB under it (a power cap holds a crowded scene to about 2 dB over one full bed). The far-off water (the waterfall and the stream, which is what the home view plays most of the time) is trimmed down on purpose and sits well behind everything else. At the top of the slider the layer is 3.6 dB louder than its default. The fallback (nothing published) is a room tone about ${f(Math.abs(relNum(rows['bed-room']?.lufs ?? Number.NaN, 0)))} dB under the music and birds a phrase at a time. Beds trim (dB, by ear): ${BED_ORDER.map((k) => `${k} ${BED_TRIM_DB[k]}`).join(', ')}; calibration (dB, to a common loudness): ${BED_ORDER.map((k) => `${k} ${BED_CALIBRATION_DB[k]}`).join(', ')}.`,
  );
  out();
  out(
    'Ducking: a stinger (done, approval, error) steps the ambience back 4 dB for about a second, an approval waiting dips it 3 dB with the music, a voice ducks it to 0.4.',
  );
  out();
  const powerOf = (sources: AmbientSource[], hour: number): number => {
    const t = computeTargets({ sources, hour, allowed: true, fallback: true });
    return BED_KINDS.reduce((s, k) => s + t[k].gain ** 2, 0);
  };
  const capRows = [
    ...MIX_SCENARIOS.filter((s) => s.steps[0]?.sources).map((s) => ({
      name: s.name,
      power: powerOf(s.steps[0]!.sources!, s.steps[0]!.hour ?? 12),
    })),
    {
      name: 'everything at once (all ten beds at full presence, the dev scene)',
      power: powerOf(
        AMBIENT_KINDS.map((kind) => ({ kind, level: 1, pan: 0 })),
        7,
      ),
    },
  ];
  out(
    `The power cap (${TOTAL_POWER_CAP}: the sum of the squares of every bed's gain, where one full bed with no trim is 1) is unchanged and was re-checked against the trims above. What the scenes sum to: ${capRows.map((r) => `${r.name} ${f(r.power, 2)}`).join('; ')}. Only the dev scene with everything at full presence reaches the cap; the ordinary scenes (the home view first) are far under it, so the cap never touches them.`,
  );
  out();

  const before = input.before ?? {};
  const oldFall = before['bed-waterfall'];
  const newFall = rows['bed-waterfall'];
  if (oldFall && newFall) {
    const calmDb = (m: BedMetrics): string => f(relNum(m.lufs, 0));
    const home = { old: before['mix-home-view'], now: rows['mix-home-view'] };
    out('## Soft water: what was wrong with the waterfall, and what changed');
    out();
    out(
      'The owner, listening to the home view (the islet\'s waterfall and stream are on screen most of the time): "the waterfall noise is a bit too loud/crunchy". There is no recording to compare by ear here, so every claim below is a measurement of the render (the old renders are kept as `*-before.wav`, with `spectrograms/*-before.png` beside the new ones).',
    );
    out();
    out('**What was wrong** (before, measured):');
    out();
    out(
      `1. **A hiss band that was really a high shelf.** The splash was white noise through a band-pass of Q 0.5 at 6.6 kHz. A band-pass that wide passes everything above its centre at only 6 dB an octave (3 dB down at 2.4 times the centre frequency), so it was hiss from 3 kHz to the top of the spectrum, with the 2.3 kHz wash (Q 0.55) under it. The old waterfall rolled off at ${f(oldFall.texture.rolloffDbPerOct)} dB an octave from 1 to 8 kHz (pink is -3), had ${f(oldFall.above4kPct)} % of its energy above 4 kHz and ${f(oldFall.texture.above8kPct)} % above 8 kHz, and a spectral centroid of ${f(oldFall.centroidHz, 0)} Hz. That is the grit. The first README even counted it a feature ("the water's hiss and the birds sit in air the music does not use and stay clear at that level"); it was the wrong goal for something meant to be ignored.`,
    );
    out(
      `2. **Too loud for something to ignore.** The waterfall was trimmed 0 dB (calibrated to -32 LUFS at full presence): ${f(Math.abs(relNum(oldFall.lufs, 0)))} dB under the calm music on its own, and the home view (waterfall at 0.86, stream at 0.5, a breeze, a few birds) played at ${home.old ? `${f(Math.abs(relNum(home.old.lufs, 0)))} dB` : 'a similar level'} under it, within a dB or so of the loudest scene the layer made.`,
    );
    out(
      '3. **Fast movement of the top end.** The splash was amplitude-modulated at 4 Hz ("sparkle") and by gusts, the stream\'s babble at 14 Hz (the flutter, which is the start of the range the ear hears as roughness) and the fountain\'s hiss at 14 Hz: a tremolo on hiss is a sizzle.',
    );
    out(
      "4. **A beat inside white noise whose speed drifts (small, now designed out).** The browser plays a looping buffer at any speed other than 1 by linear interpolation, which brightens and dulls the top octaves in turn: a probe of 20 s of white noise played at a speed of 1.003 shows a line 35 dB over the spectrum around it at 132 Hz (and its harmonics) in the power envelope, and at a speed of 1.07 the line is at 3.1 kHz (it sits at (speed - 1) x the sample rate, so as the drift wanders the beat sweeps through the roughness range); at a speed of exactly 1 there is no line. Measured on the old splash layer the fluctuation it adds is small next to the noise's own (a 20 to 300 Hz modulation index of 0.136 against 0.121 for a fixed speed), so it is a contributor and not the cause; it is gone anyway because the far-off beds have no white noise any more and the white ones are low-passed under 4.2 kHz, where the beat is under half a dB (`Bag.noise` says so).",
    );
    out(
      "5. **Checked and clean** (so not the cause): clicks (0 in every bed but the fire), zipper lines (a few dB, which is chance; the 4 kHz control buffers move a gain with their zipper at least 69 dB under the modulation itself), narrow lines in the spectrum (0), crackle (the waterfall's HF kurtosis was " +
        f(oldFall.texture.hfKurtosis) +
        ', which is Gaussian), clipping and a pumping limiter (the old waterfall peaked at ' +
        f(oldFall.peakDb) +
        " dBFS, and nothing in the ambience's path is a limiter or compressor), unsmoothed control steps (every level, pan and drift is a `setTargetAtTime`; the slow signals are 4 kHz buffers read through the browser's interpolation, which is smooth), and denormals (the audio thread flushes them).",
    );
    out();
    out('**What changed:**');
    out();
    out(
      '- **The waterfall is rebuilt as a far-off fall:** two layers of pink noise (a body around 400 Hz and a hush around 1 kHz), each with a steep Butterworth low-pass (1.8 and 2.6 kHz) after a wide band-pass, and nothing else: no white noise, no 4 Hz sparkle, no gusts. Slow swells only (0.1 to 1 Hz). It is also cheaper to run: 13 nodes against 16, and one noise source fewer.',
    );
    out(
      "- **The stream, fountain and rain get the same treatment, less drastically** (they are brighter by nature): the stream's white band becomes pink and all its bands share a low-pass at 2.4 kHz, with the flutter halved and the bubbles lower (330 to 1500 Hz) and quieter; the fountain's jet is low-passed at 3.6 kHz and its droplets sit at 1 to 3.6 kHz and a little quieter; the rain's hiss is low-passed at 4.2 kHz, its drops are 1.1 to 5.2 kHz and start over 1.2 ms instead of 0.6.",
    );
    out(
      `- **Levels:** every changed bed was re-calibrated to the same -32 LUFS as before (\`beds/calibration.ts\`), then the trims put the waterfall at ${BED_TRIM_DB.waterfall} dB, the stream at ${BED_TRIM_DB.stream} dB, the fountain at ${BED_TRIM_DB.fountain} dB and the rain at ${BED_TRIM_DB.rain} dB (were 0, -1, -2 and -1). The Ambience slider's default stays ${AMBIENCE_DEFAULT}: it is also the level of the birds, wind and the rest, which nobody asked to have quieter, and a stored slider position would not follow a new default anyway.`,
    );
    out(
      '- **A new scene, `mix-home-view`,** is what the backdrop actually publishes most of the time (the waterfall at 0.86 and the stream at 0.5 on the right of the window, the light breeze, a thin flock), so it is the scene to judge by; and `measure.ts` gained the texture numbers above.',
    );
    out();
    out(
      '| scene | | LUFS (solo) | at the default, dB re calm music | centroid Hz | above 4 kHz % | above 8 kHz % | roll-off dB/oct | grain dB | HF kurtosis | clicks | zipper dB | lines |',
    );
    out('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const name of Object.keys(before)) {
      const o = before[name]!;
      const n = rows[name];
      if (!n) continue;
      for (const [label, m] of [
        ['before', o],
        ['**after**', n],
      ] as const) {
        out(
          `| ${label === 'before' ? name : ''} | ${label} | ${f(m.lufs)} | ${calmDb(m)} | ${f(m.centroidHz, 0)} | ${f(m.above4kPct)} | ${f(m.texture.above8kPct)} | ${f(m.texture.rolloffDbPerOct)} | ${f(m.texture.grainDb)} | ${f(m.texture.hfKurtosis)} | ${m.clicks} | ${f(m.texture.zipperDb)} | ${m.texture.tonalLines} |`,
        );
      }
    }
    out();
    out(
      "Reading it: the waterfall and the stream lose their top end and 5 to 6 dB of loudness (in the mixes the loudness falls by a little less, because the birds, wind and crickets, which were not changed, now carry more of it); the fountain and rain, brighter by nature, lose most of their hiss. In the two mixes with birds or crickets the kurtosis and grain are now the birds' and crickets' (short tonal events by design, not noise that crackles) and the share above 4 kHz of the night mix is mostly the crickets, which are now the loudest thing in it. Every scene still reads 0 clicks, no zipper line over a few dB, and no narrow lines beyond the ones the tonal beds (birds, crickets) bring.",
    );
    out();
  }

  out('## The beds, measured');
  out();
  out(
    '| scene | LUFS | loudest 400 ms | RMS dB | peak dB | centroid Hz | above 4 kHz % | breathing (dB, range) | clicks | loop (fine / envelope) | L/R |',
  );
  out('|---|---|---|---|---|---|---|---|---|---|---|');
  const sceneRows = Object.keys(rows).filter((n) => !n.startsWith('loop-'));
  for (const name of sceneRows) {
    const m = rows[name]!;
    const loop = rows[name.replace(/^bed-/, 'loop-')];
    out(
      `| ${name} | ${f(m.lufs)} | ${f(m.momentaryMaxLufs)} | ${f(m.rmsDb)} | ${f(m.peakDb)} | ${f(m.centroidHz, 0)} | ${f(m.above4kPct)} | ${f(m.breathDb, 2)} (${f(m.breathRangeDb)}) | ${m.clicks} | ${loop ? `${f(loop.loopRaw, 3)} / ${f(loop.loopEnvelope, 2)}` : '-'} | ${f(m.stereoCorrelation, 2)} |`,
    );
  }
  out();
  out('Energy per octave band, dB relative to the whole signal:');
  out();
  out(`| scene | ${OCTAVE_CENTERS.join(' | ')} |`);
  out(`|---|${OCTAVE_CENTERS.map(() => '---').join('|')}|`);
  for (const name of sceneRows)
    out(`| ${name} | ${rows[name]!.octaveDb.map((d) => f(d)).join(' | ')} |`);
  out();
  out(
    'Texture (what makes a noise read as soft or as harsh and grainy; all of these fall as a sound gets softer, and `measure.ts` says exactly what each one is): the share of energy at 8 kHz and above, the slope of the spectrum from 1 to 8 kHz (white 0, pink -3, brown -6 dB per octave), the grain (the power of the 20 to 250 Hz amplitude modulation of the 1.5 to 8 kHz band, in dB next to the whole signal), the excess kurtosis of that band (0 for smooth Gaussian noise, high for crackle and ticks), the strongest zipper line (a line at the 128-sample render quantum or the control rate in the power envelope, dB over its neighbours: a few dB is chance), and the number of narrow lines in the long-term spectrum.',
  );
  out();
  out('| scene | above 8 kHz % | roll-off dB/oct | grain dB | HF kurtosis | zipper dB | lines |');
  out('|---|---|---|---|---|---|---|');
  for (const name of sceneRows) {
    const t = rows[name]!.texture;
    out(
      `| ${name} | ${f(t.above8kPct)} | ${f(t.rolloffDbPerOct)} | ${f(t.grainDb)} | ${f(t.hfKurtosis)} | ${f(t.zipperDb)} | ${t.tonalLines} |`,
    );
  }
  out();

  out('## No clicks, no loops');
  out();
  out(
    '**Clicks.** A sample counts when its step is more than 14 times the typical step in the 90 ms around it (a hard seam, a gain jump or an unramped start would). Every scene reads 0 except the fire, whose embers are the clicks by design (an ember is a 1 ms tick; the count is the few that clear the bar). The `transition` scene (a stream, a crossfade to a waterfall, silence, a mute and an unmute, a wind) reads 0, and its spectrogram shows the crossfades as smooth steps in level.',
  );
  out();
  out(
    "**Loops.** Each bed was rendered again for 90 s (`loop-*`) and its strongest repeat measured at lags of 1.5 to 30 s two ways: the correlation of the signal's fine structure with itself (first-differenced, so slow rumble does not count), and the same for its loudness envelope with the slow trend taken out (the pattern of swells and lulls). The numbers are in the table above. For reference, the same two measurements of a noise that really does loop:",
  );
  out();
  out('| signal | fine structure | envelope |');
  out('|---|---|---|');
  out(
    `| pink noise, a 6.7 s buffer looped (control) | ${f(input.control.looped.loopRaw, 3)} | ${f(input.control.looped.loopEnvelope, 2)} |`,
  );
  out(
    `| pink noise, not looped (control) | ${f(input.control.fresh.loopRaw, 3)} | ${f(input.control.fresh.loopEnvelope, 2)} |`,
  );
  out();
  out(
    'The beds read like the unlooped control (fine structure 0.004 to 0.008 for the noise beds; the tonal beds, birds and crickets, carry a phase-coherent carrier, so their fine-structure number is not meaningful and their envelope is the one that counts; envelope values of 0.1 to 0.4 are what 90 s of random swells give by chance).',
  );
  out();

  if (input.cpu && input.cpuMeta) {
    out('## What it costs');
    out();
    out(
      `Measured in isolation (\`scripts/e2e/ambience-cpu.mjs\`: the real engine on a real-time AudioContext in a blank page of the app's Chromium, the 200 ms tick as in the app, ${input.cpuMeta.secs} s per scene after 12 s to settle, ${input.cpuMeta.reps} repetitions, Chromium's own per-process CPU accounting). The silent context is the floor (${f(input.cpuMeta.floorRenderer, 2)} % of one core); the next column is what each scene adds. The audio render thread runs inside the renderer process; the audio service process is the output device.`,
    );
    out();
    const cpuBefore = input.cpuBefore ?? null;
    out(
      cpuBefore
        ? '| scene | beds | nodes (before) | renderer, points of one core over the floor | before the soft-water pass | audio service, over the floor | tick ms (mean / max) |'
        : '| scene | beds | nodes | renderer, points of one core over the floor | audio service, over the floor | tick ms (mean / max) |',
    );
    out(cpuBefore ? '|---|---|---|---|---|---|---|' : '|---|---|---|---|---|---|');
    for (const c of input.cpu) {
      const old = cpuBefore?.find((x) => x.scene === c.scene);
      out(
        cpuBefore
          ? `| ${c.scene} | ${c.beds} | ${c.nodes}${old ? ` (${old.nodes})` : ''} | ${f(c.points, 2)} | ${old ? f(old.points, 2) : '-'} | ${f(c.service, 2)} | ${c.tick} |`
          : `| ${c.scene} | ${c.beds} | ${c.nodes} | ${f(c.points, 2)} | ${f(c.service, 2)} | ${c.tick} |`,
      );
    }
    out();
    if (input.soak && input.soak.length > 0) {
      out(
        `Over time: a day by a waterfall run for ${input.soak.length * 30} s, renderer CPU per 30 s: ${input.soak.map((v) => f(v, 2)).join(', ')} %. There is no climb (automation that grew without end would show as one): it stays between ${f(Math.min(...input.soak), 2)} and ${f(Math.max(...input.soak), 2)} %.`,
      );
      out();
    }
    if (cpuBefore) {
      const twice = (scene: string): string => {
        const was = cpuBefore.find((x) => x.scene === scene);
        const now = input.cpu?.find((x) => x.scene === scene);
        return was && now ? `${f(was.points, 2)} and ${f(now.points, 2)}` : '-';
      };
      out(
        `These real-time numbers are the mean of the repetitions and wander by a point or so from run to run (the two fallback scenes, whose beds did not change, read ${twice('fallback by day')} by day and ${twice('fallback by night')} by night in the two runs), so read the two columns as the same within the measurement. \`scripts/e2e/ambience-bench.mjs\` compares the cost more steadily: it renders the scenes offline with the old beds and the new alternately in one page (the graph's work and the scheduling, no audio device):`,
      );
      out();
      const bench = input.bench ?? null;
      if (bench && bench.length > 0) {
        out('| scene | old, ms (fastest / median) | new, ms (fastest / median) | new over old |');
        out('|---|---|---|---|');
        for (const b of bench) {
          const pct = (a: number, z: number): string =>
            `${a <= z ? '+' : ''}${f((z / a - 1) * 100, 0)} %`;
          out(
            `| ${b.scene} | ${f(b.oldMin, 0)} / ${f(b.oldMedian, 0)} | ${f(b.newMin, 0)} / ${f(b.newMedian, 0)} | ${pct(b.oldMin, b.newMin)} / ${pct(b.oldMedian, b.newMedian)} |`,
          );
        }
        out();
        out(
          `(The fastest run of ${bench[0]!.runs} alternating ones is the steadier figure; the median wanders by several percent either way.) The waterfall bed got cheaper, the home view a little cheaper, and the stream, fountain and rain, which keep their node counts (their added low-pass is paid for by a gain node each that was not needed), cost the same within a few percent.`,
        );
        out();
      }
    }
  }
  return lines.join('\n') + '\n';
}

function describeFile(file: string): string {
  const name = file.replace(/\.wav$/, '');
  if (name.endsWith('-before'))
    return `the old ${name.replace(/-before$/, '')}, as it sounded before the soft-water pass (for comparison)`;
  if (name.startsWith('bed-')) return `the ${name.slice(4)} bed alone at full presence`;
  if (name.startsWith('fallback-'))
    return `nothing published, ${name.slice(9)}: room tone and ${name.endsWith('day') ? 'birds' : 'crickets'}`;
  if (name === 'mix-day-waterfall')
    return 'a morning by a waterfall on the left, wind and leaves, birds';
  if (name === 'mix-home-view')
    return "the home view: the islet's waterfall and stream far off on the right, a light breeze, a thin flock";
  if (name === 'mix-rainy-afternoon')
    return 'a wet afternoon: rain building, wind, a far city, leaves; the birds hushed';
  if (name === 'mix-night-stream')
    return 'a clear night: a stream on the right, crickets, a faint breeze';
  if (name === 'transition')
    return 'stream, crossfade to a waterfall, nothing, mute, unmute, wind (no settling: the first fade-in is kept)';
  return file;
}
