import { describe, expect, it } from 'vitest';
import {
  MAX_RECORDING_SECONDS,
  MAX_WAV_BYTES,
  WHISPER_SAMPLE_RATE,
  encodeRecording,
  encodeWav,
  floatToPcm16,
  parseWav,
  resample,
} from './wav';

const sine = (rate: number, seconds: number, hz = 440, amp = 0.5) =>
  Float32Array.from(
    { length: Math.round(rate * seconds) },
    (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate),
  );

describe('resample', () => {
  it('returns a copy at the same rate and an empty array for no input', () => {
    const input = Float32Array.from([0.1, 0.2, 0.3]);
    const out = resample(input, 16000, 16000);
    expect([...out]).toEqual([...input]);
    expect(out).not.toBe(input);
    expect(resample(new Float32Array(0), 48000, 16000).length).toBe(0);
  });

  it('downsamples 48 kHz to 16 kHz with a third of the samples', () => {
    const out = resample(sine(48000, 1), 48000, 16000);
    expect(out.length).toBe(16000);
  });

  it('keeps the tone: a 440 Hz sine stays a 440 Hz sine at similar amplitude', () => {
    const out = resample(sine(44100, 1), 44100, 16000);
    expect(out.length).toBe(16000);
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeGreaterThan(0.45);
    expect(peak).toBeLessThanOrEqual(0.5001);
    // count upward zero crossings = frequency
    let crossings = 0;
    for (let i = 1; i < out.length; i++) if (out[i - 1]! < 0 && out[i]! >= 0) crossings++;
    expect(Math.abs(crossings - 440)).toBeLessThanOrEqual(2);
  });

  it('averages the samples it covers when going down', () => {
    const out = resample(Float32Array.from([1, 1, 1, -1, -1, -1]), 3, 1);
    expect([...out]).toEqual([1, -1]);
  });

  it('interpolates when going up', () => {
    const out = resample(Float32Array.from([0, 1]), 1, 2);
    expect([...out]).toEqual([0, 0.5, 1, 1]);
  });

  it('refuses nonsense rates', () => {
    expect(() => resample(new Float32Array(1), 0, 16000)).toThrow();
    expect(() => resample(new Float32Array(1), 16000, -1)).toThrow();
  });
});

describe('floatToPcm16', () => {
  it('maps -1, 0 and 1 to the full 16-bit range and clamps', () => {
    expect([...floatToPcm16(Float32Array.from([-1, 0, 1, 2, -2, NaN]))]).toEqual([
      -32768, 0, 32767, 32767, -32768, 0,
    ]);
  });
});

describe('encodeWav', () => {
  it('writes a canonical 44-byte header for 16 kHz mono 16-bit PCM', () => {
    const wav = encodeWav(Int16Array.from([1, -2, 3]), 16000);
    expect(wav.length).toBe(44 + 6);
    const text = (o: number, n: number) => String.fromCharCode(...wav.subarray(o, o + n));
    const view = new DataView(wav.buffer);
    expect(text(0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + 6);
    expect(text(8, 4)).toBe('WAVE');
    expect(text(12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000); // byte rate
    expect(view.getUint16(32, true)).toBe(2); // block align
    expect(view.getUint16(34, true)).toBe(16);
    expect(text(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(6);
    expect(view.getInt16(44, true)).toBe(1);
    expect(view.getInt16(46, true)).toBe(-2);
    expect(view.getInt16(48, true)).toBe(3);
  });
});

describe('encodeRecording', () => {
  it('turns 48 kHz microphone samples into a valid 16 kHz mono WAV of the same length in time', () => {
    const wav = encodeRecording(sine(48000, 2), 48000);
    const parsed = parseWav(wav);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.info.sampleRate).toBe(WHISPER_SAMPLE_RATE);
      expect(parsed.info.seconds).toBeCloseTo(2, 2);
      expect(parsed.info.channels).toBe(1);
      expect(parsed.info.bitsPerSample).toBe(16);
    }
  });

  it('cuts a recording at the 60 second cap', () => {
    const wav = encodeRecording(new Float32Array(16000 * 75), 16000);
    const parsed = parseWav(wav);
    expect(parsed.ok && parsed.info.seconds).toBe(MAX_RECORDING_SECONDS);
  });
});

describe('parseWav', () => {
  const good = () => encodeWav(floatToPcm16(sine(16000, 1)), 16000);

  it('accepts what encodeWav writes', () => {
    const parsed = parseWav(good());
    expect(parsed).toMatchObject({ ok: true, info: { dataOffset: 44, dataBytes: 32000 } });
  });

  it('rejects junk, short and oversized input', () => {
    expect(parseWav(new Uint8Array(10))).toMatchObject({ ok: false });
    expect(parseWav(new Uint8Array(100))).toMatchObject({
      ok: false,
      error: 'Not a WAV recording.',
    });
    expect(parseWav(new Uint8Array(MAX_WAV_BYTES + 1))).toMatchObject({ ok: false });
  });

  it('rejects other sample rates, stereo and 8-bit audio', () => {
    const rate = good();
    new DataView(rate.buffer).setUint32(24, 44100, true);
    expect(parseWav(rate)).toMatchObject({ ok: false, error: 'The recording must be 16 kHz.' });
    const stereo = good();
    new DataView(stereo.buffer).setUint16(22, 2, true);
    expect(parseWav(stereo)).toMatchObject({ ok: false });
    const bits = good();
    new DataView(bits.buffer).setUint16(34, 8, true);
    expect(parseWav(bits)).toMatchObject({ ok: false });
  });

  it('works on a view into a bigger buffer (as received over IPC)', () => {
    const wav = good();
    const big = new Uint8Array(wav.length + 20);
    big.set(wav, 10);
    expect(parseWav(big.subarray(10, 10 + wav.length)).ok).toBe(true);
  });

  it('skips extra chunks before the data chunk', () => {
    const wav = good();
    const extra = new Uint8Array(wav.length + 12);
    extra.set(wav.subarray(0, 36), 0);
    const view = new DataView(extra.buffer);
    new TextEncoder().encodeInto('LIST', extra.subarray(36, 40));
    view.setUint32(40, 4, true);
    extra.set(wav.subarray(36), 48);
    const parsed = parseWav(extra);
    expect(parsed).toMatchObject({ ok: true, info: { dataOffset: 56 } });
  });
});
