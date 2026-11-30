// Office-window only: plays the narration lines main broadcasts

import { TEST_VOICE_SENTENCE } from '@shared/voice';
import { agentStore } from '../../shared/agentStore';
import { settingsStore } from '../../shared/settingsStore';
import { setCaption } from './captions';
import { duck } from './duck';
import { SpeechController, type TestVoiceResult, type UtteranceLike } from './speech';
import { localVoicesOf, type VoiceLike } from './voices';

let controller: SpeechController | null = null;

function synthesis(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
    ? window.speechSynthesis
    : null;
}

export function getLocalVoices(): SpeechSynthesisVoice[] {
  return localVoicesOf((synthesis()?.getVoices() ?? []) as SpeechSynthesisVoice[]);
}

/** Call `listener` when the list of voices changes (they load a moment after startup) */
export function onVoicesChanged(listener: () => void): () => void {
  const synth = synthesis();
  if (!synth) return () => undefined;
  synth.addEventListener('voiceschanged', listener);
  return () => synth.removeEventListener('voiceschanged', listener);
}

function build(): SpeechController | null {
  const synth = synthesis();
  if (!synth) return null;
  return new SpeechController({
    synth: {
      speak: (u) => synth.speak(u as unknown as SpeechSynthesisUtterance),
      cancel: () => synth.cancel(),
      getVoices: () => synth.getVoices() as VoiceLike[],
    },
    makeUtterance: (text) => new SpeechSynthesisUtterance(text) as unknown as UtteranceLike,
    now: () => Date.now(),
    schedule: (fn, ms) => {
      const id = window.setTimeout(fn, ms);
      return () => window.clearTimeout(id);
    },
    getSettings: () => {
      const s = settingsStore.getAll();
      return {
        master: s['audio.master'],
        voice: s['audio.voice'],
        muted: s['audio.muted'],
        narration: s['voice.narration'],
      };
    },
    getAgent: (id) => {
      const agent = agentStore.getAgent(id);
      return agent ? { voice: agent.config.voice, muted: agent.config.voiceMuted } : null;
    },
    showCaption: setCaption,
    duck,
  });
}

export function startNarrationPlayer(): () => void {
  settingsStore.start();
  agentStore.start();
  controller ??= build();
  const speech = controller;
  if (!speech) {
    console.warn('[crew] speechSynthesis is not available; narration will not be spoken');
    return () => undefined;
  }
  const offLine = window.crew.onNarration((message) => speech.enqueue(message));
  const offSettings = settingsStore.subscribeChanges((s) => {
    // muting everything silences a line already being spoken too, not only the next one
    if (!s['voice.narration'] || s['audio.muted']) speech.stopAll();
  });
  const offAgents = agentStore.subscribeEvents((agent) => {
    if (agent.config.voiceMuted) speech.stopAgent(agent.config.id);
  });
  return () => {
    offLine();
    offSettings();
    offAgents();
    speech.stopAll();
  };
}

/** The "Test voice" button: say a fixed sentence in a local voice */
export function testVoice(voiceName: string | null): TestVoiceResult {
  controller ??= build();
  return controller
    ? controller.testVoice(voiceName, TEST_VOICE_SENTENCE)
    : { ok: false, reason: 'no-voice' };
}
