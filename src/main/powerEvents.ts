import { powerMonitor } from 'electron';

export function watchScreenLock(onChange: (locked: boolean) => void): () => void {
  const lock = () => onChange(true);
  const unlock = () => onChange(false);
  powerMonitor.on('lock-screen', lock);
  powerMonitor.on('unlock-screen', unlock);
  return () => {
    powerMonitor.removeListener('lock-screen', lock);
    powerMonitor.removeListener('unlock-screen', unlock);
  };
}
