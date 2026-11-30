import { useEffect, useState } from 'react';
import type { AppInfo } from '@shared/appInfo';
import type { SimpleResult } from '@shared/ipc';
import { tip } from '../../shared/theme/TooltipHost';
import { dataLocations } from './aboutInfo';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { PathText } from './PathText';
import './settingsSections.css';

export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    window.crew
      .getAppInfo()
      .then((next) => {
        if (!cancelled) setInfo(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return info;
}

export function DataSettings() {
  const info = useAppInfo();
  const [error, setError] = useState<string | null>(null);
  const places = info ? dataLocations(info) : null;

  const open = async (action: () => Promise<SimpleResult>) => {
    setError(null);
    try {
      const result = await action();
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <section className="setting-block" data-testid="data-section">
      <h3 className="setting-title">Your data</h3>
      <div
        className="setting-row data-row"
        {...tip(
          'Settings, your agents and chats, and the voice files. It all stays on this computer.',
          {
            side: 'left',
          },
        )}
      >
        <span className="setting-label">Data</span>
        <div className="workspace-line">
          {places ? (
            <PathText path={places.dataFolder} mode="middle" max={34} />
          ) : (
            <span className="faint">…</span>
          )}
          <button
            type="button"
            className="secondary compact"
            data-testid="open-data-folder"
            onClick={() => void open(() => window.crew.openDataFolder())}
          >
            Open
          </button>
        </div>
      </div>
      <div
        className="setting-row data-row"
        {...tip('The file that holds your agents, chats and settings.', { side: 'left' })}
      >
        <span className="setting-label">Database</span>
        <div className="workspace-line">
          {places ? (
            <PathText path={places.database} mode="middle" max={34} copy />
          ) : (
            <span className="faint">…</span>
          )}
        </div>
      </div>
      <div
        className="setting-row data-row"
        {...tip(
          'Daily log files, kept for a week. They stay on this computer and are never uploaded.',
          {
            side: 'left',
          },
        )}
      >
        <span className="setting-label">Logs</span>
        <div className="workspace-line">
          {places ? (
            <PathText path={places.logs} mode="middle" max={34} />
          ) : (
            <span className="faint">…</span>
          )}
          <button
            type="button"
            className="secondary compact"
            data-testid="open-logs-folder"
            onClick={() => void open(() => window.crew.openLogsFolder())}
          >
            Open
          </button>
        </div>
      </div>
      {error && <ErrorNote error={error} />}
    </section>
  );
}
