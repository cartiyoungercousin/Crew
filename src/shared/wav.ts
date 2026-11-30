// Audio helpers for push-to-talk

/** whisper.cpp wants 16 kHz, mono, 16-bit PCM */
export const WHISPER_SAMPLE_RATE = 16_000;
export const MAX_RECORDING_SECONDS = 60;
const HEADER_BYTES = 44;
/** Largest WAV main accepts: the cap plus a little slack, plus the header */
export const MAX_WAV_BYTES = (MAX_RECORDING_SECONDS + 2) * WHISPER_SAMPLE_RATE * 2 + HEADER_BYTES;

export function resample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (!(fromRate > 0) || !(toRate > 0)) throw new Error('Sample rates must be positive.');
  if (input.length === 0) return new Float32Array(0);
  if (fromRate === toRate) return Float32Array.from(input);
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(length);
  if (ratio > 1) {
    for (let i = 0; i < length; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j] ?? 0;
      out[i] = sum / (end - start);
    }
  } else {
    for (let i = 0; i < length; i++) {
      const position = i * ratio;
      const lower = Math.floor(position);
      const upper = Math.min(input.length - 1, lower + 1);
      const fraction = position - lower;
      out[i] = (input[lower] ?? 0) * (1 - fraction) + (input[upper] ?? 0) * fraction;
    }
  }
  return out;
}

/** Float samples in -1..1 to 16-bit PCM (clamped; NaN becomes silence) */
export function floatToPcm16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const v = input[i] ?? 0;
    const clamped = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

export function encodeWav(pcm: Int16Array, sampleRate: number = WHISPER_SAMPLE_RATE): Uint8Array {
  const dataBytes = pcm.length * 2;
  const bytes = new Uint8Array(HEADER_BYTES + dataBytes);
  const view = new DataView(bytes.buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.length; i++) view.setInt16(HEADER_BYTES + i * 2, pcm[i] ?? 0, true);
  return bytes;
}

// Microphone samples at any rate -> a 16 kHz mono WAV, cut to the recording cap.
export function encodeRecording(samples: Float32Array, sampleRate: number): Uint8Array {
  const resampled = resample(samples, sampleRate, WHISPER_SAMPLE_RATE);
  const capped = resampled.subarray(0, MAX_RECORDING_SECONDS * WHISPER_SAMPLE_RATE);
  return encodeWav(floatToPcm16(capped), WHISPER_SAMPLE_RATE);
}

export interface WavInfo {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataBytes: number;
  seconds: number;
}

export function parseWav(
  bytes: Uint8Array,
): { ok: true; info: WavInfo } | { ok: false; error: string } {
  if (bytes.length < HEADER_BYTES) return { ok: false, error: 'The recording is too short.' };
  if (bytes.length > MAX_WAV_BYTES) return { ok: false, error: 'The recording is too long.' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) =>
    String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3),
    );
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return { ok: false, error: 'Not a WAV recording.' };

  // Walk the chunks to find "fmt " and "data"
  let offset = 12;
  let fmt: { channels: number; sampleRate: number; bits: number; format: number } | null = null;
  while (offset + 8 <= bytes.length) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > bytes.length) return { ok: false, error: 'Bad WAV header.' };
      fmt = {
        format: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      };
    } else if (id === 'data') {
      if (!fmt) return { ok: false, error: 'Bad WAV header.' };
      if (fmt.format !== 1 || fmt.channels !== 1 || fmt.bits !== 16) {
        return { ok: false, error: 'The recording must be 16-bit mono PCM.' };
      }
      if (fmt.sampleRate !== WHISPER_SAMPLE_RATE) {
        return { ok: false, error: 'The recording must be 16 kHz.' };
      }
      const available = bytes.length - body;
      const dataBytes = Math.min(size, available);
      const seconds = dataBytes / 2 / fmt.sampleRate;
      if (seconds > MAX_RECORDING_SECONDS + 1) {
        return { ok: false, error: 'The recording is too long.' };
      }
      return {
        ok: true,
        info: {
          sampleRate: fmt.sampleRate,
          channels: 1,
          bitsPerSample: 16,
          dataOffset: body,
          dataBytes,
          seconds,
        },
      };
    }
    offset = body + size + (size % 2); // chunks are word aligned
  }
  return { ok: false, error: 'The recording has no audio.' };
}
