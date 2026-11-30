import { band, bandIndexAt, labelStride, niceScale, plotOf, yOf, type Margin } from './chartMath';
import { ChartTip, LiveLine, type TipRow } from './ChartParts';
import { useActive, useBox } from './useChart';

export interface HistBin {
  count: number;
  title: string;
}

export interface HistMarker {
  at: number;
  label: string;
}

interface Props {
  bins: readonly HistBin[];
  edges: readonly string[];
  markers: readonly HistMarker[];
  label: string;
  height?: number;
  emptyText?: string;
}

const MARGIN: Margin = { top: 16, right: 10, bottom: 22, left: 30 };

export function Histogram({
  bins,
  edges,
  markers,
  label,
  height: minHeight = 168,
  emptyText,
}: Props) {
  const [ref, width, height] = useBox(minHeight);
  const active = useActive(bins.length);
  const n = bins.length;
  const plot = plotOf({ width, height }, MARGIN);
  const total = bins.reduce((a, b) => a + b.count, 0);
  const max = bins.reduce((m, b) => Math.max(m, b.count), 0);
  const scale = niceScale(max, 3, true);
  const slot = n > 0 ? plot.w / n : 0;
  const stride = labelStride(n - 1, plot.w, 30);
  const shown = active.index !== null ? bins[active.index] : undefined;
  const rows: TipRow[] = shown
    ? [
        { label: 'Turns', value: String(shown.count), fill: '1' },
        { label: 'Share', value: total > 0 ? `${Math.round((shown.count / total) * 100)}%` : '—' },
      ]
    : [];

  return (
    <div
      className="vz"
      ref={ref}
      style={{ minHeight }}
      role="group"
      aria-label={label}
      data-empty={total === 0 ? 'true' : undefined}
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
                  {t}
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
            {bins.map((b, i) => {
              if (b.count <= 0) return null;
              const geo = band(i, n, plot.w, 0.12, 60);
              const y = yOf(b.count, scale.max, plot.h);
              return (
                <rect
                  key={i}
                  className="vz-bar f-1"
                  x={plot.x + geo.x}
                  width={geo.w}
                  style={{ y: plot.y + y, height: plot.h - y }}
                  rx={Math.min(2, geo.w / 4)}
                />
              );
            })}
          </g>
          {edges.map((text, i) =>
            i % stride === 0 ? (
              <text
                key={i}
                className="vz-tick"
                x={plot.x + slot * (i + 1)}
                y={plot.y + plot.h + 15}
                textAnchor="middle"
              >
                {text}
              </text>
            ) : null,
          )}
          {total > 0 &&
            markers.map((m, k) => {
              const x = plot.x + slot * Math.min(n, Math.max(0, m.at));
              const left = k === 0;
              return (
                <g key={m.label}>
                  <line className="vz-marker" x1={x} x2={x} y1={plot.y - 4} y2={plot.y + plot.h} />
                  <text
                    className="vz-marker-label"
                    x={x + (left ? -4 : 4)}
                    y={plot.y - 6}
                    textAnchor={left ? 'end' : 'start'}
                  >
                    {m.label}
                  </text>
                </g>
              );
            })}
        </svg>
      )}
      {total === 0 && emptyText && width > 0 && <div className="vz-empty">{emptyText}</div>}
      {shown && (
        <ChartTip
          x={plot.x + band(active.index!, n, plot.w).cx}
          boxWidth={width}
          top={MARGIN.top}
          title={shown.title}
          rows={rows}
        />
      )}
      <LiveLine>
        {shown ? `${shown.title}: ${shown.count} ${shown.count === 1 ? 'turn' : 'turns'}` : ''}
      </LiveLine>
    </div>
  );
}
