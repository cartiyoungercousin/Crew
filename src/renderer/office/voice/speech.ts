import type { NarrationMessage } from '@shared/narration';
import { SpeechQueue } from './speechQueue';
import { pickVoice, speechVolume, type VoiceLike } from './voices';

export interface UtteranceLike {
  voice: unknown;
  volume: number;
  lang: string;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

export interface SynthLike {
  speak(utterance: UtteranceLike): void;
  cancel(): void;
  getVoices(): VoiceLike[];
}

export interface SpeechSettings {
  master: number;
  voice: number;
  muted: boolean;
  narration: boolean;
}

export interface SpeechAgent {
  voice: string | null;
  muted: boolean;
}

export interface SpeechDeps {
  synth: SynthLike;
  makeUtterance: (text: string) => UtteranceLike;
  now: () => number;
  schedule: (fn: () => void, ms: number) => () => void;
  getSettings: () => SpeechSettings;
  getAgent: (agentId: string) => SpeechAgent | null;
  showCaption: (agentId: string, caption: string | null) => void;
  duck: (on: boolean) => void;
}

/** how long a caption stays up when the line is not spoken (sound muted, no local voice) */
export const SILENT_CAPTION_MS = 3500;

export type TestVoiceResult = { ok: true } | { ok: false; reason: 'muted' | 'no-voice' | 'volume' };

export class SpeechController {
  private readonly queue: SpeechQueue;
  private current: { token: number; agentId: string; cancelTimer: () => void } | null = null;
  private tokenCounter = 0;
  private ducking = false;

  constructor(private readonly deps: SpeechDeps) {
    this.queue = new SpeechQueue(deps.now);
  }

  enqueue(message: NarrationMessage): void {
    if (!this.deps.getSettings().narration) return;
    this.queue.push(message);
    this.pump();
  }

  stopAll(): void {
    this.queue.clear();
    this.cancelCurrent();
  }

  stopAgent(agentId: string): void {
    this.queue.clearAgent(agentId);
    if (this.current?.agentId === agentId) {
      this.cancelCurrent();
      this.pump(); // carry on with whoever is still waiting
    }
  }

  testVoice(voiceName: string | null, sentence: string): TestVoiceResult {
    const settings = this.deps.getSettings();
    if (settings.muted) return { ok: false, reason: 'muted' };
    const volume = speechVolume(settings.voice, settings.master);
    if (volume <= 0) return { ok: false, reason: 'volume' };
    const voice = pickVoice(this.deps.synth.getVoices(), voiceName);
    if (!voice) return { ok: false, reason: 'no-voice' };
    this.stopAll();
    const token = ++this.tokenCounter;
    const utterance = this.deps.makeUtterance(sentence);
    utterance.voice = voice;
    utterance.volume = volume;
    if (voice.lang) utterance.lang = voice.lang;
    const cancelTimer = this.deps.schedule(() => this.finish(token), watchdogMs(sentence));
    this.current = { token, agentId: '', cancelTimer };
    this.setDucking(true);
    utterance.onend = utterance.onerror = () => this.finish(token);
    this.deps.synth.speak(utterance);
    return { ok: true };
  }

  private pump(): void {
    if (this.current) return;
    const message = this.queue.next();
    if (!message) {
      this.setDucking(false);
      return;
    }
    const agent = this.deps.getAgent(message.agentId);
    if (!agent || agent.muted) {
      this.pump();
      return;
    }

    const token = ++this.tokenCounter;
    const settings = this.deps.getSettings();
    const volume = speechVolume(settings.voice, settings.master);
    const voice = pickVoice(this.deps.synth.getVoices(), agent.voice);
    this.deps.showCaption(message.agentId, message.caption);

    if (settings.muted || volume <= 0 || !voice) {
      // Silent: just the caption for a moment
      const cancelTimer = this.deps.schedule(() => this.finish(token), SILENT_CAPTION_MS);
      this.current = { token, agentId: message.agentId, cancelTimer };
      return;
    }

    const utterance = this.deps.makeUtterance(message.text);
    utterance.voice = voice;
    utterance.volume = volume;
    if (voice.lang) utterance.lang = voice.lang;
    // some engines never report the end of a line: do not let the queue hang.
    const cancelTimer = this.deps.schedule(() => {
      this.deps.synth.cancel();
      this.finish(token);
    }, watchdogMs(message.text));
    this.current = { token, agentId: message.agentId, cancelTimer };
    this.setDucking(true);
    utterance.onend = utterance.onerror = () => this.finish(token);
    this.deps.synth.speak(utterance);
  }

  private finish(token: number): void {
    const current = this.current;
    if (!current || current.token !== token) return;
    current.cancelTimer();
    this.current = null;
    if (current.agentId) this.deps.showCaption(current.agentId, null);
    this.pump();
  }

  private cancelCurrent(): void {
    const current = this.current;
    if (!current) {
      this.setDucking(false);
      return;
    }
    current.cancelTimer();
    this.current = null;
    if (current.agentId) this.deps.showCaption(current.agentId, null);
    this.deps.synth.cancel();
    this.setDucking(false);
  }

  private setDucking(on: boolean): void {
    if (on === this.ducking) return;
    this.ducking = on;
    this.deps.duck(on);
  }
}

function watchdogMs(text: string): number {
  return Math.max(8000, text.length * 160 + 3000);
}
