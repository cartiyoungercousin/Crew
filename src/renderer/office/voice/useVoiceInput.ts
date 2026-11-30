// Push-to-talk for one chat panel

import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '../ui/format';
import { Recorder } from './recorder';
import { isDue, secondsLeft, startPreview, type Preview } from './voicePreview';

export type VoiceUi =
  | { phase: 'idle' }
  | { phase: 'recording'; seconds: number }
  | { phase: 'transcribing' }
  | { phase: 'preview'; preview: Preview; remaining: number | null }
  | { phase: 'error'; message: string };

interface Options {
  agentId: string;
  enabled: boolean;
  hotkey: string;
  previewSeconds: number;
  send: (text: string) => Promise<string | null>;
  toTextBox: (text: string) => void;
}

function inTextField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export function useVoiceInput(options: Options) {
  const { agentId, enabled, hotkey, previewSeconds } = options;
  const [ui, setUi] = useState<VoiceUi>({ phase: 'idle' });
  const recorder = useRef<Recorder | null>(null);
  const holding = useRef<'key' | 'pointer' | null>(null);
  const micAsked = useRef(false);
  // Counts presses, so a press still waiting on the voice status knows a newer one replaced it.
  const attempts = useRef(0);
  const alive = useRef(true);
  const sending = useRef(false);
  const optionsRef = useRef(options);
  const uiRef = useRef(ui);
  useEffect(() => {
    optionsRef.current = options;
    uiRef.current = ui;
  });

  const end = useCallback(async () => {
    if (!holding.current) return;
    holding.current = null;
    const rec = recorder.current;
    if (!rec || !micAsked.current) {
      if (alive.current) setUi({ phase: 'error', message: 'Hold the key a little longer.' });
      return;
    }
    micAsked.current = false;
    if (!alive.current) {
      rec.cancel();
      return;
    }
    setUi({ phase: 'transcribing' });
    const outcome = await rec.stop();
    if (!alive.current) return;
    if (!outcome.ok) {
      setUi({ phase: 'error', message: outcome.error });
      return;
    }
    try {
      const result = await window.crew.transcribeVoice(outcome.wav);
      if (!alive.current) return;
      if (!result.ok) {
        setUi({ phase: 'error', message: result.error });
        return;
      }
      const preview = startPreview(result.text, optionsRef.current.previewSeconds, Date.now());
      if (!preview) {
        setUi({ phase: 'error', message: 'I did not catch anything. Try again.' });
        return;
      }
      sending.current = false;
      setUi({ phase: 'preview', preview, remaining: secondsLeft(preview, Date.now()) });
    } catch (error) {
      if (alive.current) setUi({ phase: 'error', message: errorMessage(error) });
    }
  }, []);

  // Press: check voice input is installed, ask for the microphone, start recording.
  const begin = useCallback(
    async (by: 'key' | 'pointer') => {
      if (!optionsRef.current.enabled || holding.current) return;
      const phase = uiRef.current.phase;
      if (phase === 'recording' || phase === 'transcribing') return;
      holding.current = by;
      micAsked.current = false;
      const attempt = ++attempts.current;
      setUi({ phase: 'idle' });
      try {
        const status = await window.crew.getVoiceStatus();
        // released (end() already said so), left this chat, or pressed again meanwhile: this press
        // is over
        if (holding.current === null || attempt !== attempts.current || !alive.current) return;
        if (!status.ready) {
          holding.current = null;
          setUi({
            phase: 'error',
            message: 'Voice input is not set up yet. Open Settings > Voice input to download it.',
          });
          return;
        }
        const rec = (recorder.current ??= new Recorder());
        rec.onLimit = () => void end();
        micAsked.current = true;
        setUi({ phase: 'recording', seconds: 0 });
        await rec.start();
        if (!alive.current) rec.cancel();
      } catch (error) {
        holding.current = null;
        micAsked.current = false;
        recorder.current?.cancel();
        if (alive.current) setUi({ phase: 'error', message: errorMessage(error) });
      }
    },
    [end],
  );

  // The seconds counter shown while recording
  const recording = ui.phase === 'recording';
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      setUi({ phase: 'recording', seconds: Math.floor((Date.now() - started) / 1000) });
    }, 250);
    return () => window.clearInterval(timer);
  }, [recording]);

  const sendText = useCallback(async (text: string) => {
    if (sending.current) return;
    sending.current = true;
    setUi({ phase: 'idle' });
    const failure = await optionsRef.current.send(text);
    if (failure) {
      optionsRef.current.toTextBox(text);
      if (alive.current) setUi({ phase: 'error', message: failure });
    }
  }, []);

  // The countdown. When it runs out the text is sent (through the normal message path), once.
  const previewDeadline = ui.phase === 'preview' ? ui.preview.deadline : null;
  const previewText = ui.phase === 'preview' ? ui.preview.text : null;
  useEffect(() => {
    if (previewText === null || previewDeadline === null) return;
    const preview: Preview = { text: previewText, deadline: previewDeadline };
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (isDue(preview, now)) {
        window.clearInterval(timer);
        void sendText(preview.text);
      } else {
        setUi((current) =>
          current.phase === 'preview'
            ? { ...current, remaining: secondsLeft(current.preview, now) }
            : current,
        );
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [previewText, previewDeadline, sendText]);

  // Push-to-talk key: held, only while focus is outside text fields, no modifier keys
  useEffect(() => {
    if (!enabled) return;
    const down = (e: KeyboardEvent) => {
      if (e.code !== hotkey || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (inTextField(e.target)) return;
      e.preventDefault();
      void begin('key');
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== hotkey || holding.current !== 'key') return;
      e.preventDefault();
      void end();
    };
    const blur = () => {
      if (holding.current === 'key') void end();
    };
    document.addEventListener('keydown', down);
    document.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      document.removeEventListener('keydown', down);
      document.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [enabled, hotkey, begin, end]);

  // Leaving this chat (other agent, panel closed) cancels the recording and any preview.
  useEffect(() => {
    alive.current = true;
    const rec = recorder;
    const hold = holding;
    return () => {
      alive.current = false;
      hold.current = null;
      rec.current?.cancel();
    };
  }, [agentId]);

  return {
    ui,
    previewSeconds,
    pressMic: () => void begin('pointer'),
    releaseMic: () => {
      if (holding.current === 'pointer') void end();
    },
    sendNow: () => {
      const current = uiRef.current;
      if (current.phase === 'preview') void sendText(current.preview.text);
    },
    cancelPreview: () => setUi({ phase: 'idle' }),
    editPreview: () => {
      const current = uiRef.current;
      if (current.phase !== 'preview') return;
      optionsRef.current.toTextBox(current.preview.text); // the countdown stops: the preview is gone
      setUi({ phase: 'idle' });
    },
    dismissError: () => setUi({ phase: 'idle' }),
  };
}
