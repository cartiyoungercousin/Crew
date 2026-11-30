import { useMemo, type CSSProperties } from 'react';
import { FolderPlus, Layers } from 'lucide-react';
import { roomTabs } from '@shared/rooms';
import { countSplitText } from '@shared/helperAgents';
import { VIEW_DEFS } from '@shared/views';
import { formatAccelerator } from '../../../shared/copy';
import { useCurrentRoomId, useRoomSummaries } from '../../../shared/roomStores';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { rt } from '../../../shared/uiModeBoot';
import { useMonitorView } from '../dashboard/monitorView';
import { openStart } from '../onebox/oneBoxState';
import { toggleScreen } from '../screens/screenState';
import { NewChatChips } from '../rooms/NewChatChips';
import { RefreshChatsButton } from '../rooms/RefreshChatsButton';
import { BackLink } from './BackLink';
import { useBackInfo } from './navStore';
import { setScopeAll, useScopeAll } from './projectScope';

interface Props {
  onSelectRoom: (roomId: string) => void;
}

export function ProjectBar({ onSelectRoom }: Props) {
  const summaries = useRoomSummaries();
  const currentId = useCurrentRoomId();
  const [view] = useMonitorView();
  const back = useBackInfo();
  const all = useScopeAll(view);
  const canAll = VIEW_DEFS[view].scope && summaries.length >= 2;
  const { shown, hidden } = useMemo(() => roomTabs(summaries, currentId), [summaries, currentId]);
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

  // (a page of its own has Back in its header; the office has no header, so the project bar carries
  // it there)
  const showBack = back !== null && view === 'office';
  if (summaries.length < 1 && !showBack) return null;
  const totalAgents = summaries.reduce((n, s) => n + s.agents, 0);
  const totalNeeds = summaries.reduce((n, s) => n + s.needsYou, 0);
  const totalSplit = countSplitText(
    summaries.reduce((n, s) => n + s.leads, 0),
    summaries.reduce((n, s) => n + s.helpers, 0),
  );

  return (
    <nav className="rt-strip" aria-label={rt('Rooms')} data-testid="project-bar">
      {showBack && <BackLink className="rt-back" />}
      {canAll && (
        <button
          type="button"
          className="rt-tab rt-all"
          data-current={all}
          aria-pressed={all}
          onClick={() => setScopeAll(view, true)}
          {...tip(`Show every ${rt('room').toLowerCase()} at once: ${totalSplit}`, {
            side: 'bottom',
          })}
        >
          <Icon icon={Layers} />
          <span className="rt-name">{rt('All rooms')}</span>
          <span className="rt-meta">
            <span className="rt-count" aria-hidden="true" data-testid="project-bar-total">
              {totalAgents}
            </span>
            {totalNeeds > 0 && (
              <span className="rt-needs" aria-hidden="true">
                {totalNeeds}
              </span>
            )}
          </span>
        </button>
      )}
      {shown.map((summary) => {
        const here = summary.room.id === currentId && !(canAll && all);
        const needs = summary.needsYou > 0;
        const label = [
          summary.room.name,
          countSplitText(summary.leads, summary.helpers),
          summary.working > 0 ? `${summary.working} working` : null,
          needs ? `${summary.needsYou} ${summary.needsYou === 1 ? 'needs' : 'need'} you` : null,
        ]
          .filter(Boolean)
          .join(', ');
        return (
          <button
            key={summary.room.id}
            type="button"
            className="rt-tab"
            data-current={here}
            data-needs={needs && summary.room.id !== currentId}
            aria-current={here ? 'page' : undefined}
            aria-label={label}
            style={{ ['--rt-count' as string]: summary.needsYou } as CSSProperties}
            onClick={() => {
              if (VIEW_DEFS[view].scope) setScopeAll(view, false);
              if (summary.room.id !== currentId) onSelectRoom(summary.room.id);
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
              <span
                className="rt-count"
                aria-hidden="true"
                data-testid="project-bar-count"
                data-split={`${summary.leads}+${summary.helpers}`}
              >
                {summary.agents}
              </span>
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
          {...tip(`More ${rt('rooms').toLowerCase()}`, { side: 'bottom' })}
        >
          +{hidden}
        </button>
      )}
      <NewChatChips
        onOpened={(roomId) => {
          if (VIEW_DEFS[view].scope) setScopeAll(view, false);
          onSelectRoom(roomId);
        }}
      />
      <button
        type="button"
        className="rt-tab rt-new"
        onClick={() => openStart()}
        aria-label={`New ${rt('room').toLowerCase()}`}
        data-testid="project-bar-new"
        {...tip(`New ${rt('room').toLowerCase()}: start from an idea`, {
          side: 'bottom',
          kbd: formatAccelerator('CommandOrControl+N', isMac),
        })}
      >
        <Icon icon={FolderPlus} />
      </button>
      <RefreshChatsButton />
    </nav>
  );
}
