import type { CSSProperties } from 'react';
import { Coffee } from 'lucide-react';
import { rankAt, rankFeatures } from '@shared/home/ranks';
import { Icon, type IconSize } from '../theme/Icon';

interface Props {
  /** Index into RANKS */
  index: number;
  size?: IconSize;
  // A step the user has not reached yet: drawn quiet, in the neutral tone.
  locked?: boolean;
}

export function RankMug({ index, size = 'sm', locked = false }: Props) {
  const rank = rankAt(index);
  const f = rankFeatures(index);
  return (
    <span
      className="rank-mug"
      data-glow={f.glow && !locked}
      data-rim={f.goldRim && !locked}
      data-locked={locked}
      style={{ '--rank-color': rank.color } as CSSProperties}
      aria-hidden="true"
    >
      <Icon icon={Coffee} size={size} />
    </span>
  );
}
