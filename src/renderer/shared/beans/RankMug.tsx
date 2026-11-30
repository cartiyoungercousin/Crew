import type { CSSProperties } from 'react';
import { Coffee } from 'lucide-react';
import { rankAt, rankFeatures } from '@shared/home/ranks';
import { Icon } from '../theme/Icon';

// The emblem's three sizes: the toolbar chip, a ladder step, the Wallet's rank card and the rank-up
// card.
export type EmblemSize = 'sm' | 'md' | 'lg';

const EMBLEM_ICON: Record<EmblemSize, number> = { sm: 13, md: 16, lg: 22 };

interface EmblemProps {
  index: number;
  size?: EmblemSize;
  locked?: boolean;
  // 0 to 1: draw a thin ring around the mug, filled this far toward the next rank (the toolbar
  // chip).
  progress?: number;
}

export function RankEmblem({ index, size = 'md', locked = false, progress }: EmblemProps) {
  const rank = rankAt(index);
  const f = rankFeatures(index);
  const ring = progress !== undefined;
  const filled = ring ? Math.round(Math.max(0, Math.min(1, progress)) * 100) : 0;
  return (
    <span
      className="rank-emblem"
      data-size={size}
      data-ring={ring}
      data-glow={f.glow && !locked}
      data-rim={f.goldRim && !locked}
      data-locked={locked}
      style={{ '--rank-color': rank.color } as CSSProperties}
      aria-hidden="true"
    >
      {ring && (
        <svg className="rank-ring" viewBox="0 0 24 24" focusable="false">
          <circle className="rank-ring-track" cx="12" cy="12" r="10.5" pathLength={100} />
          <circle
            className="rank-ring-arc"
            cx="12"
            cy="12"
            r="10.5"
            pathLength={100}
            strokeDasharray="100 100"
            strokeDashoffset={100 - filled}
            data-empty={filled === 0}
          />
        </svg>
      )}
      <Icon icon={Coffee} size={EMBLEM_ICON[size]} />
    </span>
  );
}
