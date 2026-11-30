import { useEffect } from 'react';
import { signed } from '../../../shared/beans/format';
import { Icon } from '../../../shared/theme/Icon';
import { openScreen } from '../screens/screenState';
import { RankMug } from '../../../shared/beans/RankMug';
import { badgeIcon } from './badges';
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
  return (
    <div className="bt-host" role="status" aria-live="polite">
      <button
        key={item.id}
        type="button"
        className="ghost bt-card"
        data-phase={view.phase}
        onClick={() => {
          toastStore.dismiss();
          if (item.rank !== undefined) openScreen('wallet', { tab: 'ranks' });
          else if (!item.kicker) openScreen('wallet', { tab: 'achievements' });
        }}
      >
        <span className="bt-badge" aria-hidden="true">
          {item.rank !== undefined ? (
            <RankMug index={item.rank} size="md" />
          ) : (
            <Icon icon={Badge} size="md" />
          )}
        </span>
        <span className="bt-text">
          <span className="bt-kicker">{item.kicker ?? 'Achievement'}</span>
          <span className="bt-title">{item.title}</span>
          <span className="bt-desc">{item.description}</span>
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
