import type { UiSound } from '../audio';
import { agentStore } from '../../shared/agentStore';
import { settingsStore } from '../../shared/settingsStore';

let context: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  context ??= new AudioContext();
  if (context.state === 'suspended') void context.resume();
  return context;
}

function enabled(): boolean {
  return settingsStore.get('ui.proSounds') && !settingsStore.get('audio.muted');
}

function beep(frequency: number, startAfter: number, length: number, level: number): void {
  const ctx = audio();
  if (!ctx) return;
  const volume = level * settingsStore.get('audio.master');
  if (volume <= 0) return;
  const at = ctx.currentTime + startAfter;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.002);
  gain.gain.linearRampToValueAtTime(0, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.01);
}

export function proAlert(): void {
  if (!enabled()) return;
  beep(880, 0, 0.09, 0.07);
  beep(660, 0.13, 0.12, 0.07);
}

/** The interface's own sounds: a tick for a press, a lower or higher tick for a switch */
export function proPlayUi(name: UiSound): void {
  if (!enabled()) return;
  switch (name) {
    case 'press':
      beep(1800, 0, 0.012, 0.035);
      break;
    case 'toggleOn':
      beep(1500, 0, 0.014, 0.035);
      break;
    case 'toggleOff':
      beep(1100, 0, 0.014, 0.035);
      break;
    case 'ring':
      proAlert();
      break;
    default:
      break;
  }
}

export function startProAlerts(): () => void {
  let waiting = 0;
  const count = (): number =>
    agentStore.getAll().reduce((n, a) => n + (a.pendingApprovals.length > 0 ? 1 : 0), 0);
  waiting = count();
  return agentStore.subscribe(() => {
    const now = count();
    if (now > waiting) proAlert();
    waiting = now;
  });
}
