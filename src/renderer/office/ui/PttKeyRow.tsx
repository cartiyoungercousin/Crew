import { useEffect, useState } from 'react';
import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';
import { ErrorNote } from './ErrorNote';
import { captureTalkKey, keyLabel } from './hotkeys';
import { claimKeyCapture } from './keyCapture';

export function PttKeyRow() {
  const [key, setKey] = useSetting('voice.pttHotkey');
  const [capturing, setCapturing] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    if (!capturing) return;
    const release = claimKeyCapture(() => setCapturing(false));
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const result = captureTalkKey(e.code);
      if (result.kind === 'set') {
        setKey(result.code);
        setRefusal(null);
      } else if (result.kind === 'refused') {
        setRefusal(result.message);
      }
      setCapturing(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      release();
    };
  }, [capturing, setKey]);

  return (
    <>
      <div
        className="setting-row"
        data-testid="ptt-key-row"
        {...tip(
          'Hold the key while a chat is open and your cursor is not in a text box, or hold the mic button.',
          { side: 'left' },
        )}
      >
        <span className="setting-label">Talk key</span>
        <div className="workspace-line">
          <code className="key-chip">{capturing ? 'Press a key…' : keyLabel(key)}</code>
          <button
            type="button"
            className="secondary compact"
            onClick={() => {
              setRefusal(null);
              setCapturing((c) => !c);
            }}
          >
            {capturing ? 'Cancel' : 'Change…'}
          </button>
        </div>
      </div>
      {refusal && <ErrorNote error={refusal} />}
    </>
  );
}
