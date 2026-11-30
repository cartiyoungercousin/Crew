// A sparkline: the shape of a few numbers in a small box, for the overview tiles and the project
// cards.

import { areaPath, linePath, sparkPoints } from './chartMath';
import type { Fill } from './ChartParts';

interface Props {
  values: readonly (number | null)[];
  // what it shows, for a screen reader ("Turns per day, last 14 days: 3, 5, 8 ...").
  label: string;
  fill?: Fill;
  width?: number;
  height?: number;
}

export function Sparkline({ values, label, fill = '1', width = 96, height = 28 }: Props) {
  const { xs, ys } = sparkPoints(values, width, height, 3);
  const last = ys.length > 0 ? ys[ys.length - 1] : null;
  const lastX = xs.length > 0 ? xs[xs.length - 1]! : 0;
  // all zeros (or nothing) is a flat line: say so with the baseline, not with a filled shape
  const any = values.some((v) => v !== null && v !== 0);
  return (
    <svg
      className="vz-spark"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
    >
      {any ? (
        <>
          <path className={`vz-area f-${fill}`} d={areaPath(xs, ys, height - 1)} />
          <path className={`vz-line s-${fill}`} d={linePath(xs, ys)} />
          {last !== null && last !== undefined && (
            <circle className={`vz-dot f-${fill}`} cx={lastX} cy={last} r={2.5} />
          )}
        </>
      ) : (
        <line className="vz-base" x1={3} x2={width - 3} y1={height - 3} y2={height - 3} />
      )}
    </svg>
  );
}
