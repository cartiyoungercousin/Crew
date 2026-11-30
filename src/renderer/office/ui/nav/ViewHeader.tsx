import type { ReactNode } from 'react';
import { BackLink } from './BackLink';

interface Props {
  title: string;
  project?: string | null;
  summary?: ReactNode;
  options?: ReactNode;
  /** Filters: selects and chips that narrow what is shown */
  filters?: ReactNode;
  /** Actions: text buttons with an icon (Export, Wrapped). The far right; verbs only. */
  actions?: ReactNode;
  testId?: string;
}

export function ViewHeader({ title, project, summary, options, filters, actions, testId }: Props) {
  return (
    <header className="view-head" data-testid={testId}>
      <div className="view-head-row">
        <BackLink />
        <nav className="view-crumbs" aria-label="Where you are">
          {project ? (
            <>
              <span className="view-crumb">{project}</span>
              <span className="view-crumb-sep" aria-hidden="true">
                ›
              </span>
            </>
          ) : null}
          <h1 className="view-title">{title}</h1>
        </nav>
        {options && (
          <div className="view-options" role="group" aria-label="View options">
            {options}
          </div>
        )}
        <span className="view-head-gap" />
        {actions && (
          <div className="view-actions" role="group" aria-label="Actions">
            {actions}
          </div>
        )}
      </div>
      {(filters || summary) && (
        <div className="view-head-row view-head-sub">
          {filters && (
            <div className="view-filters" role="group" aria-label="Filters">
              {filters}
            </div>
          )}
          <span className="view-head-gap" />
          {summary && (
            <span className="view-summary" role="status" aria-live="polite">
              {summary}
            </span>
          )}
        </div>
      )}
    </header>
  );
}
