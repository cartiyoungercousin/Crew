import { memo } from 'react';
import { needsHeadline } from '../../dashboardText';
import { NeedsYou } from '../../NeedsYou';
import { useNeeds } from '../data/live';
import { useNav } from '../nav';
import { Panel, type PanelLayout } from '../Panel';

export const NeedsPanel = memo(function NeedsPanel(layout: PanelLayout) {
  const { items, allQuiet, answered } = useNeeds();
  const nav = useNav();
  return (
    <Panel
      id="needs"
      title="Needs you"
      count={items.length}
      tone={items.length > 0 ? 'warn' : undefined}
      note={items.length > 0 ? needsHeadline(items) : undefined}
      {...layout}
    >
      <NeedsYou items={items} allQuiet={allQuiet} onOpenChat={nav.openChat} />
      <p className="mod-needs-foot">
        {answered.count === 0
          ? 'No requests answered today'
          : `${answered.atLeast ? 'At least ' : ''}${answered.count} ${answered.count === 1 ? 'request' : 'requests'} answered today`}
      </p>
    </Panel>
  );
});
