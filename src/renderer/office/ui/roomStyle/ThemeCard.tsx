import { Lock } from 'lucide-react';
import type { RoomTheme } from '@shared/roomStyle/themes';
import { themeMiniature, type MiniShape } from './themeMiniature';
import { Icon } from '../../../shared/theme/Icon';

function Miniature({ theme }: { theme: RoomTheme }) {
  const shapes = themeMiniature(theme);
  return (
    <svg className="rs-theme-art" viewBox="0 0 120 80" aria-hidden="true" focusable="false">
      {shapes.map((s: MiniShape, i) => {
        switch (s.t) {
          case 'poly':
            return (
              <polygon
                key={i}
                points={s.points}
                fill={s.fill}
                stroke={s.stroke}
                strokeWidth={s.stroke ? 0.6 : undefined}
                opacity={s.opacity}
              />
            );
          case 'ellipse':
            return (
              <ellipse
                key={i}
                cx={s.cx}
                cy={s.cy}
                rx={s.rx}
                ry={s.ry}
                fill={s.fill}
                opacity={s.opacity}
              />
            );
          case 'line':
            return (
              <line
                key={i}
                x1={s.x1}
                y1={s.y1}
                x2={s.x2}
                y2={s.y2}
                stroke={s.stroke}
                strokeWidth={s.width}
                opacity={s.opacity}
              />
            );
          case 'dot':
            return <circle key={i} cx={s.cx} cy={s.cy} r={s.r} fill={s.fill} opacity={s.opacity} />;
        }
      })}
    </svg>
  );
}

export function ThemeCard({
  theme,
  shown,
  locked,
  onPick,
}: {
  theme: RoomTheme;
  shown: boolean;
  locked: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      className="ghost rs-theme"
      aria-checked={shown}
      aria-disabled={locked}
      disabled={locked}
      data-testid={`theme-${theme.id}`}
      data-locked={locked}
      title={theme.line}
      onClick={onPick}
    >
      <Miniature theme={theme} />
      <span className="rs-theme-name">{theme.name}</span>
      {locked ? (
        <span className="rs-theme-note">
          <Icon icon={Lock} /> Opens at Level {theme.level}
        </span>
      ) : (
        theme.line && <span className="rs-theme-note">{theme.line}</span>
      )}
    </button>
  );
}
