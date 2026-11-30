import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { Bean, X } from 'lucide-react';
import { MAX_ROOM_LEVEL } from '@shared/roomStyle/levels';
import { useBeans } from '../../../shared/beans/beansStore';
import { formatBeans } from '../../../shared/beans/format';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useCurrentRoom } from '../../../shared/roomStores';
import { useRoomStyle } from '../../../shared/roomStyleStore';
import { Presence } from '../Presence';
import { usePanelEscape } from '../usePanelEscape';
import { closeScreen, useScreen } from '../screens/screenState';
import { useMaybeOffice, useOffice } from '../useOffice';
import { DecorateTab } from './DecorateTab';
import { LevelTab } from './LevelTab';
import { openOn } from './decorTool';
import { PieceChip } from './PieceBar';
import { PurchaseDialog } from './PurchaseDialog';
import { purchaseFlow } from './roomStyleFlow';
import { BackLink } from '../nav/BackLink';

type TabId = 'level' | 'decorate';

const TABS: readonly { id: TabId; label: string }[] = [
  { id: 'decorate', label: 'Decorate' },
  { id: 'level', label: 'Level' },
];

const asTab = (value: string | null): TabId =>
  value === 'level' ? value : 'decorate';

export function RoomStylePanel() {
  const screen = useScreen();
  const open = screen.open === 'roomStyle';
  const office = useMaybeOffice();
  return (
    <>
      <Presence show={open} exit="--dur-base" panel>
        {open && <PanelBody key={screen.openCount} initialTab={asTab(screen.tab)} />}
      </Presence>
      <PurchaseDialog />
      {!open && office && <PieceChip />}
    </>
  );
}

function PanelBody({ initialTab }: { initialTab: TabId }) {
  const office = useOffice();
  const room = useCurrentRoom();
  const style = useRoomStyle(room?.id ?? null);
  const beans = useBeans();
  const [tab, setTab] = useState<TabId>(initialTab);
  const panel = useRef<HTMLElement | null>(null);

  // The room is framed in the part of the window the panel leaves free
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    const frame = (): void => {
      const r = el.getBoundingClientRect();
      office.scene.setViewInset(window.innerWidth > 760 ? window.innerWidth - r.left : 0);
    };
    frame();
    // (the panel rises in with a transform: measure again once it has settled)
    const settled = window.setTimeout(frame, 500);
    const watch = new ResizeObserver(frame);
    watch.observe(el);
    window.addEventListener('resize', frame);
    return () => {
      window.clearTimeout(settled);
      watch.disconnect();
      window.removeEventListener('resize', frame);
      office.scene.setViewInset(0);
    };
  }, [office]);
  useEffect(
    () => () => {
      purchaseFlow.cancel();
      office.scene.wake();
    },
    [office],
  );

  const hasRoom = room !== undefined && room !== null;
  useEffect(() => {
    if (tab === 'decorate' || !hasRoom) return;
    office.setDecorTool({
      move: () => undefined,
      leave: () => undefined,
      press: () => false,
      release: () => undefined,
      abort: () => undefined,
      cursor: () => '',
      clickRoom: () => false,
      click: (x, y) => {
        const key = office.decorPieceAt(x, y);
        if (!key) return false;
        openOn.key = key;
        setTab('decorate');
        return true;
      },
    });
    return () => office.setDecorTool(null);
  }, [office, tab, hasRoom]);

  usePanelEscape(() => {
    // the confirm dialog answers its own Escape
    if (purchaseFlow.get().pending === null) closeScreen();
  });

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

  // while a confirm is up the panel keeps its place
  useSyncExternalStore(purchaseFlow.subscribe, purchaseFlow.get);

  return (
    <aside className="rs-panel" aria-label="Room" ref={panel}>
      <header className="rs-head">
        <BackLink panel />
        <div className="rs-titles">
          <h2 className="rs-title">{room ? room.name : 'Room'}</h2>
          <p className="rs-sub">
            {room ? `Office level ${style.level} of ${MAX_ROOM_LEVEL}` : 'No room yet'}
          </p>
        </div>
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={closeScreen}
          aria-label="Close room panel"
          {...tip('Close')}
        >
          <Icon icon={X} />
        </button>
      </header>

      <div className="rs-tabs" role="tablist" aria-label="Room sections" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="ghost rs-tab"
            data-label={t.label}
            aria-selected={tab === t.id}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rs-body" role="tabpanel">
        {!room && (
          <p className="rs-empty">Open a project room first, then come back to dress it.</p>
        )}
        {room && tab === 'level' && <LevelTab room={room} style={style} />}
        {room && tab === 'decorate' && <DecorateTab room={room} style={style} />}
      </div>

      <footer className="rs-foot" aria-label="Balance">
        <Icon icon={Bean} />
        <span className="rs-balance">{beans.ready ? formatBeans(beans.wallet.beans) : '…'}</span>
        <span className="rs-balance-unit">Beans</span>
      </footer>
    </aside>
  );
}
