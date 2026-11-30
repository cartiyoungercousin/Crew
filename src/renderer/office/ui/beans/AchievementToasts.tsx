import { useEffect, type CSSProperties } from 'react';
import { RANKS, rankAt } from '@shared/home/ranks';
import { signed } from '../../../shared/beans/format';
import { Icon } from '../../../shared/theme/Icon';
import { openScreen } from '../screens/screenState';
import { RankEmblem } from '../../../shared/beans/RankMug';
import { badgeIcon } from './badges';
import { RankPips } from './RankSection';
import { toastStore, useToast } from './toastStore';

export function AchievementToasts() {
  useEffect(() => {
    toastStore.start();
  }, []);
  const view = useToast();
  const item = view.item;
  // The live region stays in the page while it is empty
  if (!item || view.phase === null)
    return <div className="bt-host" role="status" aria-live="polite" />;
  const Badge = badgeIcon(item.icon);
  const rank = item.rank;
  const isRank = rank !== undefined;
  return (
    <div className="bt-host" role="status" aria-live="polite">
      <button
        key={item.id}
        type="button"
        className="ghost bt-card"
        data-phase={view.phase}
        data-kind={isRank ? 'rank' : undefined}
        data-celebrate={isRank && item.rankUp === true}
        style={isRank ? ({ '--rank-color': rankAt(rank).color } as CSSProperties) : undefined}
        onClick={() => {
          toastStore.dismiss();
          if (isRank) openScreen('wallet', { tab: 'ranks' });
          else if (!item.kicker) openScreen('wallet', { tab: 'achievements' });
        }}
      >
        {isRank ? (
          <span className="bt-medal" aria-hidden="true">
            <RankEmblem index={rank} size="lg" />
            {item.rankUp && (
              <>
                <span className="bt-medal-ring" />
                <span className="bt-medal-ring" data-late="true" />
              </>
            )}
          </span>
        ) : (
          <span className="bt-badge" aria-hidden="true">
            <Icon icon={Badge} size="md" />
          </span>
        )}
        <span className="bt-text">
          <span className="bt-kicker">
            {item.kicker ?? 'Achievement'}
            {isRank && (
              <span className="bt-step">
                {' '}
                · {rank + 1} of {RANKS.length}
              </span>
            )}
          </span>
          <span className="bt-title">{item.title}</span>
          <span className="bt-desc">{item.description}</span>
          {isRank && <RankPips index={rank} pop={item.rankUp === true} />}
        </span>
        {item.reward > 0 && (
          <span className="bt-reward">
            {signed(item.reward)}
            <span className="bt-unit">Beans</span>
          </span>
        )}
      </button>
    </div>
  );
}
