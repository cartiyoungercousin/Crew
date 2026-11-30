import { useMemo, type CSSProperties } from 'react';
import { roomTabs } from '@shared/rooms';
import { tip } from '../../../shared/theme/TooltipHost';
import { useCurrentRoomId, useRoomSummaries } from '../../../shared/roomStores';
import { toggleScreen } from '../screens/screenState';
import { useOffice } from '../useOffice';
import { transitionToRoom } from './roomSwitch';
import { BudgetMark, budgetLabelFor } from './RoomGoalRow';
import { useRoomBudgets } from './useRoomBudget';

export function RoomTabs() {
  const office = useOffice();
  const summaries = useRoomSummaries();
  const currentId = useCurrentRoomId();
  const budgets = useRoomBudgets(useMemo(() => summaries.map((s) => s.room), [summaries]));
  const { shown, hidden } = useMemo(() => roomTabs(summaries, currentId), [summaries, currentId]);
  if (summaries.length < 2) return null;

  return (
    <nav className="rt-strip" aria-label="Rooms">
      {shown.map((summary) => {
        const here = summary.room.id === currentId;
        const needs = summary.needsYou > 0;
        const budget = budgets.get(summary.room.id);
        const label = [
          summary.room.name,
          `${summary.agents} ${summary.agents === 1 ? 'agent' : 'agents'}`,
          summary.working > 0 ? `${summary.working} working` : null,
          needs ? `${summary.needsYou} ${summary.needsYou === 1 ? 'needs' : 'need'} you` : null,
          budgetLabelFor(budget),
        ]
          .filter(Boolean)
          .join(', ');
        return (
          <button
            key={summary.room.id}
            type="button"
            className="rt-tab"
            data-current={here}
            data-needs={needs && !here}
            aria-current={here ? 'page' : undefined}
            aria-label={label}
            style={{ ['--rt-count' as string]: summary.needsYou } as CSSProperties}
            onClick={() => {
              if (!here) void transitionToRoom(office, summary.room.id);
            }}
            {...tip(label, { side: 'bottom' })}
          >
            <span className="rt-name">{summary.room.name}</span>
            <span className="rt-meta">
              {summary.working > 0 && (
                <span className="rt-working" aria-hidden="true">
                  <span className="rt-working-dot" />
                  {summary.working}
                </span>
              )}
              <span className="rt-count" aria-hidden="true">
                {summary.agents}
              </span>
              {budget && (budget.level === 'near' || budget.level === 'over') && (
                <span aria-hidden="true">
                  <BudgetMark state={budget} compact />
                </span>
              )}
              {needs && (
                <span className="rt-needs" aria-hidden="true">
                  {summary.needsYou}
                </span>
              )}
            </span>
          </button>
        );
      })}
      {hidden > 0 && (
        <button
          type="button"
          className="rt-tab rt-more"
          onClick={() => toggleScreen('rooms')}
          {...tip('More rooms', { side: 'bottom' })}
        >
          +{hidden}
        </button>
      )}
    </nav>
  );
}
