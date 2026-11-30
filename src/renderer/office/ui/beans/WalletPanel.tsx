import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Bean, Coffee, Sparkles, X } from 'lucide-react';
import type { AchievementView } from '@shared/home/ipc';
import { agentStore } from '../../../shared/agentStore';
import { beansStore, localToday, useBeans } from '../../../shared/beans/beansStore';
import { formatBeans, signed } from '../../../shared/beans/format';
import { howBeansWork } from '../../../shared/beans/howBeansWork';
import {
  clockTime,
  earnedOn,
  formatReceipt,
  groupReceipts,
  receiptTerms,
  receiptText,
  shortDate,
  streakInfo,
  streakText,
  upkeepSentence,
  type Receipt,
} from '../../../shared/beans/receipts';
import { progressFraction, progressText } from '../../../shared/beans/progress';
import { RollingCount } from '../../../shared/beans/RollingCount';
import { useRank } from '../../../shared/beans/useRank';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgents } from '../../../shared/useAgents';
import { isTopModal, pushModal } from '../modalStack';
import { Presence } from '../Presence';
import { closeScreen, useScreen } from '../screens/screenState';
import { openWrapped } from '../wrapped/wrappedState';
import { badgeIcon } from './badges';
import { RankLadder, RankSummary } from './RankSection';
import { BackLink } from '../nav/BackLink';

type TabId = 'receipts' | 'achievements' | 'ranks' | 'how';

const TABS: readonly { id: TabId; label: string }[] = [
  { id: 'receipts', label: 'Receipts' },
  { id: 'achievements', label: 'Achievements' },
  { id: 'ranks', label: 'Ranks' },
  { id: 'how', label: 'How Beans work' },
];

const asTab = (value: string | null): TabId =>
  value === 'achievements' || value === 'ranks' || value === 'how' ? value : 'receipts';

export function WalletPanel() {
  const screen = useScreen();
  const open = screen.open === 'wallet';
  return (
    <Presence show={open} exit="--dur-base" panel>
      {open && <PanelBody key={screen.openCount} initialTab={asTab(screen.tab)} />}
    </Presence>
  );
}

function PanelBody({ initialTab }: { initialTab: TabId }) {
  const state = useBeans();
  const rank = useRank();
  const agents = useAgents();
  const [tab, setTab] = useState<TabId>(initialTab);
  const today = localToday();

  useEffect(() => {
    void beansStore.refreshUpkeep();
    // A dialog opened from here (Wrapped) is the newer layer: its Escape closes it, not the Wallet
    // under it too.
    const layer = Symbol('wallet');
    const leave = pushModal(layer);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && isTopModal(layer)) closeScreen();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      leave();
    };
  }, []);

  const beans = state.ready ? state.wallet.beans : null;
  const stars = state.wallet.stars;
  const earned = earnedOn(state.ledger, today);
  const streak = streakInfo(state.ledger, today);
  const streakLine = streakText(streak);
  const upkeep = upkeepSentence(state.upkeep, today);

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next =
      e.key === 'ArrowRight'
        ? (i + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (i + TABS.length - 1) % TABS.length
          : -1;
    if (next < 0) return;
    e.preventDefault();
    setTab(TABS[next]!.id);
    (e.currentTarget.querySelectorAll('[role="tab"]')[next] as HTMLElement | undefined)?.focus();
  };

  return (
    <aside className="wp-panel" aria-label="Wallet">
      <header className="wp-head">
        <BackLink panel />
        <h2 className="wp-title">Wallet</h2>
        <button
          type="button"
          className="ghost compact wrapped-open"
          onClick={openWrapped}
          {...tip('A picture of your work to save and post', { side: 'bottom' })}
        >
          <Icon icon={Sparkles} />
          Wrapped
        </button>
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={closeScreen}
          aria-label="Close wallet"
          {...tip('Close')}
        >
          <Icon icon={X} />
        </button>
      </header>

      <section className="wp-balance" aria-label="Balance">
        <div
          className="wp-count"
          role="status"
          aria-label={beans === null ? 'Beans' : `${formatBeans(beans)} Beans`}
        >
          <Icon icon={Bean} size="lg" className="wp-bean" />
          <RollingCount value={beans} className="wp-number" />
          <span className="wp-unit">Beans</span>
        </div>
        <p className="wp-today">
          {earned > 0 ? `${signed(earned)} today` : 'Nothing earned yet today'}
        </p>
        {stars > 0 && <p className="wp-today">{formatBeans(stars)} Stars</p>}
        {streakLine && <p className="wp-streak">{streakLine}</p>}
        {rank && <RankSummary progress={rank} />}
        {upkeep && (
          <p
            className="wp-upkeep"
            {...tip(
              'Just a number to look at. Tokens never cost Beans, and only big round totals earn a one-time thank-you.',
              {
                side: 'bottom',
              },
            )}
          >
            <Icon icon={Coffee} />
            {upkeep}
          </p>
        )}
      </section>

      <div className="wp-tabs" role="tablist" aria-label="Wallet sections" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`wp-tab-${t.id}`}
            aria-controls="wp-tabpanel"
            className="ghost wp-tab"
            aria-selected={tab === t.id}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="wp-body" role="tabpanel" id="wp-tabpanel" aria-labelledby={`wp-tab-${tab}`}>
        {tab === 'receipts' && <Receipts today={today} agentsKey={agents.length} />}
        {tab === 'achievements' && <Achievements list={state.achievements} />}
        {tab === 'ranks' && rank && <RankLadder progress={rank} />}
        {tab === 'how' && <HowItWorks />}
      </div>
    </aside>
  );
}

function agentName(id: string): string | null {
  return agentStore.getAgent(id)?.config.name ?? null;
}

function Receipts({ today, agentsKey }: { today: string; agentsKey: number }) {
  const state = useBeans();
  const days = useMemo(() => {
    const receipts = state.ledger.map((e) =>
      formatReceipt(e, { agentName, taskTitle: (entry) => beansStore.taskTitleOf(entry) }),
    );
    return groupReceipts(receipts, today, agentName);
    // the agents' names can change under the same rows
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, today, agentsKey]);

  if (!state.ready) return <p className="wp-empty">Reading the wallet</p>;
  if (days.length === 0) {
    return (
      <p className="wp-empty">
        No Beans yet. Finish a task and your first brew of the day shows up here.
      </p>
    );
  }
  return (
    <div className="wp-log">
      {days.map((day) => (
        <section key={day.day} className="wp-day" aria-label={day.heading}>
          <header className="wp-day-head">
            <h3>{day.heading}</h3>
            <span className="wp-day-sum">
              {day.earned > 0 && <span>{signed(day.earned)}</span>}
              {day.spent > 0 && <span>{signed(-day.spent)} spent</span>}
            </span>
          </header>
          {day.groups.map((group) => (
            <div key={group.key} className="wp-group">
              <div className="wp-group-head">
                {group.agentId && (
                  <span
                    className="wp-dot"
                    style={{ background: agentStore.getAgent(group.agentId)?.config.color }}
                    aria-hidden="true"
                  />
                )}
                <span className="wp-group-name">{group.name}</span>
                <span className="wp-group-total">
                  {signed(group.key === 'spending' ? -group.subtotal : group.subtotal)}
                </span>
              </div>
              <ul className="wp-rows">
                {group.rows.map((r) => (
                  <ReceiptRow key={r.id} receipt={r} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
      {state.hasMore && (
        <button type="button" className="ghost wp-more" onClick={() => void beansStore.loadMore()}>
          Show earlier
        </button>
      )}
    </div>
  );
}

function ReceiptRow({ receipt }: { receipt: Receipt }) {
  const terms = receiptTerms(receipt);
  return (
    <li className="wp-row" aria-label={receiptText(receipt)}>
      <div className="wp-row-main">
        <span className="wp-row-title">{receipt.title}</span>
        <span className="wp-row-total" data-kind={receipt.kind}>
          {signed(receipt.total)}
        </span>
      </div>
      <div className="wp-row-meta">
        <span className="wp-row-terms">
          {terms !== '' &&
            receipt.parts.map((p, i) => (
              <span key={i} className="wp-term" {...tip(p.detail, { side: 'top' })}>
                {p.label ? `${signed(p.amount)} ${p.label}` : signed(p.amount)}
              </span>
            ))}
        </span>
        <time className="wp-row-time" dateTime={new Date(receipt.ts).toISOString()}>
          {clockTime(receipt.ts)}
        </time>
      </div>
      {receipt.note && <p className="wp-row-note">{receipt.note}</p>}
    </li>
  );
}

function sortAchievements(list: readonly AchievementView[]): AchievementView[] {
  const earned = list
    .filter((a) => a.earnedAt !== null)
    .sort((a, b) => (b.earnedAt ?? 0) - (a.earnedAt ?? 0));
  return [...earned, ...list.filter((a) => a.earnedAt === null)];
}

function Achievements({ list: all }: { list: readonly AchievementView[] }) {
  if (all.length === 0) return <p className="wp-empty">Reading the achievements</p>;
  const daily = all.find((a) => a.daily);
  const list = all.filter((a) => !a.daily);
  const earnedCount = list.filter((a) => a.earnedAt !== null).length;
  const paid = list.filter((a) => a.earnedAt !== null).reduce((s, a) => s + a.reward, 0);
  return (
    <div className="wp-ach-wrap">
      <p className="wp-ach-count">
        {earnedCount} of {list.length} earned
        {paid > 0 && <span> {`· ${signed(paid)} Beans`}</span>}
      </p>
      <ul className="wp-ach">
        {daily && <AchievementRow a={daily} />}
        {sortAchievements(list).map((a) => (
          <AchievementRow key={a.id} a={a} />
        ))}
      </ul>
    </div>
  );
}

function AchievementRow({ a }: { a: AchievementView }) {
  const Badge = badgeIcon(a.icon);
  const done = a.earnedAt !== null;
  const progress = a.progress;
  return (
    <li className="wp-ach-row" data-earned={done}>
      <span className="wp-badge" aria-hidden="true">
        <Icon icon={Badge} />
      </span>
      <span className="wp-ach-text">
        <span className="wp-ach-title">{a.title}</span>
        <span className="wp-ach-desc">
          {done
            ? a.description
            : `To earn it: ${a.description.charAt(0).toLowerCase()}${a.description.slice(1)}`}
        </span>
        {!done && progress && (
          <span className="wp-ach-progress">
            <span
              className="wp-ach-bar"
              role="progressbar"
              aria-label={`${a.title} progress`}
              aria-valuemin={0}
              aria-valuemax={progress.goal}
              aria-valuenow={progress.value}
            >
              <span style={{ width: `${Math.round(progressFraction(progress) * 100)}%` }} />
            </span>
            <span className="wp-ach-progress-text">{progressText(progress)}</span>
          </span>
        )}
      </span>
      <span className="wp-ach-side">
        <span className="wp-ach-reward">{signed(a.reward)}</span>
        {done && a.earnedAt !== null && (
          <span className="wp-ach-date">{a.daily ? 'Today' : shortDate(a.earnedAt)}</span>
        )}
        {a.daily && !done && <span className="wp-ach-date">Each day</span>}
      </span>
    </li>
  );
}

function HowItWorks() {
  const how = useMemo(() => howBeansWork(), []);
  return (
    <div className="wp-how">
      <p className="wp-how-intro">{how.intro}</p>
      {[how.earns, how.boosts, how.never].map((section) => (
        <section key={section.heading} className="wp-how-section">
          <h3>{section.heading}</h3>
          <ul>
            {section.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ))}
      <p className="wp-how-spend">{how.spending}</p>
    </div>
  );
}
