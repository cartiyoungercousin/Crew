// The heart meter (Crew House C8)

import { Heart } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import type { ComfortMeter as Meter, Hearts as HeartsData } from '../build/comfortView';

export function Hearts({ hearts, label }: { hearts: HeartsData; label: string }) {
  const cells: ('full' | 'half' | 'empty')[] = [
    ...Array.from({ length: hearts.full }, () => 'full' as const),
    ...(hearts.half ? ['half' as const] : []),
    ...Array.from({ length: hearts.empty }, () => 'empty' as const),
  ];
  return (
    <span className="cm-hearts" role="img" aria-label={label}>
      {cells.map((c, i) => (
        <span key={i} className="cm-heart" data-fill={c}>
          <Icon icon={Heart} size={14} />
          {c !== 'empty' && <Icon icon={Heart} size={14} className="cm-heart-fill" />}
        </span>
      ))}
    </span>
  );
}

// The meter as a small block
export function ComfortBlock({ meter, detail }: { meter: Meter; detail?: boolean }) {
  return (
    <div className="cm" {...tip(meter.line, { side: 'top' })}>
      <div className="cm-row">
        <Hearts hearts={meter.homeHearts} label={`Comfort ${meter.home} of 100`} />
        <span className="cm-num">{meter.home}</span>
        <span className="cm-bonus" data-full={meter.bonusPct >= 20}>
          +{meter.bonusPct}% Beans
        </span>
        {detail && meter.delta !== 0 && (
          <span className="cm-delta" data-sign={meter.delta > 0 ? 'up' : 'down'}>
            {meter.delta > 0 ? '+' : '−'}
            {Math.abs(meter.delta)}
          </span>
        )}
      </div>
      {detail && meter.room && (
        <div className="cm-row cm-room">
          <Hearts hearts={meter.room.hearts} label={`Room comfort ${meter.room.comfort}`} />
          <span className="cm-room-text">
            {meter.room.cozy ? 'Cozy: agents like to relax here' : `Room ${meter.room.comfort}`}
          </span>
        </div>
      )}
    </div>
  );
}
