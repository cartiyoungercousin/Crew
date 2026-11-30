import { useEffect, useRef, useState } from 'react';
import { KIND_NAME, type DeliverableItem } from '@shared/deliverables/types';
import { newText } from '@shared/deliverables/format';
import { Icon } from '../../../shared/theme/Icon';
import { onNewDeliverables } from '../../../shared/deliverablesStore';
import { Presence } from '../Presence';
import { X, FileStack } from 'lucide-react';
import { settingsStore } from '../../../shared/settingsStore';
import { getView } from '../dashboard/monitorView';
import { openDeliverables } from './deliverablesState';
import { iconOf } from './kindIcons';

const DELIVERABLES_ICON = FileStack;

/** How long the notice stays after the last thing it was told about */
const STAY_MS = 7000;
const MAX_LISTED = 24;

function whoText(items: readonly DeliverableItem[]): string {
  const names = [...new Set(items.map((i) => i.agentName))];
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

export function DeliverableToasts() {
  const [items, setItems] = useState<DeliverableItem[]>([]);
  const timer = useRef<number | null>(null);

  const dismiss = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setItems([]);
  };

  useEffect(
    () =>
      onNewDeliverables((fresh) => {
        if (getView() === 'deliverables' || fresh.length === 0) return;
        setItems((prev) => [...prev, ...fresh].slice(-MAX_LISTED));
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          timer.current = null;
          setItems([]);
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
  // the view opening is the answer to the notice: it puts itself away
  useEffect(
    () =>
      settingsStore.subscribeChanges(() => {
        if (getView() !== 'deliverables') return;
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = null;
        setItems([]);
      }),
    [],
  );

  const shown = items.length > 0;
  const first = items[items.length - 1];
  const Glyph = first ? (items.length === 1 ? iconOf(first) : DELIVERABLES_ICON) : null;
  return (
    <Presence show={shown} exit="--dur-base">
      {shown && first && Glyph && (
        <div className="dv-toast-host" role="status" aria-live="polite" data-testid="dv-toast">
          <div className="dv-toast">
            <button
              type="button"
              className="ghost dv-toast-main"
              onClick={() => {
                const target = items.length === 1 ? first.id : undefined;
                dismiss();
                if (target) openDeliverables({ itemId: target });
                else openDeliverables({ unseenOnly: true });
              }}
            >
              <span className="dv-toast-mark" aria-hidden="true">
                <Icon icon={Glyph} />
              </span>
              <span className="dv-toast-text">
                <span className="dv-toast-kicker">{newText(items.length)}</span>
                <span className="dv-toast-title">
                  {items.length === 1 ? first.title : `From ${whoText(items)}`}
                </span>
                <span className="dv-toast-sub">
                  {items.length === 1
                    ? `${KIND_NAME[first.kind]} from ${first.agentName}`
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
