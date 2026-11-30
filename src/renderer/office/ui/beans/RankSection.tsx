import { useEffect, useRef, type CSSProperties } from 'react';
import { Check, ChevronRight, Sparkles } from 'lucide-react';
import {
  RANKS,
  nextUnlockText,
  perkPhrase,
  rankStepLabel,
  type RankProgress,
} from '@shared/home/ranks';
import { formatBeans } from '../../../shared/beans/format';
import { RankEmblem } from '../../../shared/beans/RankMug';
import { Icon } from '../../../shared/theme/Icon';

const pct = (fraction: number) => Math.round(Math.max(0, Math.min(1, fraction)) * 100);

export function RankPips({ index, pop = false }: { index: number; pop?: boolean }) {
  return (
    <span className="rk-pips" aria-hidden="true" data-pop={pop}>
      {RANKS.map((r, i) => (
        <span
          key={r.id}
          className="rk-pip"
          data-reached={i <= index}
          data-here={i === index}
          style={{ '--rank-color': r.color } as CSSProperties}
        />
      ))}
    </span>
  );
}

export function RankSummary({
  progress,
  onOpenLadder,
}: {
  progress: RankProgress;
  onOpenLadder?: () => void;
}) {
  const { rank, next, toGo, fraction, lifetime, index } = progress;
  const percent = pct(fraction);
  const unlock = nextUnlockText(progress);
  return (
    <section
      className="rk-summary"
      aria-label={`Rank: ${rank.name}, ${rankStepLabel(index).toLowerCase()}`}
      style={{ '--rank-color': rank.color } as CSSProperties}
    >
      <div className="rk-line">
        <RankEmblem index={index} size="lg" />
        <span className="rk-id">
          <span className="rk-step">{rankStepLabel(index)}</span>
          <span className="rk-name">{rank.name}</span>
        </span>
        <RankPips index={index} />
      </div>
      <div
        className="rk-bar"
        role="progressbar"
        aria-label={next ? `Progress to ${next.name}` : 'Top rank'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={next ? `${formatBeans(toGo)} Beans to ${next.name}` : 'Top of the ladder'}
      >
        <span className="rk-fill" style={{ width: `${percent}%` }} />
      </div>
      <div className="rk-nums">
        <span className="rk-earned">
          {next
            ? `${formatBeans(lifetime - rank.threshold)} of ${formatBeans(next.threshold - rank.threshold)} Beans`
            : `${formatBeans(lifetime)} Beans earned`}
        </span>
        <span className="rk-togo">
          {next ? `${formatBeans(toGo)} Beans to ${next.name}` : 'Top of the ladder'}
        </span>
      </div>
      <div className="rk-foot">
        <p className="rk-unlock">
          <Icon icon={Sparkles} />
          <span>{unlock ?? 'Every rank and every perk is yours.'}</span>
        </p>
        {onOpenLadder && (
          <button type="button" className="ghost compact rk-more" onClick={onOpenLadder}>
            All ranks
            <Icon icon={ChevronRight} />
          </button>
        )}
      </div>
    </section>
  );
}

export function RankLadder({ progress }: { progress: RankProgress }) {
  const here = useRef<HTMLLIElement>(null);

  // a high rank sits low on the list
  useEffect(() => {
    const row = here.current;
    const body = row?.closest('.wp-body');
    if (!row || !(body instanceof HTMLElement)) return;
    const top = row.offsetTop - body.offsetTop;
    const next = row.nextElementSibling instanceof HTMLElement ? row.nextElementSibling : row;
    if (next.offsetTop - body.offsetTop + next.offsetHeight > body.scrollTop + body.clientHeight)
      body.scrollTop = Math.max(0, top - body.clientHeight / 3);
  }, []);

  return (
    <div className="rk-ladder-wrap">
      <p className="rk-intro">
        Every Bean you earn counts toward your next rank. Each rank adds one small touch to how Crew
        looks.
      </p>
      <ol className="rk-ladder" aria-label="Ranks">
        {RANKS.map((r, i) => {
          const reached = i <= progress.index;
          const isHere = i === progress.index;
          const isNext = i === progress.index + 1;
          return (
            <li
              key={r.id}
              ref={isHere ? here : undefined}
              className="rk-row"
              data-reached={reached}
              data-here={isHere}
              data-next={isNext}
              aria-current={isHere ? 'step' : undefined}
              style={
                {
                  '--rank-color': r.color,
                  '--rk-i': i,
                  '--rk-step': isHere ? progress.fraction : reached ? 1 : 0,
                } as CSSProperties
              }
            >
              <span className="rk-node">
                <RankEmblem index={i} size="md" locked={!reached} />
                {reached && (
                  <span className="rk-tick">
                    <Icon icon={Check} size={10} stroke={3} />
                  </span>
                )}
              </span>
              <span className="rk-text">
                <span className="rk-row-name">
                  {r.name}
                  {isHere && <span className="rk-here">You are here</span>}
                </span>
                <span className="rk-perk">
                  {reached ? `Unlocked: ${perkPhrase(r)}` : `Unlocks ${perkPhrase(r)}`}
                </span>
                {isNext && (
                  <span className="rk-mini">
                    <span className="rk-mini-bar">
                      <span style={{ width: `${pct(progress.fraction)}%` }} />
                    </span>
                    <span className="rk-mini-text">{formatBeans(progress.toGo)} to go</span>
                  </span>
                )}
              </span>
              <span className="rk-side">
                {i === 0 ? 'Start' : `${formatBeans(r.threshold)} Beans`}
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
