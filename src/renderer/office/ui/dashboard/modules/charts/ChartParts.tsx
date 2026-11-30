// Small pieces the charts share: the tooltip, the legend, the proportion meter and the
// screen-reader line

import type { ReactNode } from 'react';
import { meterLayout } from './chartMath';

export type Fill =
  '1' | '2' | '3' | '4' | '5' | 'other' | 'cache' | 'ok' | 'warn' | 'fail' | 'stop' | 'heat';

export interface TipRow {
  label: string;
  value: string;
  fill?: Fill;
}

interface TipProps {
  // the x of the active point inside the chart
  x: number;
  boxWidth: number;
  top: number;
  title: string;
  rows?: readonly TipRow[];
  note?: string | null;
}

export function ChartTip({ x, boxWidth, top, title, rows = [], note }: TipProps) {
  const right = x < boxWidth / 2;
  return (
    <div
      className="vz-tip"
      data-side={right ? 'right' : 'left'}
      style={right ? { left: x + 12, top } : { right: boxWidth - x + 12, top }}
      aria-hidden="true"
    >
      <div className="vz-tip-title">{title}</div>
      {rows.map((r) => (
        <div className="vz-tip-row" key={r.label}>
          {r.fill && <span className={`vz-swatch f-${r.fill}`} />}
          <span className="vz-tip-label">{r.label}</span>
          <span className="vz-tip-value">{r.value}</span>
        </div>
      ))}
      {note && <div className="vz-tip-note">{note}</div>}
    </div>
  );
}

export interface LegendItem {
  label: string;
  fill: Fill;
  value?: string;
  hatch?: boolean;
}

export function ChartLegend({ items }: { items: readonly LegendItem[] }) {
  return (
    <ul className="vz-legend">
      {items.map((i) => (
        <li key={i.label}>
          <span className={`vz-swatch f-${i.fill}`} data-hatch={i.hatch ? 'true' : undefined} />
          <span>{i.label}</span>
          {i.value !== undefined && <span className="vz-legend-value">{i.value}</span>}
        </li>
      ))}
    </ul>
  );
}

export interface MeterSegment {
  key: string;
  label: string;
  value: number;
  fill: Fill;
}

export function Meter({
  segments,
  label,
  empty,
}: {
  segments: readonly MeterSegment[];
  label: string;
  empty?: string;
}) {
  const placed = meterLayout(segments.map((s) => s.value));
  const total = segments.reduce((n, s) => n + s.value, 0);
  return (
    <svg
      className="vz-meter"
      role="img"
      aria-label={total === 0 && empty ? `${label}. ${empty}` : label}
      viewBox="0 0 100 8"
      preserveAspectRatio="none"
      data-empty={total === 0 ? 'true' : undefined}
    >
      {segments.map((s, i) => {
        const p = placed[i];
        return p ? (
          <rect
            key={s.key}
            className={`vz-meter-seg f-${s.fill}`}
            height="8"
            style={{ x: `${p.x}px`, width: `${p.w}px` }}
          >
            <title>{`${s.label}: ${s.value}`}</title>
          </rect>
        ) : null;
      })}
    </svg>
  );
}

export function LiveLine({ children }: { children: ReactNode }) {
  return (
    <div className="mod-sr" aria-live="polite" role="status">
      {children}
    </div>
  );
}
