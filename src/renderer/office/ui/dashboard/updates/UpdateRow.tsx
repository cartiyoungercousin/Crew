import { memo, type CSSProperties } from 'react';
import { ChevronDown, ChevronRight, Terminal } from 'lucide-react';
import { formatSpan } from '@shared/dashboard';
import { ENDED_AS_DONE, LAST_TEST_FAILED_HINT } from '@shared/testOutcome';
import {
  UPDATE_KIND_LABEL,
  clockText,
  durationText,
  lineLabel,
  type UpdateLine,
} from '@shared/updateBoard';
import { Icon } from '../../../../shared/theme/Icon';
import { tip } from '../../../../shared/theme/TooltipHost';
import { useTick } from '../Elapsed';
import { KIND_ICON } from './kindIcons';

// the right edge: how long it took and when, or a running clock, or how long a request has waited.
function When({ line }: { line: UpdateLine }) {
  const now = useTick();
  if (line.waitingSince !== null) {
    return <span className="upd-when">waiting {formatSpan(now - line.waitingSince)}</span>;
  }
  if (line.running) {
    return (
      <span className="upd-when">
        <span className="upd-dur">{formatSpan(now - line.at)}</span>
        <time dateTime={new Date(line.at).toISOString()}>{clockText(line.at, now)}</time>
      </span>
    );
  }
  return (
    <span className="upd-when">
      {line.durationMs !== null && <span className="upd-dur">{durationText(line.durationMs)}</span>}
      <time dateTime={new Date(line.at).toISOString()}>{clockText(line.at, now)}</time>
    </span>
  );
}

function StaticWhen({ line, today }: { line: UpdateLine; today: number }) {
  const now = today;
  return (
    <span className="upd-when">
      {line.durationMs !== null && <span className="upd-dur">{durationText(line.durationMs)}</span>}
      <time dateTime={new Date(line.at).toISOString()}>{clockText(line.at, now)}</time>
    </span>
  );
}

interface Props {
  line: UpdateLine;
  y: number;
  h: number;
  open: boolean;
  active: boolean;
  fresh: boolean;
  id: string;
  today: number;
  onActivate: (line: UpdateLine) => void;
  onToggle: (key: string) => void;
}

const lineJson = new WeakMap<UpdateLine, string>();
const jsonOf = (line: UpdateLine): string => {
  let json = lineJson.get(line);
  if (json === undefined) {
    json = JSON.stringify(line);
    lineJson.set(line, json);
  }
  return json;
};
const sameRow = (a: Props, b: Props): boolean =>
  a.y === b.y &&
  a.h === b.h &&
  a.open === b.open &&
  a.active === b.active &&
  a.fresh === b.fresh &&
  a.id === b.id &&
  a.today === b.today &&
  a.onActivate === b.onActivate &&
  a.onToggle === b.onToggle &&
  (a.line === b.line || jsonOf(a.line) === jsonOf(b.line));

export const UpdateRow = memo(function UpdateRow({
  line,
  y,
  h,
  open,
  active,
  fresh,
  id,
  today,
  onActivate,
  onToggle,
}: Props) {
  const expandable = line.reply !== null || line.tokens !== null || line.title !== '';
  const style = {
    transform: `translateY(${y}px)`,
    height: h,
    ['--accent' as string]: line.color ?? 'var(--c-line-strong)',
  } as CSSProperties;
  const label = lineLabel(line);
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      aria-label={label}
      aria-expanded={expandable ? open : undefined}
      className="upd-item upd-row"
      data-kind={line.kind}
      data-active={active ? 'true' : undefined}
      data-open={open ? 'true' : undefined}
      data-fresh={fresh ? 'true' : undefined}
      style={style}
    >
      <div
        className="upd-line"
        onClick={() => onActivate(line)}
        {...tip(line.title !== '' ? `${line.title}: open what it did` : 'Open')}
      >
        <span className="upd-icon" data-kind={line.kind} {...tip(UPDATE_KIND_LABEL[line.kind])}>
          <Icon icon={KIND_ICON[line.kind]} />
        </span>
        <span className="upd-name">
          <span className="upd-dot" aria-hidden="true" />
          <span className="upd-name-text">{line.agentName}</span>
          {line.terminal && !/^Terminal/.test(line.agentName) && (
            <span className="upd-term" {...tip('A terminal session')}>
              <Icon icon={Terminal} />
            </span>
          )}
        </span>
        <span className="upd-text">
          <span className="upd-words">{line.text}</span>
          {line.facts.map((fact) => (
            <span
              key={fact}
              className="upd-fact"
              // "ended as done" on a tests-failed line: say where it comes from
              {...(fact === ENDED_AS_DONE ? tip(LAST_TEST_FAILED_HINT) : {})}
            >
              {fact}
            </span>
          ))}
        </span>
        {line.running || line.waitingSince !== null ? (
          <When line={line} />
        ) : (
          <StaticWhen line={line} today={today} />
        )}
      </div>
      {expandable && (
        <button
          type="button"
          tabIndex={-1}
          className="ghost icon-button compact upd-toggle"
          aria-label={open ? 'Hide its own reply' : 'Show its own reply'}
          onClick={() => onToggle(line.key)}
          {...tip(open ? 'Hide details' : 'Its own words and tokens')}
        >
          <Icon icon={open ? ChevronDown : ChevronRight} />
        </button>
      )}
      {open && (
        <div className="upd-expand">
          {line.title !== '' && (
            <p className="upd-task">
              <span className="upd-label">Task</span>
              {line.title}
              {line.tokens && <span className="upd-tokens">{line.tokens}</span>}
            </p>
          )}
          <p className="upd-reply">
            <span className="upd-label">Its reply</span>
            {line.reply ?? <em>Nothing recorded for this one.</em>}
          </p>
        </div>
      )}
    </div>
  );
}, sameRow);
