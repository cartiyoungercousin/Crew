import { useMemo, useRef } from 'react';
import { Search, X } from 'lucide-react';
import {
  UPDATE_KIND_FILTERS,
  filterUpdates,
  type UpdateFilter,
  type UpdateKind,
} from '@shared/updateBoard';
import { Icon } from '../../../../shared/theme/Icon';
import { tip } from '../../../../shared/theme/TooltipHost';
import { Select } from '../../Select';
import { clearFilter, setFilter, toggleKind } from './boardState';
import type { BoardData } from './useBoardData';

interface Props {
  data: BoardData;
  filter: UpdateFilter;
  shown: number;
  total: number;
  filteredOn: boolean;
}

export function UpdateFilters({ data, filter, shown, total, filteredOn }: Props) {
  const search = useRef<HTMLInputElement>(null);

  const agents = useMemo(() => {
    const names = new Map<string, string>();
    for (const line of data.lines)
      if (!names.has(line.agentId)) names.set(line.agentId, line.agentName);
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data.lines]);

  // How many lines each kind would show with the other filters as they are.
  const counts = useMemo(() => {
    const rest = filterUpdates(data.lines, { ...filter, kinds: null });
    const by = new Map<UpdateKind, number>();
    for (const line of rest) by.set(line.kind, (by.get(line.kind) ?? 0) + 1);
    return by;
  }, [data.lines, filter]);

  return (
    <div className="upd-bar" role="search" aria-label="Filter the updates">
      <div className="upd-find">
        <label className="upd-search">
          <Icon icon={Search} />
          <input
            ref={search}
            type="search"
            value={filter.text}
            placeholder="Search updates"
            aria-label="Search updates"
            spellCheck={false}
            onChange={(e) => setFilter({ text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && filter.text !== '') {
                e.preventDefault();
                e.stopPropagation();
                setFilter({ text: '' });
              }
            }}
          />
        </label>
        <Select
          className="upd-select"
          aria-label="Show one agent"
          value={filter.agentId ?? ''}
          onChange={(e) => setFilter({ agentId: e.target.value === '' ? null : e.target.value })}
        >
          <option value="">All agents</option>
          {agents.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        <span className="upd-count" aria-live="polite">
          {filteredOn ? `${shown} of ${total}` : `${total} ${total === 1 ? 'update' : 'updates'}`}
        </span>
        {filteredOn && (
          <button
            type="button"
            className="ghost compact"
            onClick={clearFilter}
            {...tip('Show everything again')}
          >
            <Icon icon={X} />
            Clear
          </button>
        )}
      </div>
      <div className="upd-kinds" role="group" aria-label="Kinds of update">
        {UPDATE_KIND_FILTERS.map(({ id, label }) => {
          const on = filter.kinds?.has(id) ?? false;
          const n = counts.get(id) ?? 0;
          return (
            <button
              key={id}
              type="button"
              className="ghost compact dash-chip upd-kind"
              data-kind={id}
              aria-pressed={on}
              disabled={n === 0 && !on}
              onClick={() => toggleKind(id)}
            >
              {label}
              <span className="dash-chip-count">{n}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
