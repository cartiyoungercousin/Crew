import { useCallback, useEffect, useMemo, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { comparablePath } from '@shared/paths';
import {
  FOUND_SHOWN,
  connectLabel,
  enginesLine,
  initialTicks,
  recencyLabel,
  visibleProjects,
  type FoundProject,
  type FoundResult,
} from '@shared/sessionCatalog';
import { folderName } from '@shared/rooms';
import { requiredSetupNeeded } from '@shared/setupChecklist';
import { useAppState } from '../../../shared/useAppState';
import { Icon } from '../../../shared/theme/Icon';
import { settingsStore } from '../../../shared/settingsStore';
import { tip } from '../../../shared/theme/TooltipHost';
import { SETUP_RECHECKED_EVENT } from '../CliSetupCard';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { PathText } from '../PathText';
import {
  AUTO_LINE,
  CLOUD_LINE,
  HOOKS_AFTER,
  HOOKS_BEFORE,
  HOOKS_LINK,
  PRIVACY_LINE,
  connectFolders,
  failureLine,
  nothingFoundLine,
  type ConnectDeps,
} from './connectLogic';
import './connect.css';

const deps: ConnectDeps = {
  openFolderAsRoom: (folder) => window.crew.openFolderAsRoom(folder),
  dismissedFolders: () => settingsStore.get('external.attachDismissedFolders'),
  setDismissedFolders: (folders) => settingsStore.set('external.attachDismissedFolders', folders),
  discoveryMode: () => settingsStore.get('external.discoverTranscripts'),
  setDiscoveryMode: (mode) => settingsStore.set('external.discoverTranscripts', mode),
};

const EMPTY_RESCAN_MS = 8000;

export interface Connected {
  roomIds: string[];
  names: string[];
}

interface Props {
  variant?: 'crew' | 'pro';
  /** Called after the main button made the rooms */
  onConnected: (connected: Connected) => void;
  /** The hooks line's link: the parent opens the existing hooks preview beside its own dialog */
  onSetupHooks: () => void;
  // Tell the parent whether any project was found (the first screen restyles its other buttons).
  onLoaded?: (foundCount: number) => void;
  disabled?: boolean;
  hideWhenEmpty?: boolean;
  showHooksLine?: boolean;
}

export function ConnectWork({
  variant = 'crew',
  onConnected,
  onSetupHooks,
  onLoaded,
  disabled,
  hideWhenEmpty = false,
  showHooksLine = true,
}: Props) {
  const [openedAt] = useState(() => Date.now());
  const [found, setFound] = useState<FoundResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [ticks, setTicks] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.crew
      .foundProjects()
      .then((result) => {
        if (cancelled) return;
        setFound(result);
        setTicks(initialTicks(result.projects, result.now));
        onLoaded?.(result.projects.length);
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        onLoaded?.(0);
      });
    return () => {
      cancelled = true;
    };
    // the scan runs once, when this opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // while the list is empty it looks again
  const nothingYet = failed || (found !== null && found.projects.length === 0);
  useEffect(() => {
    if (!nothingYet) return;
    let cancelled = false;
    const again = (quiet: boolean) => {
      window.crew
        .foundProjects()
        .then((result) => {
          if (cancelled || (quiet && result.projects.length === 0)) return;
          setFailed(false);
          setFound(result);
          setTicks(initialTicks(result.projects, result.now));
          onLoaded?.(result.projects.length);
        })
        .catch(() => undefined);
    };
    const onRecheck = () => again(false);
    window.addEventListener(SETUP_RECHECKED_EVENT, onRecheck);
    const timer = window.setInterval(() => again(true), EMPTY_RESCAN_MS);
    return () => {
      cancelled = true;
      window.removeEventListener(SETUP_RECHECKED_EVENT, onRecheck);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nothingYet]);

  const projects = useMemo(() => found?.projects ?? [], [found]);
  const now = found?.now ?? openedAt;
  const shown = visibleProjects(projects, showAll);
  const ticked = projects.filter((p) => ticks.has(comparablePath(p.folder)));

  const toggle = useCallback((project: FoundProject) => {
    setTicks((prev) => {
      const next = new Set(prev);
      const key = comparablePath(project.folder);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const connect = async () => {
    if (ticked.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await connectFolders(
        deps,
        ticked.map((p) => p.folder),
      );
      if (result.connected.length > 0) {
        onConnected({
          roomIds: result.roomIds,
          names: result.connected.map(folderName),
        });
      }
      const problem = failureLine(result.failed);
      if (problem) setError(problem);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const cli = useAppState()?.cliStatus ?? null;
  const reason: 'none' | 'off' | 'missing' =
    found?.mode === 'off' ? 'off' : requiredSetupNeeded(cli) ? 'missing' : 'none';
  const empty = (found !== null && projects.length === 0) || failed;

  if (hideWhenEmpty && (found === null || empty)) return null;

  return (
    <section
      className="cw"
      data-variant={variant}
      data-testid="connect-found"
      aria-label="Found on this computer"
    >
      <header className="cw-head">
        <h3 className="cw-title">Found on this computer</h3>
        <span
          className="cw-help"
          role="img"
          aria-label="About agents that run in the cloud"
          data-testid="connect-cloud-help"
          {...tip(CLOUD_LINE, { side: 'left' })}
        >
          <Icon icon={CircleHelp} />
        </span>
      </header>

      {found === null && !failed && (
        <p className="cw-note" data-testid="connect-loading">
          Looking for recent work…
        </p>
      )}

      {empty && (
        <p className="cw-note" data-testid="connect-empty">
          {nothingFoundLine(reason)}
        </p>
      )}

      {found?.mode === 'on' && (
        <p className="cw-note cw-auto" data-testid="connect-auto">
          {AUTO_LINE}
        </p>
      )}

      {projects.length > 0 && (
        <>
          <ul className="cw-list" aria-label="Projects with recent sessions">
            {shown.map((p) => {
              const key = comparablePath(p.folder);
              const on = ticks.has(key);
              return (
                <li key={key} className="cw-row" data-on={on} data-testid="connect-row">
                  <label className="cw-pick">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={busy || disabled}
                      onChange={() => toggle(p)}
                      aria-label={`Add ${p.name}`}
                    />
                    <span className="cw-main">
                      <span className="cw-line">
                        <strong className="cw-name">{p.name}</strong>
                        <span className="cw-engines">{enginesLine(p.engines)}</span>
                        <span
                          className="cw-when"
                          data-active={recencyLabel(p.lastMs, now) === 'active now'}
                        >
                          {recencyLabel(p.lastMs, now)}
                        </span>
                      </span>
                      <PathText path={p.folder} mode="middle" max={58} className="cw-path" />
                      {p.titles.length > 0 && (
                        <span className="cw-titles">
                          {p.titles.map((t) => `“${t}”`).join(' · ')}
                        </span>
                      )}
                    </span>
                  </label>
                  {p.hasRoom && <span className="cw-tag">In Crew</span>}
                </li>
              );
            })}
          </ul>
          {projects.length > FOUND_SHOWN && (
            <button
              type="button"
              className="ghost compact cw-more"
              onClick={() => setShowAll((v) => !v)}
              data-testid="connect-more"
            >
              {showAll ? 'Show fewer' : `Show more (${projects.length - FOUND_SHOWN})`}
            </button>
          )}
          <div className="cw-go">
            <button
              type="button"
              className="cw-connect"
              disabled={ticked.length === 0 || busy || disabled}
              onClick={() => void connect()}
              data-testid="connect-go"
            >
              {busy ? 'Connecting…' : connectLabel(ticked, now)}
            </button>
          </div>
          {error && <ErrorNote error={error} />}
          {showHooksLine && found && !found.hooksInstalled && (
            <p className="cw-hooks small muted" data-testid="connect-hooks">
              {HOOKS_BEFORE}
              <button type="button" className="link" onClick={onSetupHooks}>
                {HOOKS_LINK}
              </button>
              {HOOKS_AFTER}
            </p>
          )}
          <p className="cw-privacy" data-testid="connect-privacy">
            {PRIVACY_LINE}
          </p>
        </>
      )}
    </section>
  );
}
