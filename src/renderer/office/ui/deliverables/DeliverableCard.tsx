import { memo, type CSSProperties } from 'react';
import { Pin } from 'lucide-react';
import { KIND_NAME, type DeliverableItem } from '@shared/deliverables/types';
import { agoText, sizeText } from '@shared/deliverables/format';
import { Icon } from '../../../shared/theme/Icon';
import { iconOf } from './kindIcons';
import { Thumb } from './Thumb';

interface Props {
  item: DeliverableItem;
  selected: boolean;
  now: number;
  /** the agent's own accent colour, when the agent is still here */
  color: string | undefined;
  onSelect: (id: string) => void;
}

function accentOf(color: string | undefined): CSSProperties | undefined {
  return color ? ({ '--accent': color } as CSSProperties) : undefined;
}

function label(item: DeliverableItem, now: number): string {
  return `${item.title}. ${KIND_NAME[item.kind]} by ${item.agentName}, ${agoText(item.updatedAt, now)}${
    item.unseen ? ', new' : ''
  }${item.missing ? ', file moved or deleted' : ''}`;
}

export const DeliverableCard = memo(function DeliverableCard({
  item,
  selected,
  now,
  color,
  onSelect,
}: Props) {
  return (
    <li className="dv-cell">
      <button
        type="button"
        className="dv-card"
        data-dv-item={item.id}
        data-selected={selected ? 'true' : undefined}
        data-unseen={item.unseen ? 'true' : undefined}
        data-missing={item.missing ? 'true' : undefined}
        data-hidden={item.hidden ? 'true' : undefined}
        style={accentOf(color)}
        aria-pressed={selected}
        aria-label={label(item, now)}
        onClick={() => onSelect(item.id)}
      >
        <Thumb item={item} />
        {item.unseen && <span className="dv-dot" aria-hidden="true" />}
        <span className="dv-card-body">
          <span className="dv-card-title">{item.title}</span>
          <span className="dv-card-meta">
            <i className="dv-agent-dot" aria-hidden="true" />
            <span className="dv-card-who">{item.agentName}</span>
            <span className="dv-card-sep" aria-hidden="true" />
            <time dateTime={new Date(item.updatedAt).toISOString()}>
              {agoText(item.updatedAt, now)}
            </time>
          </span>
          <span className="dv-card-tags">
            <span className="dv-chip" data-kind={item.kind}>
              {KIND_NAME[item.kind]}
            </span>
            {item.missing ? (
              <span className="dv-chip" data-tone="warn">
                Moved or deleted
              </span>
            ) : (
              <span className="dv-card-size">{sizeText(item.size)}</span>
            )}
            {item.pinned && (
              <span className="dv-pin" role="img" aria-label="Pinned">
                <Icon icon={Pin} size={14} />
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
});

/** One deliverable as a line: for the list layout and for the narrow column beside the viewer */
export const DeliverableRow = memo(function DeliverableRow({
  item,
  selected,
  now,
  color,
  onSelect,
}: Props) {
  const Glyph = iconOf(item);
  return (
    <li className="dv-cell">
      <button
        type="button"
        className="dv-row"
        data-dv-item={item.id}
        data-selected={selected ? 'true' : undefined}
        data-unseen={item.unseen ? 'true' : undefined}
        data-missing={item.missing ? 'true' : undefined}
        data-hidden={item.hidden ? 'true' : undefined}
        style={accentOf(color)}
        aria-pressed={selected}
        aria-label={label(item, now)}
        onClick={() => onSelect(item.id)}
      >
        <span className="dv-row-mark" data-kind={item.kind} aria-hidden="true">
          <Icon icon={Glyph} />
        </span>
        <span className="dv-row-main">
          <span className="dv-row-title">
            {item.unseen && <i className="dv-dot dv-dot-inline" aria-hidden="true" />}
            {item.title}
          </span>
          <span className="dv-row-meta">
            <i className="dv-agent-dot" aria-hidden="true" />
            {item.agentName}
            <span className="dv-card-sep" aria-hidden="true" />
            {item.project || 'Project'}
            <span className="dv-card-sep" aria-hidden="true" />
            {item.missing ? 'Moved or deleted' : sizeText(item.size)}
          </span>
        </span>
        {item.pinned && (
          <span className="dv-row-pin" aria-hidden="true">
            <Icon icon={Pin} size={14} />
          </span>
        )}
        <time className="dv-row-time" dateTime={new Date(item.updatedAt).toISOString()}>
          {agoText(item.updatedAt, now)}
        </time>
      </button>
    </li>
  );
});
