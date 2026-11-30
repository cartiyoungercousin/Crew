import { memo, useMemo, useState } from 'react';
import { Check, ChevronRight, ListChecks } from 'lucide-react';
import type { TodoItem } from '@shared/events';
import { buildPlanView, isExpanded, planHeadline, sameTodos } from '@shared/planChecklist';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';

interface Props {
  todos: readonly TodoItem[];
}

function PlanChecklistView({ todos }: Props) {
  const view = useMemo(() => buildPlanView(todos), [todos]);
  const [choice, setChoice] = useState<boolean | null>(null);
  if (!view) return null;

  const expanded = isExpanded(view, choice);
  const headline = planHeadline(view);

  const header = (
    <>
      <span className="plan-icon" aria-hidden="true">
        {view.allDone ? <Icon icon={Check} size={14} /> : <Icon icon={ListChecks} size={14} />}
      </span>
      <span className="plan-title">Plan</span>
      <span className="plan-bar" aria-hidden="true">
        <span className="plan-bar-fill" style={{ width: `${view.percent}%` }} />
      </span>
      <span className="plan-count" data-testid="plan-count">
        {view.summary}
      </span>
      {view.longList && (
        <span className="plan-chevron" data-open={expanded} aria-hidden="true">
          <Icon icon={ChevronRight} size={14} />
        </span>
      )}
    </>
  );

  return (
    <section
      className="plan"
      aria-label="Plan"
      data-testid="plan-checklist"
      data-done={view.allDone}
      data-long={view.longList}
    >
      {view.longList ? (
        <button
          type="button"
          className="plan-head"
          aria-expanded={expanded}
          onClick={() => setChoice(!expanded)}
          {...tip(expanded ? 'Collapse the plan' : 'Show every step', { side: 'bottom' })}
        >
          {header}
        </button>
      ) : (
        <div className="plan-head" data-static="true">
          {header}
        </div>
      )}
      {/* collapsed: the step in progress is the one line under the header (it slides away when the list opens) */}
      {view.longList && (
        <div className="plan-now-wrap" data-open={!expanded}>
          <p className="plan-now" aria-live="polite" data-testid="plan-now">
            {headline}
          </p>
        </div>
      )}
      {/* the steps stay in the page while collapsed (so they can slide shut) */}
      <div className="plan-body" data-open={expanded}>
        <ul className="plan-list">
          {view.items.map((item) => (
            <li
              key={item.key}
              className="plan-item"
              data-status={item.status}
              aria-label={`${item.status === 'completed' ? 'Done' : item.status === 'in_progress' ? 'In progress' : 'To do'}: ${item.label}`}
              {...(item.label !== item.content ? tip(item.content, { side: 'left' }) : {})}
            >
              <span className="plan-mark" aria-hidden="true">
                {item.status === 'completed' && <Icon icon={Check} size={12} stroke={3} />}
              </span>
              <span className="plan-label">{item.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export const PlanChecklist = memo(PlanChecklistView, (a, b) => sameTodos(a.todos, b.todos));
