import { clockText, type UpdateLine } from '@shared/updateBoard';
import { KIND_ICON } from '../../office/ui/dashboard/updates/kindIcons';
import { useAgentRecent } from '../../office/ui/dashboard/updates/agentRecent';
import { Icon } from '../../shared/theme/Icon';
import { useClock } from '../../shared/useClock';

interface Props {
  agentId: string;
  name: string;
  color: string;
}

const line = (l: UpdateLine): string => [l.text, ...l.facts.slice(0, 2)].join(' · ');

export function RecentUpdates({ agentId, name, color }: Props) {
  const lines = useAgentRecent(agentId, { name, color, groupId: '' });
  // the card is open for seconds: one reading of the time of day is enough (and a running line
  // shows its start)
  const now = useClock(false);
  if (lines.length === 0) return null;
  return (
    <div className="mn-block mn-recent">
      <span className="mn-section">Recent</span>
      <ol>
        {lines.map((l) => (
          <li key={l.key} data-kind={l.kind}>
            <Icon icon={KIND_ICON[l.kind]} />
            <span className="mn-recent-text" title={l.title}>
              {line(l)}
            </span>
            <time dateTime={new Date(l.at).toISOString()}>{clockText(l.at, now)}</time>
          </li>
        ))}
      </ol>
    </div>
  );
}
