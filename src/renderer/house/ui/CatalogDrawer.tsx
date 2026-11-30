import { useMemo, useState, useSyncExternalStore } from 'react';
import { Bean, ChevronRight, Heart, Lock, Search } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { assetUrl } from '../../shared/assets/AssetLoader';
import { useBeans } from '../../shared/beans/beansStore';
import { formatBeans } from '../../shared/beans/format';
import { usePlayUi } from '../../office/ui/audio/AudioUiContext';
import type { HouseController } from '../HouseController';
import { HOUSE_CATALOG } from '../data/houseCatalog';
import * as actions from '../build/homeActions';
import { levelCanTake } from '../build/fit';
import {
  SHOP_GROUPS,
  buyFailureMessage,
  cannotBuyReason,
  confirmCopy,
  drawerEntries,
  fundsMessage,
  groupCounts,
  roomBadge,
  type DrawerEntry,
} from '../build/shop';
import { ConfirmDialog } from './ConfirmDialog';

function Card({
  entry,
  tab,
  selected,
  offFloor,
  onPick,
  onPlace,
}: {
  entry: DrawerEntry;
  tab: 'owned' | 'shop';
  selected: boolean;
  offFloor: boolean;
  onPick(entry: DrawerEntry): void;
  onPlace(entry: DrawerEntry): void;
}) {
  const { item } = entry;
  const reason = tab === 'shop' ? cannotBuyReason(entry) : null;
  const dim = tab === 'shop' && (entry.lock !== null || entry.atLimit);
  const poor = tab === 'shop' && !dim && entry.shortBy > 0;
  const badge = roomBadge(item.rooms);
  const place = tab === 'shop' && entry.stored > 0 && !entry.paint;
  return (
    <div
      role="button"
      tabIndex={0}
      className="bd-card"
      data-selected={selected}
      data-dim={dim}
      data-poor={poor}
      data-off={offFloor}
      onClick={() => onPick(entry)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPick(entry);
        }
      }}
      aria-label={`${item.name}${reason ? `, ${reason}` : ''}`}
      {...tip(
        reason ??
          (tab === 'owned'
            ? entry.paint
              ? 'Use this paint'
              : offFloor
                ? 'Pick it up (no room on this floor takes it)'
                : 'Pick it up and place it'
            : `Buy it for ${formatBeans(entry.price)} Beans`),
        {
          side: 'left',
        },
      )}
    >
      <span className="bd-thumb">
        <img src={assetUrl(`${item.thumbnail}.webp`)} alt="" draggable={false} />
        {entry.lock && (
          <span className="bd-lock">
            <Icon icon={Lock} size={12} />
            {entry.lock.name}
          </span>
        )}
        {!entry.lock && badge && <span className="bd-lock bd-badge">{badge}</span>}
        {tab === 'owned' && entry.stored > 1 && <span className="bd-count">{entry.stored}</span>}
        {tab === 'shop' && entry.owned > 0 && !entry.paint && (
          <span className="bd-count bd-count-in">Own {entry.owned}</span>
        )}
        {place && (
          <button
            type="button"
            className="bd-place"
            onClick={(e) => {
              e.stopPropagation();
              onPlace(entry);
            }}
            {...tip('One is waiting in storage: place it', { side: 'top' })}
          >
            Place{entry.stored > 1 ? ` (${entry.stored})` : ''}
          </button>
        )}
      </span>
      <span className="bd-name">{item.name}</span>
      <span className="bd-meta">
        {tab === 'shop' ? (
          <span className="bd-price" data-poor={poor}>
            <Icon icon={Bean} size={12} />
            {formatBeans(entry.price)}
          </span>
        ) : (
          <span className="bd-price bd-owned">{entry.paint ? 'Paint' : 'In storage'}</span>
        )}
        {item.comfort > 0 && (
          <span className="bd-comfort" aria-label={`Comfort ${item.comfort}`}>
            <Icon icon={Heart} size={12} />
            {item.comfort}
          </span>
        )}
      </span>
      {reason && <span className="bd-reason">{reason}</span>}
      {!reason && offFloor && <span className="bd-reason">Not on this floor</span>}
    </div>
  );
}

export function CatalogDrawer({ controller }: { controller: HouseController }) {
  const store = controller.buildStore;
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const home = useSyncExternalStore(controller.subscribeHome, controller.getHome);
  const playUi = usePlayUi();
  // the wallet as the economy last told us (the home view's copy only changes when the home does)
  const live = useBeans();
  const [confirm, setConfirm] = useState<DrawerEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [fitsOnly, setFitsOnly] = useState(false);

  const drawn = useMemo(() => controller.build.drawerView(), [controller, state.version, home]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = useMemo(
    () => (drawn ? { ...drawn, wallet: live.ready ? live.wallet : drawn.wallet } : null),
    [drawn, live.ready, live.wallet],
  );
  const ctx = controller.build.placementContext();
  // items no room of this floor could take (paint goes anywhere).
  const offFloor = useMemo(() => {
    const out = new Set<string>();
    if (!ctx) return out;
    for (const item of HOUSE_CATALOG)
      if (item.placeOn !== 'none' && !levelCanTake(item, state.level, ctx)) out.add(item.id);
    return out;
  }, [ctx, state.level]);
  const entries = useMemo(
    () =>
      view
        ? drawerEntries(HOUSE_CATALOG, view, {
            tab: state.drawerTab,
            group: state.group,
            query: state.query,
          }).filter((e) => !fitsOnly || !offFloor.has(e.item.id))
        : [],
    [view, state.drawerTab, state.group, state.query, fitsOnly, offFloor],
  );
  const counts = useMemo(
    () => (view ? groupCounts(HOUSE_CATALOG, view, state.drawerTab, state.query) : {}),
    [view, state.drawerTab, state.query],
  );
  const storedTotal = useMemo(
    () =>
      (view ? drawerEntries(HOUSE_CATALOG, view, { tab: 'owned', group: 'all', query: '' }) : [])
        .filter((e) => !e.paint)
        .reduce((n, e) => n + e.stored, 0),
    [view],
  );
  const balance = view?.wallet.beans ?? 0;

  const place = (entry: DrawerEntry) => {
    controller.build.pickFromDrawer(entry.item.id, entry.storedUids[0] ?? null);
  };

  const pick = (entry: DrawerEntry) => {
    if (state.drawerTab === 'owned') {
      place(entry);
      return;
    }
    const reason = cannotBuyReason(entry);
    if (entry.lock || entry.atLimit) {
      setMessage(reason ?? 'That is not available.');
      return;
    }
    setConfirm(entry);
  };

  const buy = async () => {
    const entry = confirm;
    if (!entry || busy) return;
    setBusy(true);
    const result = await actions.buyItem({ itemId: entry.item.id });
    setBusy(false);
    setConfirm(null);
    if (!result.ok) {
      setMessage(buyFailureMessage(result.code, entry.item, balance));
      return;
    }
    playUi('coin');
    controller.announceBought(entry.item, result.uid);
    if (entry.paint || entry.item.category === 'wall' || entry.item.category === 'floor') {
      // paint is never used up: the tool is ready with it
      store.set({ drawerTab: 'owned', group: 'paint' });
      window.setTimeout(() => controller.build.pickFromDrawer(entry.item.id, null), 60);
    } else if (!controller.build.takeBought(entry.item.id, result.uid)) {
      store.notify(
        `Bought the ${entry.item.name.toLowerCase()}. It waits in storage, in the tray below.`,
      );
    }
  };

  if (!state.drawerOpen) {
    return (
      <button
        type="button"
        className="bd-drawer-tab"
        onClick={() => controller.build.setDrawerOpen(true)}
        {...tip('Show the catalog', { side: 'left' })}
      >
        Catalog
        {storedTotal > 0 && <span className="bd-chip-n">{storedTotal} stored</span>}
      </button>
    );
  }

  return (
    <aside className="bd-drawer" aria-label="Catalog">
      <div className="bd-tabs" role="tablist">
        {(['owned', 'shop'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={state.drawerTab === tab}
            className="bd-tab"
            data-active={state.drawerTab === tab}
            onClick={() => store.set({ drawerTab: tab })}
          >
            {tab === 'owned' ? 'Storage' : 'Shop'}
            {tab === 'owned' && storedTotal > 0 && <span className="bd-tab-n">{storedTotal}</span>}
          </button>
        ))}
        <span className="bd-wallet" aria-label={`Beans: ${formatBeans(balance)}`}>
          <Icon icon={Bean} size={14} />
          {formatBeans(balance)}
        </span>
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Hide the catalog"
          onClick={() => controller.build.setDrawerOpen(false)}
          {...tip('Hide the catalog (more room to build)', { side: 'left' })}
        >
          <Icon icon={ChevronRight} />
        </button>
      </div>
      <label className="bd-search">
        <Icon icon={Search} size={14} />
        <input
          type="search"
          placeholder={state.drawerTab === 'shop' ? 'Search the shop' : 'Search your storage'}
          value={state.query}
          onChange={(e) => store.set({ query: e.target.value })}
          aria-label="Search"
        />
      </label>
      <div className="bd-chips" role="group" aria-label="Categories">
        {SHOP_GROUPS.filter((g) => g.id === 'all' || (counts[g.id] ?? 0) > 0).map((g) => (
          <button
            key={g.id}
            type="button"
            className="bd-chip"
            data-active={state.group === g.id}
            onClick={() => store.set({ group: g.id })}
          >
            {g.label}
            <span className="bd-chip-n">{counts[g.id] ?? 0}</span>
          </button>
        ))}
      </div>
      <label className="bd-fits">
        <input type="checkbox" checked={fitsOnly} onChange={(e) => setFitsOnly(e.target.checked)} />
        Only what fits on this floor
      </label>
      <div className="bd-grid">
        {entries.map((e) => (
          <Card
            key={e.item.id}
            entry={e}
            tab={state.drawerTab}
            selected={state.paint === e.item.id || state.carrying?.itemId === e.item.id}
            offFloor={offFloor.has(e.item.id)}
            onPick={pick}
            onPlace={place}
          />
        ))}
        {entries.length === 0 && (
          <p className="bd-empty">
            {state.drawerTab === 'owned'
              ? 'Storage is empty. Buy something in the Shop, or put a piece away with Del.'
              : 'Nothing matches that.'}
          </p>
        )}
      </div>
      {message && !confirm && (
        <ConfirmDialog
          title="Not available"
          lines={[message]}
          confirmLabel="OK"
          messageOnly
          store={store}
          onConfirm={() => setMessage(null)}
          onCancel={() => setMessage(null)}
        />
      )}
      {confirm && (
        <PurchaseConfirm
          entry={confirm}
          balance={balance}
          busy={busy}
          onBuy={buy}
          onCancel={() => setConfirm(null)}
          store={store}
        />
      )}
    </aside>
  );
}

function PurchaseConfirm({
  entry,
  balance,
  busy,
  onBuy,
  onCancel,
  store,
}: {
  entry: DrawerEntry;
  balance: number;
  busy: boolean;
  onBuy(): void;
  onCancel(): void;
  store: HouseController['buildStore'];
}) {
  const copy = confirmCopy(entry.item, balance);
  if (!copy.ok) {
    return (
      <ConfirmDialog
        title="Not enough Beans yet"
        lines={[fundsMessage(entry.item, balance)]}
        confirmLabel="OK"
        messageOnly
        store={store}
        onConfirm={onCancel}
        onCancel={onCancel}
      />
    );
  }
  const lines =
    entry.stored > 0
      ? [
          ...copy.lines,
          `You already have ${entry.stored} waiting in storage: Place on its card puts that one down instead.`,
        ]
      : copy.lines;
  return (
    <ConfirmDialog
      title={copy.title}
      lines={lines}
      confirmLabel={`Buy for ${formatBeans(copy.price)} Beans`}
      busy={busy}
      store={store}
      onConfirm={onBuy}
      onCancel={onCancel}
    />
  );
}
