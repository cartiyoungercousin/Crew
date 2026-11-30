// Bars, plain or stacked

import { useId } from 'react';
import {
  band,
  bandIndexAt,
  labelStride,
  niceScale,
  plotOf,
  stackRects,
  yOf,
  type Margin,
} from './chartMath';
import { ChartTip, LiveLine, type Fill, type TipRow } from './ChartParts';
import { useActive, useBox } from './useChart';

export interface BarSeries {
  key: string;
  label: string;
  fill: Fill;
  hatch?: boolean;
}

export interface BarCategory {
  label: string;
  title: string;
  values: readonly number[];
  future?: boolean;
  // A line under the numbers in the tooltip ("3 of 4 turns reported tokens").
  note?: string | null;
}

interface Props {
  categories: readonly BarCategory[];
  series: readonly BarSeries[];
  label: string;
  height?: number;
  /** Counts: the axis only ever steps by whole numbers */
  integer?: boolean;
  yFormat?: (n: number) => string;
  /** A value in the tooltip as text */
  valueFormat?: (n: number) => string;
  minLabelPx?: number;
  // said inside the plot when nothing is charted.
  emptyText?: string;
}

const MARGIN: Margin = { top: 8, right: 8, bottom: 22, left: 36 };

export function BarChart({
  categories,
  series,
  label,
  height: minHeight = 168,
  integer = false,
  yFormat = String,
  valueFormat = String,
  minLabelPx = 26,
  emptyText,
}: Props) {
  const [ref, width, height] = useBox(minHeight);
  const active = useActive(categories.length);
  const hatchId = useId();
  const n = categories.length;
  const plot = plotOf({ width, height }, MARGIN);
  const totals = categories.map((c) => c.values.reduce((a, b) => a + Math.max(0, b), 0));
  const dataMax = totals.reduce((m, t) => Math.max(m, t), 0);
  const scale = niceScale(dataMax, 4, integer);
  const stride = labelStride(n, plot.w, minLabelPx);
  const slot = n > 0 ? plot.w / n : 0;
  const shown = active.index !== null ? categories[active.index] : undefined;
  const shownX = active.index !== null ? plot.x + band(active.index, n, plot.w).cx : 0;

  const tipRows: TipRow[] = shown
    ? [
        ...series
          .map((s, i) => ({ s, v: shown.values[i] ?? 0 }))
          .filter((r) => r.v > 0)
          .reverse()
          .map((r) => ({ label: r.s.label, value: valueFormat(r.v), fill: r.s.fill })),
      ]
    : [];
  if (shown && tipRows.length > 1) {
    tipRows.push({ label: 'Total', value: valueFormat(totals[active.index!]!) });
  }
  if (shown && tipRows.length === 0) tipRows.push({ label: 'None', value: valueFormat(0) });

  return (
    <div
      className="vz"
      ref={ref}
      style={{ minHeight }}
      role="group"
      aria-label={label}
      data-empty={dataMax === 0 ? 'true' : undefined}
      {...active.keys}
    >
      {width > 0 && (
        <svg
          className="vz-svg"
          width={width}
          height={height}
          aria-hidden="true"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            active.set(bandIndexAt(e.clientX - box.left - plot.x, n, plot.w));
          }}
          onPointerLeave={() => active.set(null)}
        >
          <defs>
            <pattern
              id={hatchId}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="2" height="6" className="vz-hatch" />
            </pattern>
          </defs>
          {scale.ticks.map((t) => {
            const y = plot.y + yOf(t, scale.max, plot.h);
            return (
              <g key={t}>
                <line
                  className={t === 0 ? 'vz-base' : 'vz-grid'}
                  x1={plot.x}
                  x2={plot.x + plot.w}
                  y1={y}
                  y2={y}
                />
                <text className="vz-tick" x={plot.x - 8} y={y + 3.5} textAnchor="end">
                  {yFormat(t)}
                </text>
              </g>
            );
          })}
          {active.index !== null && (
            <rect
              className="vz-hover"
              x={plot.x + slot * active.index}
              y={plot.y}
              width={slot}
              height={plot.h}
            />
          )}
          <g className="vz-bars">
            {categories.map((c, i) => {
              const b = band(i, n, plot.w);
              const rects = c.future ? [] : stackRects(c.values, scale.max, plot.h);
              return (
                <g key={i} transform={`translate(${plot.x + b.x} ${plot.y})`}>
                  {rects.map((r, k) => {
                    const s = series[k];
                    if (!s || r.h <= 0) return null;
                    return (
                      <g key={s.key}>
                        <rect
                          className={`vz-bar f-${s.fill}`}
                          x={0}
                          width={b.w}
                          style={{ y: r.y, height: r.h }}
                          rx={Math.min(2, b.w / 4)}
                        />
                        {s.hatch && (
                          <rect
                            className="vz-bar-hatch"
                            x={0}
                            width={b.w}
                            style={{ y: r.y, height: r.h }}
                            rx={Math.min(2, b.w / 4)}
                            fill={`url(#${hatchId})`}
                          />
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </g>
          {categories.map((c, i) =>
            i % stride === 0 ? (
              <text
                key={i}
                className="vz-tick"
                data-future={c.future ? 'true' : undefined}
                x={plot.x + band(i, n, plot.w).cx}
                y={plot.y + plot.h + 15}
                textAnchor="middle"
              >
                {c.label}
              </text>
            ) : null,
          )}
        </svg>
      )}
      {dataMax === 0 && emptyText && width > 0 && <div className="vz-empty">{emptyText}</div>}
      {shown && (
        <ChartTip
          x={shownX}
          boxWidth={width}
          top={MARGIN.top}
          title={shown.title}
          rows={tipRows}
          note={shown.note}
        />
      )}
      <LiveLine>
        {shown ? `${shown.title}: ${tipRows.map((r) => `${r.label} ${r.value}`).join(', ')}` : ''}
      </LiveLine>
    </div>
  );
}
