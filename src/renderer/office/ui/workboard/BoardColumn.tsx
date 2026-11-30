import { memo } from 'react';
import type { DashRow } from '@shared/dashboard';
import { BOARD_COLUMNS, type BoardColumn, type BoardColumnId } from '@shared/roomBoard';
import { tip } from '../../../shared/theme/TooltipHost';
import { NeedsYou } from '../dashboard/NeedsYou';
import { openRunHistory } from '../runview';
import { BoardCardView } from './BoardCard';
import type { DraggedCard } from './boardState';

interface Props {
  column: BoardColumn;
  rows: readonly DashRow[];
  dragged: DraggedCard | null;
  showRoom: boolean;
  loading: boolean;
  onOpenChat: (agentId: string) => void;
  onError: (message: string | null) => void;
}

const DEF = new Map(BOARD_COLUMNS.map((c) => [c.id, c]));
const FEEDS: readonly BoardColumnId[] = ['done', 'failed'];

export const BoardColumnView = memo(function BoardColumnView({
  column,
  rows,
  dragged,
  showRoom,
  loading,
  onOpenChat,
  onError,
}: Props) {
  const def = DEF.get(column.id)!;
  const approvals = column.cards.flatMap((c) => (c.need ? [c.need] : []));
  const others = column.cards.filter((c) => !c.need);
  const hidden = column.total - column.cards.length;
  const empty = column.total === 0;

  return (
    <section
      className="wb-col"
      data-col={column.id}
      data-empty={empty ? 'true' : undefined}
      aria-labelledby={`wb-col-${column.id}`}
    >
      <header className="wb-col-head" {...tip(def.hint, { side: 'bottom' })}>
        <h2 id={`wb-col-${column.id}`}>{column.title}</h2>
        <span
          className="wb-col-count"
          data-needs={column.id === 'needs' && column.total > 0 ? 'true' : undefined}
        >
          {column.total}
        </span>
      </header>
      <div className="wb-col-body">
        {empty && !(loading && FEEDS.includes(column.id)) ? (
          <p className="wb-empty">{def.empty}</p>
        ) : null}
        {empty && loading && FEEDS.includes(column.id) ? (
          // the shape of the cards about to land, instead of a line of text that the first card
          // then pushes away
          <div className="wb-skeleton" role="status">
            <span className="sr-only">Reading the history…</span>
            <span className="wb-skeleton-card" aria-hidden="true">
              <span className="skeleton wb-skeleton-face" />
              <span className="skeleton" />
              <span className="skeleton wb-skeleton-short" />
            </span>
          </div>
        ) : null}
        {approvals.length > 0 && (
          <NeedsYou items={approvals} allQuiet={false} onOpenChat={onOpenChat} variant="column" />
        )}
        {others.length > 0 && (
          <ul className="wb-list">
            {others.map((card) => (
              <BoardCardView
                key={card.key}
                card={card}
                rows={rows}
                dragged={dragged}
                showRoom={showRoom}
                onOpenChat={onOpenChat}
                onError={onError}
              />
            ))}
          </ul>
        )}
        {hidden > 0 && (
          <button type="button" className="ghost compact wb-more" onClick={() => openRunHistory()}>
            {hidden} more in Run history
          </button>
        )}
      </div>
    </section>
  );
});
