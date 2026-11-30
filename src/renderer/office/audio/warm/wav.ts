// Tiny WAV reader and writer (mono, 16-bit PCM or 32-bit float) for the kit export and the old-kit
// measurement.

function header(dataBytes: number, sr: number, format: 1 | 3, bits: 16 | 32): Uint8Array {
  const out = new Uint8Array(44);
  const view = new DataView(out.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, (sr * bits) / 8, true);
  view.setUint16(32, bits / 8, true);
  view.setUint16(34, bits, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  return out;
}

export function encodeWav16(samples: ArrayLike<number>, sr: number): Uint8Array {
  const bytes = samples.length * 2;
  const out = new Uint8Array(44 + bytes);
  out.set(header(bytes, sr, 1, 16), 0);
  const view = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(44 + i * 2, Math.round(v < 0 ? v * 32768 : v * 32767), true);
  }
  return out;
}

export function encodeWav16Channels(
  channels: readonly ArrayLike<number>[],
  sr: number,
): Uint8Array {
  const n = channels[0]?.length ?? 0;
  const count = channels.length;
  const bytes = n * count * 2;
  const out = new Uint8Array(44 + bytes);
  const head = header(bytes, sr, 1, 16);
  out.set(head, 0);
  const view = new DataView(out.buffer);
  view.setUint16(22, count, true);
  view.setUint32(28, sr * count * 2, true);
  view.setUint16(32, count * 2, true);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < count; c++) {
      const v = Math.max(-1, Math.min(1, channels[c]![i]!));
      view.setInt16(44 + (i * count + c) * 2, Math.round(v < 0 ? v * 32768 : v * 32767), true);
    }
  }
  return out;
}

// Read a mono (or first channel of a) 16-bit PCM or 32-bit float WAV.
export function decodeWav(bytes: Uint8Array): { samples: Float32Array; sampleRate: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let at = 12;
  let format = 1;
  let channels = 1;
  let sampleRate = 44100;
  let bits = 16;
  while (at + 8 <= bytes.length) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    if (id === 'fmt ') {
      format = view.getUint16(at + 8, true);
      channels = view.getUint16(at + 10, true);
      sampleRate = view.getUint32(at + 12, true);
      bits = view.getUint16(at + 22, true);
    } else if (id === 'data') {
      const frameBytes = (bits / 8) * channels;
      const frames = Math.floor(size / frameBytes);
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        const p = at + 8 + i * frameBytes;
        samples[i] =
          format === 3 && bits === 32
            ? view.getFloat32(p, true)
            : bits === 16
              ? view.getInt16(p, true) / 32768
              : 0;
      }
      return { samples, sampleRate };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}
