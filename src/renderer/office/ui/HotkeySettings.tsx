import { useEffect, useState } from 'react';
import {
  HOTKEY_DEFS,
  HOTKEY_IDS,
  acceleratorFromKeyEvent,
  sameAccelerator,
  type HotkeyId,
  type HotkeyStatus,
} from '@shared/hotkeys';
import { formatAccelerator } from '../../shared/copy';
import { tip } from '../../shared/theme/TooltipHost';
import { useAppState } from '../../shared/useAppState';
import { claimKeyCapture } from './keyCapture';
import { PttKeyRow } from './PttKeyRow';
import { isProMode } from '../../shared/uiModeBoot';

const isMac = (): boolean => /Mac|iPhone|iPad/.test(navigator.platform);

function HotkeyRow({ status, mac }: { status: HotkeyStatus; mac: boolean }) {
  // Professional mode has a status strip where Crew mode has desk buddies (the same shortcut and
  // switch)
  const def =
    isProMode() && status.id === 'overlay'
      ? {
          ...HOTKEY_DEFS.overlay,
          label: 'Status strip',
          hint: 'Shows or hides the always-on-top status strip, from any app.',
        }
      : HOTKEY_DEFS[status.id];
  const [capturing, setCapturing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rebind = async (accelerator: string | null) => {
    setBusy(true);
    setNote(null);
    try {
      const result = await window.crew.rebindHotkey(status.id, accelerator);
      if (!result.ok) setNote(result.error);
    } catch {
      setNote('Could not change the shortcut.');
    } finally {
      setBusy(false);
      setCapturing(false);
    }
  };

  // While capturing, the next key press with a modifier is the new shortcut; Escape leaves it as it
  // is
  useEffect(() => {
    if (!capturing) return;
    const release = claimKeyCapture(() => setCapturing(false));
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setCapturing(false);
        return;
      }
      const accelerator = acceleratorFromKeyEvent(e, mac);
      if (accelerator) void rebind(accelerator);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capturing, mac, status.id]);

  const shown = formatAccelerator(status.accelerator, mac);
  const moved = !sameAccelerator(status.accelerator, status.defaultAccelerator);
  return (
    <div className="setting-row hotkey-row" {...tip(def.hint, { side: 'left' })}>
      <span className="setting-label">{def.label}</span>
      <div className="hotkey-cell">
        <div className="workspace-line">
          <code className="key-chip" data-testid={`${status.id}-hotkey`} data-capturing={capturing}>
            {capturing ? 'Press the keys…' : shown}
          </code>
          <button
            type="button"
            className="secondary compact"
            disabled={busy}
            data-testid={`${status.id}-hotkey-change`}
            onClick={() => {
              setNote(null);
              setCapturing((c) => !c);
            }}
          >
            {capturing ? 'Cancel' : 'Change…'}
          </button>
          {moved && !capturing && (
            <button
              type="button"
              className="ghost compact"
              disabled={busy}
              onClick={() => void rebind(null)}
            >
              Reset
            </button>
          )}
        </div>
        {!status.registered && !capturing && (
          <div className="hotkey-taken" data-testid={`${status.id}-hotkey-status`} role="status">
            <span className="voice-status" data-state="error">
              Another app is using {shown}
            </span>
            <div className="workspace-line">
              <button
                type="button"
                className="ghost compact"
                disabled={busy}
                onClick={() => void rebind(status.accelerator)}
              >
                Try again
              </button>
              {status.alternatives.slice(0, 2).map((alt) => (
                <button
                  key={alt}
                  type="button"
                  className="ghost compact"
                  disabled={busy}
                  data-testid={`${status.id}-hotkey-use`}
                  onClick={() => void rebind(alt)}
                >
                  Use {formatAccelerator(alt, mac)}
                </button>
              ))}
            </div>
          </div>
        )}
        {note && (
          <span className="inline-note inline-note-flow" data-tone="error" role="status">
            {note}
          </span>
        )}
      </div>
    </div>
  );
}

export function HotkeySettings() {
  const state = useAppState();
  const mac = isMac();
  const statuses = state?.hotkeys ?? null;

  return (
    <section className="setting-block" data-testid="hotkeys-section">
      <h3 className="setting-title">Hotkeys</h3>
      {statuses
        ? HOTKEY_IDS.map((id: HotkeyId) => {
            // focus mode dims the 3D office and the buddies
            if (isProMode() && (id === 'focus' || id === 'house')) return null;
            const status = statuses.find((s) => s.id === id);
            return status ? <HotkeyRow key={id} status={status} mac={mac} /> : null;
          })
        : null}
      <PttKeyRow />
    </section>
  );
}
