import { useEffect, useRef, useState } from 'react';
import { CalendarClock, X } from 'lucide-react';
import { dayWords } from '@shared/deliverableRequests/model';
import type { DeliverableRequest } from '@shared/deliverableRequests/types';
import { Icon } from '../../../shared/theme/Icon';
import {
  deliverableRequestsStore,
  onOverdueRequests,
} from '../../../shared/deliverableRequestsStore';
import { settingsStore } from '../../../shared/settingsStore';
import { useFocusMode } from '../../../shared/useFocusMode';
import { getView } from '../dashboard/monitorView';
import { openDeliverables } from '../deliverables/deliverablesState';
import { Presence } from '../Presence';

/** how long the notice stays */
const STAY_MS = 8000;

export function RequestToasts() {
  const [late, setLate] = useState<DeliverableRequest[]>([]);
  const [shownAt, setShownAt] = useState(0);
  const timer = useRef<number | null>(null);
  const focusMode = useFocusMode();
  const focusRef = useRef(focusMode);
  useEffect(() => {
    focusRef.current = focusMode;
  }, [focusMode]);

  const dismiss = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setLate([]);
  };

  useEffect(
    () =>
      onOverdueRequests((ids) => {
        if (focusRef.current || getView() === 'deliverables') return;
        const found = deliverableRequestsStore
          .get()
          .requests.filter((r) => ids.includes(r.id) && r.status === 'open');
        if (found.length === 0) return;
        setLate((prev) => [...prev, ...found].slice(-12));
        setShownAt(Date.now());
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          timer.current = null;
          setLate([]);
        }, STAY_MS);
      }),
    [],
  );
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  // opening the view is the answer to the notice
  useEffect(
    () =>
      settingsStore.subscribeChanges(() => {
        if (getView() === 'deliverables') dismiss();
      }),
    [],
  );

  const last = late[late.length - 1];
  const now = shownAt;
  return (
    <Presence show={late.length > 0} exit="--dur-base">
      {last && (
        <div className="dv-toast-host" role="status" aria-live="polite" data-testid="dr-toast">
          <div className="dv-toast">
            <button
              type="button"
              className="ghost dv-toast-main"
              onClick={() => {
                dismiss();
                openDeliverables({ requested: true });
              }}
            >
              <span className="dv-toast-mark" aria-hidden="true">
                <Icon icon={CalendarClock} />
              </span>
              <span className="dv-toast-text">
                <span className="dv-toast-kicker">
                  {late.length === 1
                    ? 'A request is past due'
                    : `${late.length} requests are past due`}
                </span>
                <span className="dv-toast-title">
                  {late.length === 1
                    ? last.what
                    : `From ${[...new Set(late.map((r) => r.agentName))].join(', ')}`}
                </span>
                <span className="dv-toast-sub">
                  {late.length === 1 && last.dueAt !== null
                    ? `${last.agentName}, was due ${dayWords(last.dueAt, now)}`
                    : 'Open the list'}
                </span>
              </span>
            </button>
            <button
              type="button"
              className="ghost icon-button compact dv-toast-close"
              aria-label="Dismiss"
              onClick={dismiss}
            >
              <Icon icon={X} />
            </button>
          </div>
        </div>
      )}
    </Presence>
  );
}
