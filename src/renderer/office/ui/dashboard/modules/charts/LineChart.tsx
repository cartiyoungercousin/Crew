// Lines and areas over time: the median and the slowest-tenth of turn lengths per day

import {
  areaPath,
  band,
  bandIndexAt,
  labelStride,
  linePath,
  niceScale,
  plotOf,
  yOf,
  type Margin,
} from './chartMath';
import { ChartTip, LiveLine, type Fill, type TipRow } from './ChartParts';
import { useActive, useBox } from './useChart';

export interface LineSeries {
  key: string;
  label: string;
  fill: Fill;
  values: readonly (number | null)[];
  area?: boolean;
}

export interface LineCategory {
  label: string;
  title: string;
  future?: boolean;
}

interface Props {
  categories: readonly LineCategory[];
  series: readonly LineSeries[];
  label: string;
  height?: number;
  yFormat?: (n: number) => string;
  valueFormat?: (n: number) => string;
  minLabelPx?: number;
  emptyText?: string;
}

const MARGIN: Margin = { top: 10, right: 12, bottom: 22, left: 36 };

export function LineChart({
  categories,
  series,
  label,
  height: minHeight = 168,
  yFormat = String,
  valueFormat = String,
  minLabelPx = 26,
  emptyText,
}: Props) {
  const [ref, width, height] = useBox(minHeight);
  const active = useActive(categories.length);
  const n = categories.length;
  const plot = plotOf({ width, height }, MARGIN);
  let dataMax = 0;
  let any = false;
  for (const s of series)
    for (const v of s.values)
      if (v !== null) {
        any = true;
        dataMax = Math.max(dataMax, v);
      }
  const scale = niceScale(dataMax, 4, false);
  const xs = categories.map((_, i) => plot.x + band(i, n, plot.w).cx);
  const stride = labelStride(n, plot.w, minLabelPx);
  const shown = active.index !== null ? categories[active.index] : undefined;
  const rows: TipRow[] = shown
    ? series
        .map((s) => ({ s, v: s.values[active.index!] ?? null }))
        .map((r) => ({
          label: r.s.label,
          value: r.v === null ? '—' : valueFormat(r.v),
          fill: r.s.fill,
        }))
    : [];

  return (
    <div
      className="vz"
      ref={ref}
      style={{ minHeight }}
      role="group"
      aria-label={label}
      data-empty={!any ? 'true' : undefined}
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
            <line
              className="vz-guide"
              x1={xs[active.index]}
              x2={xs[active.index]}
              y1={plot.y}
              y2={plot.y + plot.h}
            />
          )}
          {series.map((s) => {
            const ys = s.values.map((v) =>
              v === null ? null : plot.y + yOf(v, scale.max, plot.h),
            );
            return (
              <g key={s.key}>
                {s.area && (
                  <path className={`vz-area f-${s.fill}`} d={areaPath(xs, ys, plot.y + plot.h)} />
                )}
                <path className={`vz-line s-${s.fill}`} d={linePath(xs, ys)} />
                {ys.map((y, i) =>
                  y === null ? null : (
                    <circle
                      key={i}
                      className={`vz-dot f-${s.fill}`}
                      cx={xs[i]}
                      cy={y}
                      r={active.index === i ? 4 : n <= 14 ? 2.5 : 0}
                    />
                  ),
                )}
              </g>
            );
          })}
          {categories.map((c, i) =>
            i % stride === 0 ? (
              <text
                key={i}
                className="vz-tick"
                x={xs[i]}
                y={plot.y + plot.h + 15}
                textAnchor="middle"
              >
                {c.label}
              </text>
            ) : null,
          )}
        </svg>
      )}
      {!any && emptyText && width > 0 && <div className="vz-empty">{emptyText}</div>}
      {shown && active.index !== null && (
        <ChartTip
          x={xs[active.index]!}
          boxWidth={width}
          top={MARGIN.top}
          title={shown.title}
          rows={rows}
        />
      )}
      <LiveLine>
        {shown ? `${shown.title}: ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}` : ''}
      </LiveLine>
    </div>
  );
}
