import { useEffect, useRef, useState } from 'react';
import { Bean } from 'lucide-react';
import { beansStore, localToday, useBeans } from './beansStore';
import { formatBeans, signed } from './format';
import { earnedOn } from './receipts';
import { Icon } from '../theme/Icon';
import { tip } from '../theme/TooltipHost';
import { RollingCount } from './RollingCount';
import { RankEmblem } from './RankMug';
import { useRank } from './useRank';

const BUMP_MS = 700;

// How long the rank ring plays its small pop after a new rank.
const RANK_POP_MS = 1400;

/** True for a moment after the rank goes up while the chip is on screen (the ring pops once */
function useRankPop(index: number | null): boolean {
  const [pop, setPop] = useState(false);
  const last = useRef(index);
  useEffect(() => {
    const before = last.current;
    last.current = index;
    if (index === null || before === null || index <= before) return;
    setPop(true);
    const timer = window.setTimeout(() => setPop(false), RANK_POP_MS);
    return () => window.clearTimeout(timer);
  }, [index]);
  return pop;
}

// True for a moment after Beans arrive (drives the chip's tiny bump; a CSS class, no layout).
function useArrivalBump(): boolean {
  const [bump, setBump] = useState(false);
  useEffect(() => {
    let timer = 0;
    const off = beansStore.subscribeArrivals(() => {
      setBump(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setBump(false), BUMP_MS);
    });
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, []);
  return bump;
}

interface Props {
  variant: 'toolbar' | 'house';
  pressed?: boolean;
  onClick?: () => void;
}

export function WalletChip({ variant, pressed, onClick }: Props) {
  const state = useBeans();
  const rank = useRank();
  const bump = useArrivalBump();
  const rankPop = useRankPop(rank ? rank.index : null);
  const beans = state.ready ? state.wallet.beans : null;
  const today = state.ready ? earnedOn(state.ledger, localToday()) : 0;
  const label = beans === null ? 'Beans' : `Beans: ${formatBeans(beans)}`;
  const rankLabel = rank ? `. Rank: ${rank.rank.name}` : '';

  if (variant === 'house') {
    return (
      <span
        className="wallet-chip"
        data-variant="house"
        data-bump={bump}
        role="status"
        aria-label={label}
      >
        <Icon icon={Bean} />
        <RollingCount value={beans} className="wallet-count" />
      </span>
    );
  }
  const tipText =
    beans === null
      ? 'Wallet'
      : today > 0
        ? `Wallet: ${signed(today)} Beans today`
        : 'Wallet: Beans, receipts and achievements';
  const rankTip = rank
    ? rank.next
      ? `${rank.rank.name}, ${formatBeans(rank.toGo)} Beans to ${rank.next.name}`
      : `${rank.rank.name}, the top rank`
    : '';
  const tipWithRank = rank ? `${tipText}. ${rankTip}` : tipText;
  return (
    <button
      type="button"
      className="ghost wallet-chip"
      data-variant="toolbar"
      data-bump={bump}
      data-rank-pop={rankPop}
      aria-label={`${label}${rankLabel}. Open the wallet`}
      aria-pressed={pressed}
      onClick={onClick}
      {...tip(tipWithRank, { side: 'bottom' })}
    >
      <Icon icon={Bean} />
      <RollingCount value={beans} className="wallet-count" />
      {rank && <RankEmblem index={rank.index} size="sm" progress={rank.fraction} />}
    </button>
  );
}
