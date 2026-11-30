// The house board as a clean 2D panel (Crew House)

import { useEffect, useSyncExternalStore } from 'react';
import { Home, MapPin, MessageCircle, X } from 'lucide-react';
import { showHidden } from '@shared/approvalText';
import { dangerSentence } from '../../shared/copy';
import { useAnswersSettling, windowAnswerGate } from '../../shared/answerGate';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import type { BoardRow } from '../board/boardRows';
import type { HouseController } from '../HouseController';
import { answerApproval, openInOffice } from '../player/actions';

function Row({
  row,
  controller,
  compact,
}: {
  row: BoardRow;
  controller: HouseController;
  compact: boolean;
}) {
  const req = row.request;
  const held = useAnswersSettling();
  // one click answers one request
  const once = (send: () => void) => {
    if (req && windowAnswerGate.answer(req.requestId)) send();
  };
  return (
    <li className="bp-row" data-status={row.status} data-compact={compact}>
      <div className="bp-line">
        <span className="bp-dot" style={{ background: row.color }} aria-hidden="true" />
        <strong className="bp-name">{row.name}</strong>
        <span className="bp-head">{row.headline}</span>
        {row.since && <span className="bp-since">{row.since}</span>}
      </div>
      <div className="bp-where">{row.where || 'Somewhere in the house'}</div>
      {req && (
        <div className="bp-ask">
          {req.danger && <div className="fp-danger">{dangerSentence(req.danger)}</div>}
          {req.target !== '' && (
            <code className="fp-exact" title={showHidden(req.target)}>
              {showHidden(req.target.length > 140 ? `${req.target.slice(0, 139)}…` : req.target)}
            </code>
          )}
          {req.review && <div className="bp-note">{req.note}</div>}
          <div className="bp-actions">
            <button
              type="button"
              className="allow compact"
              disabled={held && !req.review}
              data-review={req.review ? 'true' : undefined}
              onClick={() =>
                req.review
                  ? openInOffice(row.id)
                  : once(() => answerApproval(row.id, req.requestId, 'allow_once'))
              }
              {...(req.review
                ? tip('Open it in the office to see all of it', { side: 'top' })
                : {})}
            >
              {req.review ? 'Review' : 'Allow'}
            </button>
            <button
              type="button"
              className="danger compact"
              disabled={held}
              onClick={() => once(() => answerApproval(row.id, req.requestId, 'deny'))}
            >
              Deny
            </button>
            <button
              type="button"
              className="ghost compact"
              onClick={() => controller.openChat(row.id)}
            >
              <Icon icon={MessageCircle} />
              Chat
            </button>
            <button
              type="button"
              className="ghost compact"
              onClick={() => controller.guideTo(row.id)}
            >
              <Icon icon={MapPin} />
              Go to
            </button>
            <button type="button" className="ghost compact" onClick={() => openInOffice(row.id)}>
              Open in office
            </button>
          </div>
        </div>
      )}
      {!req && (
        <div className="bp-actions">
          {row.out && (
            <button
              type="button"
              className="compact"
              onClick={() => controller.callHome(row.id)}
              {...tip('Bring them home: the most idle resident steps out to make room', {
                side: 'top',
              })}
            >
              <Icon icon={Home} />
              Call home
            </button>
          )}
          <button
            type="button"
            className="ghost compact"
            onClick={() => controller.openChat(row.id)}
            {...tip('Talk to them right here', { side: 'top' })}
          >
            <Icon icon={MessageCircle} />
            Chat
          </button>
          {!row.out && (
            <button
              type="button"
              className="ghost compact"
              onClick={() => controller.guideTo(row.id)}
              {...tip('Draw a line to where they are', { side: 'top' })}
            >
              <Icon icon={MapPin} />
              Go to
            </button>
          )}
          <button type="button" className="ghost compact" onClick={() => openInOffice(row.id)}>
            Open in office
          </button>
        </div>
      )}
    </li>
  );
}

export function BoardList({
  controller,
  compact = false,
}: {
  controller: HouseController;
  compact?: boolean;
}) {
  const s = useSyncExternalStore(controller.boardStore.subscribe, controller.boardStore.getState);
  return (
    <>
      <ul className="bp-list">
        {s.rows.map((row) => (
          <Row key={row.id} row={row} controller={controller} compact={compact} />
        ))}
        {s.rows.length === 0 && (
          <li className="bp-empty">No agents at home yet. Hire one in the office.</li>
        )}
      </ul>
      <p className="bp-foot">{s.footer}</p>
    </>
  );
}

export function BoardPanel({ controller }: { controller: HouseController }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'escape' || k === 'n') {
        e.preventDefault();
        e.stopPropagation();
        controller.setBoard(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [controller]);
  return (
    <div className="bp" role="dialog" aria-label="Crew board">
      <button
        type="button"
        className="ghost icon-button compact bp-close"
        aria-label="Close"
        onClick={() => controller.setBoard(false)}
      >
        <Icon icon={X} />
      </button>
      <h2>Crew board</h2>
      <BoardList controller={controller} />
    </div>
  );
}

export function BoardSide({ controller }: { controller: HouseController }) {
  return (
    <aside className="bp bp-side" aria-label="Crew board">
      <h2>Crew board</h2>
      <BoardList controller={controller} compact />
    </aside>
  );
}

export function GuideHint({ controller }: { controller: HouseController }) {
  const s = useSyncExternalStore(controller.boardStore.subscribe, controller.boardStore.getState);
  if (!s.guide && !s.note) return null;
  if (!s.guide) {
    return (
      <div className="bp-guide" role="status">
        <Icon icon={Home} />
        <span>{s.note}</span>
      </div>
    );
  }
  return (
    <div className="bp-guide" role="status">
      <Icon icon={MapPin} />
      <span>{s.guide.text}</span>
      <button type="button" className="ghost compact" onClick={() => controller.guideTo(null)}>
        Stop
      </button>
    </div>
  );
}
