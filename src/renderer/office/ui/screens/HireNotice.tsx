import { useEffect } from 'react';
import { X } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { HIRE_NOTICE_MS, clearHireNotice, useHireNotice } from '../hireNotice';

export function HireNotice() {
  const notice = useHireNotice();
  const id = notice?.id ?? null;
  useEffect(() => {
    if (id === null) return;
    const timer = window.setTimeout(clearHireNotice, HIRE_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [id]);
  if (!notice) return null;
  return (
    <div className="hire-notice" role="status" aria-live="polite">
      <span className="hire-notice-text">{notice.text}</span>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Dismiss"
        {...tip('Dismiss')}
        onClick={clearHireNotice}
      >
        <Icon icon={X} />
      </button>
    </div>
  );
}
