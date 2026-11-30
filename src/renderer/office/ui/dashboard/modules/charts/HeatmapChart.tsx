// The activity heatmap: day of the week by hour of the day, one cell per hour

import { heatLevel, plotOf, type Margin } from './chartMath';
import { ChartTip, LiveLine, type TipRow } from './ChartParts';
import { useActive, useBox } from './useChart';

interface Props {
  // cells[row][hour].
  cells: readonly (readonly number[])[];
  rows: readonly string[];
  max: number;
  /** The tooltip's heading for a cell ("Tue, 14:00 to 15:00") */
  title: (row: number, hour: number) => string;
  label: string;
  height?: number;
}

const MARGIN: Margin = { top: 4, right: 4, bottom: 20, left: 30 };
const HOURS = 24;
const GAP = 2;

export function HeatmapChart({ cells, rows, max, title, label, height: minHeight = 150 }: Props) {
  const [ref, width, height] = useBox(minHeight);
  const count = rows.length * HOURS;
  const active = useActive(count);
  const plot = plotOf({ width, height }, MARGIN);
  const cw = plot.w / HOURS;
  const ch = plot.h / Math.max(1, rows.length);
  const pos = (row: number, hour: number) => ({ x: plot.x + hour * cw, y: plot.y + row * ch });
  const index = active.index;
  const row = index !== null ? Math.floor(index / HOURS) : 0;
  const hour = index !== null ? index % HOURS : 0;
  const value = index !== null ? (cells[row]?.[hour] ?? 0) : 0;
  const tipRows: TipRow[] = [{ label: 'Turns started', value: String(value), fill: 'heat' }];

  return (
    <div
      className="vz"
      ref={ref}
      style={{ minHeight }}
      role="group"
      aria-label={label}
      data-empty={max === 0 ? 'true' : undefined}
      {...active.keys}
      onKeyDown={(e) => {
        // the grid has two directions: Up and Down move a day, Left and Right an hour
        if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && index !== null) {
          e.preventDefault();
          const next = index + (e.key === 'ArrowDown' ? HOURS : -HOURS);
          if (next >= 0 && next < count) active.set(next);
          return;
        }
        active.keys.onKeyDown(e);
      }}
    >
      {width > 0 && (
        <svg
          className="vz-svg"
          width={width}
          height={height}
          aria-hidden="true"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const px = e.clientX - box.left - plot.x;
            const py = e.clientY - box.top - plot.y;
            if (px < 0 || py < 0 || px >= plot.w || py >= plot.h) return active.set(null);
            active.set(Math.floor(py / ch) * HOURS + Math.floor(px / cw));
          }}
          onPointerLeave={() => active.set(null)}
        >
          {rows.map((name, r) => (
            <text
              key={name}
              className="vz-tick"
              x={plot.x - 6}
              y={pos(r, 0).y + ch / 2 + 3.5}
              textAnchor="end"
            >
              {name}
            </text>
          ))}
          {rows.map((_, r) =>
            Array.from({ length: HOURS }, (_h, h) => {
              const v = cells[r]?.[h] ?? 0;
              const p = pos(r, h);
              const on = index === r * HOURS + h;
              return (
                <rect
                  key={`${r}:${h}`}
                  className={v > 0 ? 'vz-cell f-heat' : 'vz-cell vz-cell-empty'}
                  data-on={on ? 'true' : undefined}
                  x={p.x + GAP / 2}
                  y={p.y + GAP / 2}
                  width={Math.max(1, cw - GAP)}
                  height={Math.max(1, ch - GAP)}
                  rx={2}
                  style={v > 0 ? { fillOpacity: heatLevel(v, max) } : undefined}
                />
              );
            }),
          )}
          {Array.from({ length: HOURS }, (_, h) =>
            h % 3 === 0 ? (
              <text
                key={h}
                className="vz-tick"
                x={plot.x + h * cw + cw / 2}
                y={plot.y + plot.h + 14}
                textAnchor="middle"
              >
                {String(h).padStart(2, '0')}
              </text>
            ) : null,
          )}
        </svg>
      )}
      {index !== null && (
        <ChartTip
          x={plot.x + hour * cw + cw / 2}
          boxWidth={width}
          top={Math.max(0, pos(row, 0).y - 4)}
          title={title(row, hour)}
          rows={tipRows}
        />
      )}
      <LiveLine>
        {index !== null
          ? `${title(row, hour)}: ${value} ${value === 1 ? 'turn' : 'turns'} started`
          : ''}
      </LiveLine>
    </div>
  );
}
