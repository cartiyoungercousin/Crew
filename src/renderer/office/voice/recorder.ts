// Push-to-talk recording

import { MAX_RECORDING_SECONDS, encodeRecording } from '@shared/wav';

// Shorter than this and the press was probably an accident.
const MIN_SECONDS = 0.3;

export type RecordingOutcome =
  { ok: true; wav: Uint8Array; seconds: number } | { ok: false; error: string };

export class Recorder {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private chunks: Float32Array[] = [];
  private frames = 0;
  private starting: Promise<void> | null = null;
  private cancelled = false;
  private active = false;

  onLimit: (() => void) | null = null;

  get recording(): boolean {
    return this.active;
  }

  /** ask for the microphone and start capturing. Rejects with a readable message. */
  start(): Promise<void> {
    if (this.active || this.starting) return this.starting ?? Promise.resolve();
    this.cancelled = false;
    this.starting = this.open().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async open(): Promise<void> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        video: false,
      });
    } catch (error) {
      throw new Error(describeMicError(error), { cause: error });
    }
    if (this.cancelled) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    const context = new AudioContext();
    const source = context.createMediaStreamSource(stream);
    // ScriptProcessor is old but needs no extra script file (the page's CSP only allows its own)
    const node = context.createScriptProcessor(4096, 1, 1);
    const silent = context.createGain();
    silent.gain.value = 0;
    this.chunks = [];
    this.frames = 0;
    const limit = MAX_RECORDING_SECONDS * context.sampleRate;
    let limitReported = false;
    node.onaudioprocess = (event) => {
      if (!this.active) return;
      if (this.frames >= limit) {
        if (!limitReported) {
          limitReported = true;
          this.onLimit?.();
        }
        return;
      }
      const input = event.inputBuffer.getChannelData(0);
      this.chunks.push(Float32Array.from(input));
      this.frames += input.length;
    };
    source.connect(node);
    node.connect(silent);
    silent.connect(context.destination);
    this.stream = stream;
    this.context = context;
    this.source = source;
    this.node = node;
    this.active = true;
  }

  async stop(): Promise<RecordingOutcome> {
    try {
      await this.starting;
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    if (!this.active || !this.context) {
      this.release();
      return { ok: false, error: 'Nothing was recorded.' };
    }
    const rate = this.context.sampleRate;
    const total = Math.min(this.frames, MAX_RECORDING_SECONDS * rate);
    const samples = new Float32Array(total);
    let offset = 0;
    for (const chunk of this.chunks) {
      if (offset >= total) break;
      const part = chunk.length + offset > total ? chunk.subarray(0, total - offset) : chunk;
      samples.set(part, offset);
      offset += part.length;
    }
    this.release();
    const seconds = total / rate;
    if (seconds < MIN_SECONDS) return { ok: false, error: 'Hold the key a little longer.' };
    return { ok: true, wav: encodeRecording(samples, rate), seconds };
  }

  // Throw the recording away.
  cancel(): void {
    this.cancelled = true;
    this.release();
  }

  private release(): void {
    this.active = false;
    if (this.node) this.node.onaudioprocess = null;
    try {
      this.source?.disconnect();
      this.node?.disconnect();
    } catch {
      // already disconnected
    }
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    void this.context?.close().catch(() => undefined);
    this.stream = null;
    this.context = null;
    this.node = null;
    this.source = null;
    this.chunks = [];
    this.frames = 0;
  }
}

function describeMicError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access was refused.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No microphone was found.';
  }
  if (name === 'NotReadableError') return 'The microphone is in use by another program.';
  return 'Could not use the microphone.';
}
