import type { ReactNode } from 'react';
import { useCurrentRoomId, useRooms } from '../../../shared/roomStores';
import { rt } from '../../../shared/uiModeBoot';
import { useScopeAll } from '../nav/projectScope';
import { ViewHeader } from '../nav/ViewHeader';
import { useDashView } from './modules/modulesPrefs';
import { ViewToggle } from './modules/ViewToggle';
import { DashActions, DashTabs } from './updates/DashTabs';
import type { DashTab } from './updates/boardState';

interface Props {
  // The List's tab (Agents | Updates); nothing in the Modules layout, which has no tabs.
  tab?: DashTab;
  waiting?: number;
  exportRoomId: string | null;
  filters?: ReactNode;
  summary?: ReactNode;
}

export function DashHeader({ tab, waiting = 0, exportRoomId, filters, summary }: Props) {
  const all = useScopeAll('dashboard');
  const roomId = useCurrentRoomId();
  const rooms = useRooms();
  const layout = useDashView();
  const roomName = rooms.find((r) => r.id === roomId)?.name ?? null;
  return (
    <ViewHeader
      title="Dashboard"
      project={all || roomName === null ? rt('All rooms') : roomName}
      options={
        <>
          <ViewToggle />
          {layout === 'list' && tab !== undefined && <DashTabs tab={tab} waiting={waiting} />}
        </>
      }
      filters={filters}
      summary={summary}
      actions={<DashActions exportRoomId={exportRoomId} />}
      testId="dashboard-header"
    />
  );
}
