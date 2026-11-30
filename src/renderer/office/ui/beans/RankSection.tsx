import { Check } from 'lucide-react';
import { RANKS, type RankProgress } from '@shared/home/ranks';
import { formatBeans } from '../../../shared/beans/format';
import { RankMug } from '../../../shared/beans/RankMug';
import { Icon } from '../../../shared/theme/Icon';

export function RankSummary({ progress }: { progress: RankProgress }) {
  const { rank, next, toGo, fraction } = progress;
  const percent = Math.round(fraction * 100);
  return (
    <div className="rk-summary" aria-label={`Rank: ${rank.name}`}>
      <div className="rk-line">
        <RankMug index={progress.index} size="md" />
        <span className="rk-name">{rank.name}</span>
        <span className="rk-togo">
          {next ? `${formatBeans(toGo)} Beans to ${next.name}` : 'Top of the ladder'}
        </span>
      </div>
      <div
        className="rk-bar"
        role="progressbar"
        aria-label={next ? `Progress to ${next.name}` : 'Top rank'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span className="rk-fill" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function RankLadder({ progress }: { progress: RankProgress }) {
  return (
    <div className="rk-ladder-wrap">
      <ol className="rk-ladder" aria-label="Ranks">
        {RANKS.map((r, i) => {
          const reached = i <= progress.index;
          const here = i === progress.index;
          return (
            <li
              key={r.id}
              className="rk-row"
              data-reached={reached}
              data-here={here}
              aria-current={here ? 'step' : undefined}
            >
              <RankMug index={i} size="md" locked={!reached} />
              <span className="rk-text">
                <span className="rk-row-name">
                  {r.name}
                  {here && <span className="rk-here">You are here</span>}
                </span>
                <span className="rk-perk">{r.perk}</span>
              </span>
              <span className="rk-side">
                {reached ? (
                  <Icon icon={Check} />
                ) : (
                  <span className="rk-need">{formatBeans(r.threshold)}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="rk-note">
        Your rank follows the Beans you have earned in all, {formatBeans(progress.lifetime)} so far.
        Spending Beans on a room never lowers it.
      </p>
    </div>
  );
}
