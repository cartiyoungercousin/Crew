import type { CSSProperties } from 'react';
import { Award, CloudRain } from 'lucide-react';
import type { RunEnding } from '@shared/workflowAlarm';
import { Icon } from '../../shared/theme/Icon';

const spread = (i: number, salt: number): number => {
  const x = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

const PIECES = 46;

export function BoardConfetti() {
  return (
    <div className="wfb-confetti" aria-hidden="true">
      {Array.from({ length: PIECES }).map((_, i) => (
        <span
          key={i}
          className="wfb-bit"
          data-c={i % 8}
          style={
            {
              left: `${spread(i, 1) * 100}%`,
              ['--drift' as string]: `${(spread(i, 2) - 0.5) * 220}px`,
              ['--spin' as string]: `${(spread(i, 3) - 0.5) * 900}deg`,
              ['--late' as string]: `${spread(i, 4) * 0.5}s`,
              ['--fall' as string]: `${60 + spread(i, 5) * 40}vh`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

export function RunEndingMark({ ending, celebrate }: { ending: RunEnding; celebrate: boolean }) {
  if (ending === 'done') {
    return (
      <>
        <div className="wfb-gold" role="img" aria-label="This run finished">
          <Icon icon={Award} size="lg" />
          <span>Done</span>
        </div>
        {celebrate && <BoardConfetti />}
      </>
    );
  }
  return (
    <div className="wfb-cloud" role="img" aria-label="This run did not finish">
      <Icon icon={CloudRain} size="lg" />
      <span>Didn’t finish</span>
    </div>
  );
}
