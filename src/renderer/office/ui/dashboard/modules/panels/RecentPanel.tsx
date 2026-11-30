import { memo } from 'react';
import { formatSpan } from '@shared/dashboard';
import {
  UPDATE_KIND_LABEL,
  clockText,
  durationText,
  lineLabel,
  type UpdateLine,
} from '@shared/updateBoard';
import { Icon } from '../../../../../shared/theme/Icon';
import { openRunView } from '../../../runview';
import { openScreen } from '../../../screens/screenState';
import { useTick } from '../../Elapsed';
import { KIND_ICON } from '../../updates/kindIcons';
import { useBoardData } from '../../updates/useBoardData';
import { useSlowNow } from '../clock';
import { useNav, rovingItem, rovingList } from '../nav';
import { Panel, PanelEmpty, type PanelLayout } from '../Panel';

const LINES = 12;

function Ticking({ since }: { since: number }) {
  const now = useTick();
  return <>{formatSpan(now - since)}</>;
}

function When({ line, now }: { line: UpdateLine; now: number }) {
  if (line.waitingSince !== null) {
    return (
      <span className="mod-rwhen">
        waiting <Ticking since={line.waitingSince} />
      </span>
    );
  }
  if (line.running) {
    return (
      <span className="mod-rwhen">
        <Ticking since={line.at} />
      </span>
    );
  }
  return (
    <span className="mod-rwhen">
      {line.durationMs !== null && (
        <span className="mod-rdur">{durationText(line.durationMs)}</span>
      )}
      <time dateTime={new Date(line.at).toISOString()}>{clockText(line.at, now)}</time>
    </span>
  );
}

const Line = memo(function Line({
  line,
  index,
  now,
}: {
  line: UpdateLine;
  index: number;
  now: number;
}) {
  const nav = useNav();
  const open = () => {
    const t = line.target;
    if (t.kind === 'run') openRunView({ agentId: t.agentId, turnId: t.turnId });
    else if (t.kind === 'review') openScreen('reviews', { reviewId: t.reviewId });
    else nav.openChat(t.agentId);
  };
  return (
    <li>
      <button
        type="button"
        className="mod-rrow"
        data-kind={line.kind}
        {...rovingItem(index)}
        onClick={open}
        aria-label={lineLabel(line)}
      >
        <span className="mod-rkind" data-kind={line.kind}>
          <Icon icon={KIND_ICON[line.kind]} />
          <span>{UPDATE_KIND_LABEL[line.kind]}</span>
        </span>
        <span className="mod-rwho">
          <i
            className="mod-dot"
            style={{ background: line.color ?? undefined }}
            aria-hidden="true"
          />
          {line.agentName}
        </span>
        <span className="mod-rtext">
          {line.text}
          {line.facts.length > 0 && <span className="mod-rfacts"> · {line.facts.join(' · ')}</span>}
        </span>
        <When line={line} now={now} />
      </button>
    </li>
  );
});

export const RecentPanel = memo(function RecentPanel(layout: PanelLayout) {
  const { lines, loaded } = useBoardData();
  const now = useSlowNow();
  const shown = lines.slice(0, LINES);
  return (
    <Panel
      id="recent"
      title="Recent activity"
      note={lines.length > LINES ? `Newest ${LINES} of ${lines.length}` : undefined}
      {...layout}
    >
      {shown.length === 0 ? (
        <PanelEmpty loading={!loaded}>{loaded ? 'Nothing has happened yet.' : 'Reading the history…'}</PanelEmpty>
      ) : (
        <ul className="mod-rlist" {...rovingList} aria-label="Recent activity">
          {shown.map((line, i) => (
            <Line key={line.key} line={line} index={i} now={now} />
          ))}
        </ul>
      )}
    </Panel>
  );
});
