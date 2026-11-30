// Deliverables: the newest things agents produced (a report, a picture, a video, a PDF), a line
// each

import { memo, useMemo } from 'react';
import { agoText } from '@shared/deliverables/format';
import { sortDeliverables } from '@shared/deliverables/filters';
import { Icon } from '../../../../../shared/theme/Icon';
import { useDeliverables } from '../../../../../shared/deliverablesStore';
import { openDeliverables } from '../../../deliverables';
import { iconOf } from '../../../deliverables/kindIcons';
import { useSlowNow } from '../clock';
import { rovingItem, rovingList } from '../nav';
import { Panel, PanelEmpty, type PanelLayout } from '../Panel';

// At most this many lines are drawn: it is a glance, the space has the rest.
const LINES = 6;

export const DeliverablesPanel = memo(function DeliverablesPanel(layout: PanelLayout) {
  const { items, unseen } = useDeliverables();
  const now = useSlowNow();
  const latest = useMemo(
    () =>
      sortDeliverables(
        items.filter((i) => !i.hidden),
        false,
      ).slice(0, LINES),
    [items],
  );
  const total = useMemo(() => items.filter((i) => !i.hidden).length, [items]);
  return (
    <Panel
      id="deliverables"
      title="Deliverables"
      {...(unseen > 0 ? { count: unseen } : {})}
      note={total > LINES ? `Newest ${LINES} of ${total}` : undefined}
      {...layout}
    >
      {latest.length === 0 ? (
        <PanelEmpty>Reports, pictures, video and PDFs that agents make show up here.</PanelEmpty>
      ) : (
        <>
          <ul className="mod-dlist" {...rovingList} aria-label="Latest deliverables">
            {latest.map((item, i) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="mod-drow"
                  data-unseen={item.unseen ? 'true' : undefined}
                  {...rovingItem(i)}
                  onClick={() => openDeliverables({ itemId: item.id })}
                  aria-label={`${item.title}, by ${item.agentName}, ${agoText(item.updatedAt, now)}${item.unseen ? ', new' : ''}`}
                >
                  <span className="mod-dmark" aria-hidden="true">
                    <Icon icon={iconOf(item)} />
                  </span>
                  <span className="mod-dtitle">
                    {item.unseen && <i className="dv-dot dv-dot-inline" aria-hidden="true" />}
                    {item.title}
                  </span>
                  <span className="mod-dwho">{item.agentName}</span>
                  <time className="mod-dwhen" dateTime={new Date(item.updatedAt).toISOString()}>
                    {agoText(item.updatedAt, now)}
                  </time>
                </button>
              </li>
            ))}
          </ul>
          <div className="mod-dfoot">
            <button type="button" className="secondary compact" onClick={() => openDeliverables()}>
              Open Deliverables
            </button>
          </div>
        </>
      )}
    </Panel>
  );
});
