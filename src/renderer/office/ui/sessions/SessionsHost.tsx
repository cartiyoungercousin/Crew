import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  STILL_OPEN_CLOSE_FIRST,
  STILL_OPEN_WARNING,
  enginesLine,
  exchangeLine,
  looksStillOpen,
  recencyLabel,
  sessionsUpTo,
  turnsLabel,
  type CatalogSession,
  type SessionPreview,
  type SessionRef,
} from '@shared/sessionCatalog';
import { useAgents } from '../../../shared/useAgents';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { Modal } from '../Modal';
import { Presence } from '../Presence';
import { closeSessions, useSessionsOpen, type SessionsOpen } from './sessionsState';
import './sessions.css';

export function SessionsHost({ onSelectAgent }: { onSelectAgent: (agentId: string) => void }) {
  const target = useSessionsOpen();
  return (
    <Presence show={target !== null} panel>
      {target !== null && <SessionsPanel target={target} onSelectAgent={onSelectAgent} />}
    </Presence>
  );
}

const refOf = (s: CatalogSession): SessionRef => ({
  engine: s.engine,
  sessionId: s.sessionId,
  folder: s.folder,
});
const keyOf = (s: Pick<CatalogSession, 'engine' | 'sessionId'>) => `${s.engine}:${s.sessionId}`;

function SessionsPanel({
  target,
  onSelectAgent,
}: {
  target: SessionsOpen;
  onSelectAgent: (agentId: string) => void;
}) {
  const agents = useAgents();
  const [openedAt] = useState(() => Date.now());
  const [list, setList] = useState<{ sessions: CatalogSession[]; now: number } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [pages, setPages] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ key: string; value: SessionPreview | null } | null>(
    null,
  );
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.crew
      .folderSessions(target.folder)
      .then((result) => {
        if (cancelled) return;
        setList(result);
        const first = result.sessions[0];
        if (first) setSelected(keyOf(first));
      })
      .catch((e) => {
        if (!cancelled) setFailed(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [target.folder]);

  const sessions = useMemo(() => list?.sessions ?? [], [list]);
  const shown = sessionsUpTo(sessions, pages);
  const current = sessions.find((s) => keyOf(s) === selected) ?? null;
  const now = list?.now ?? openedAt;

  // The preview of the selected session, read when it is picked
  useEffect(() => {
    if (!current) return;
    const key = keyOf(current);
    let cancelled = false;
    window.crew
      .previewSession(refOf(current))
      .then((value) => {
        if (!cancelled) setPreview({ key, value });
      })
      .catch(() => {
        if (!cancelled) setPreview({ key, value: null });
      });
    return () => {
      cancelled = true;
    };
  }, [current]);

  // A terminal session that reports to Crew right now is open somewhere, however old its file is.
  const liveInCrew = (s: CatalogSession) =>
    agents.some((a) => a.config.external?.sessionId === s.sessionId);

  const doContinue = useCallback(
    async (fork: boolean) => {
      if (!current || busy) return;
      setBusy(true);
      setError(null);
      try {
        const result = await window.crew.continueSession({
          ref: refOf(current),
          ...(fork ? { fork: true } : {}),
        });
        if (result.ok) {
          closeSessions();
          onSelectAgent(result.agentId);
        } else if (result.activeElsewhere) {
          setConfirming(true);
        } else {
          setError(result.error);
        }
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [current, busy, onSelectAgent],
  );

  const onContinue = () => {
    if (!current) return;
    if (looksStillOpen(current.mtimeMs, Date.now(), liveInCrew(current))) setConfirming(true);
    else void doContinue(false);
  };

  const shownPreview = preview && current && preview.key === keyOf(current) ? preview.value : null;
  const previewLoading = current !== null && (!preview || preview.key !== keyOf(current));

  return (
    <Modal
      title="Sessions"
      back
      subtitle={target.name}
      onClose={closeSessions}
      busy={busy}
      wide
      className="sessions"
      footer={
        <>
          <button type="button" className="secondary" onClick={closeSessions} disabled={busy}>
            Close
          </button>
          <button
            type="button"
            disabled={!current || busy}
            onClick={onContinue}
            data-testid="sessions-continue"
          >
            {busy ? 'Continuing…' : 'Continue in Crew'}
          </button>
        </>
      }
    >
      <p className="small muted ss-intro">
        Past and present sessions that ran in this folder, from Claude Code, Codex and Gemini. Crew
        only reads them. Continue starts nothing until you send a message.
      </p>
      {failed && <ErrorNote error={failed} />}
      {list === null && !failed && <p className="muted">Looking…</p>}
      {list !== null && sessions.length === 0 && (
        <p className="muted" data-testid="sessions-empty">
          No sessions found for this folder.
        </p>
      )}
      {sessions.length > 0 && (
        <div className="ss-layout">
          <ul className="ss-list" aria-label="Sessions" data-testid="sessions-list">
            {shown.map((s) => (
              <li key={keyOf(s)}>
                <button
                  type="button"
                  className="ss-row"
                  data-on={keyOf(s) === selected}
                  data-testid="sessions-row"
                  onClick={() => {
                    setSelected(keyOf(s));
                    setConfirming(false);
                    setError(null);
                  }}
                >
                  <span className="ss-line">
                    <strong className="ss-title">{s.title}</strong>
                    <span className="ss-engine">{enginesLine([s.engine])}</span>
                  </span>
                  <span className="ss-meta">
                    {recencyLabel(s.mtimeMs, now)}
                    {turnsLabel(s.turns) ? ` · ${turnsLabel(s.turns)}` : ''}
                  </span>
                  {exchangeLine(s) && <span className="ss-exchange">{exchangeLine(s)}</span>}
                </button>
              </li>
            ))}
            {sessions.length > shown.length && (
              <li>
                <button
                  type="button"
                  className="ghost compact ss-more"
                  onClick={() => setPages((p) => p + 1)}
                  data-testid="sessions-more"
                >
                  Show more ({sessions.length - shown.length})
                </button>
              </li>
            )}
          </ul>
          <section
            className="ss-preview"
            aria-label="Conversation preview"
            data-testid="sessions-preview"
          >
            {previewLoading && <p className="muted small">Reading…</p>}
            {!previewLoading && shownPreview === null && (
              <p className="muted small">This session’s conversation could not be read.</p>
            )}
            {shownPreview && (
              <div className="ss-msgs">
                {shownPreview.earlier && (
                  <p className="muted small">Earlier messages are not shown.</p>
                )}
                {shownPreview.messages.map((m, i) => (
                  <div key={i} className={`msg msg-${m.role}`}>
                    <div className="msg-text">{m.text}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
      {confirming && current && (
        <div className="ss-warn" role="alert" data-testid="sessions-warning">
          <p>{current.engine === 'claude-cli' ? STILL_OPEN_WARNING : STILL_OPEN_CLOSE_FIRST}</p>
          <div className="ss-warn-actions">
            <button
              type="button"
              className="secondary compact"
              onClick={() => setConfirming(false)}
            >
              {current.engine === 'claude-cli' ? 'Cancel' : 'OK'}
            </button>
            {current.engine === 'claude-cli' && (
              <button
                type="button"
                className="compact"
                disabled={busy}
                onClick={() => {
                  setConfirming(false);
                  void doContinue(true);
                }}
                data-testid="sessions-fork"
              >
                Start a new Crew session from it
              </button>
            )}
          </div>
        </div>
      )}
      {error && <ErrorNote error={error} />}
    </Modal>
  );
}
