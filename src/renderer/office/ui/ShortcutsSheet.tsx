import { useEffect, useSyncExternalStore } from 'react';
import { isProMode } from '../../shared/uiModeBoot';
import { useAppState } from '../../shared/useAppState';
import { useSetting } from '../../shared/useSettings';
import { Modal } from './Modal';
import { openSettingsPanel } from './nav/settingsPanel';
import { Presence } from './Presence';
import {
  globalShortcutRows,
  inCrewShortcutRows,
  opensShortcuts,
  type ShortcutRow,
} from './shortcutsList';
import './shortcuts.css';

// The keyboard shortcuts sheet: every key Crew answers to, written down in one place.

let open = false;
const listeners = new Set<() => void>();
function set(next: boolean): void {
  if (next === open) return;
  open = next;
  for (const l of listeners) l();
}
export const openShortcuts = (): void => set(true);
export const closeShortcuts = (): void => set(false);
const useShortcutsOpen = (): boolean =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );

export function ShortcutsHost() {
  const isOpen = useShortcutsOpen();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!opensShortcuts(e, document.activeElement as HTMLElement | null)) return;
      e.preventDefault();
      set(!open);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <Presence show={isOpen} panel>
      {isOpen && <ShortcutsSheet onClose={closeShortcuts} />}
    </Presence>
  );
}

function Table({ title, rows, testId }: { title: string; rows: ShortcutRow[]; testId: string }) {
  return (
    <section className="shortcuts-block" data-testid={testId}>
      <h3 className="shortcuts-title">{title}</h3>
      {rows.length === 0 ? (
        <p className="faint">Nothing to show yet.</p>
      ) : (
        <table className="shortcuts-table">
          <tbody>
            {rows.map((r) => (
              <tr key={r.what}>
                <td className="shortcuts-what">
                  {r.what}
                  {r.note && <span className="shortcuts-note">{r.note}</span>}
                </td>
                <td className="shortcuts-keys">
                  <kbd className="key-chip">{r.keys}</kbd>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  const state = useAppState();
  const [ptt] = useSetting('voice.pttHotkey');
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <Modal
      title="Keyboard shortcuts"
      subtitle="Press ? any time to see this list."
      onClose={onClose}
      className="shortcuts-modal"
      footer={
        <>
          <button
            type="button"
            className="secondary"
            data-testid="shortcuts-settings"
            onClick={() => {
              onClose();
              openSettingsPanel('Hotkeys');
            }}
          >
            Change in Settings
          </button>
          <button type="button" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <Table
        title="Anywhere on your computer"
        rows={globalShortcutRows(state?.hotkeys, mac, isProMode())}
        testId="shortcuts-global"
      />
      <Table title="In Crew" rows={inCrewShortcutRows(ptt, mac)} testId="shortcuts-in-crew" />
    </Modal>
  );
}
