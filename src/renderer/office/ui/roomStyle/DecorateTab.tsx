import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Archive, Lock, Move, Redo2, RotateCw, Undo2, X } from 'lucide-react';
import type { Room } from '@shared/rooms';
import { freeKindOf, freeTurns } from '@shared/roomStyle/free';
import { freeTurnChoices } from '@shared/roomStyle/placement';
import {
  CATEGORY_NAMES,
  itemOf,
  priceOf,
  variantOptions,
  type OfficeItem,
  type ShopCategory,
} from '@shared/roomStyle/shop';
import type { RoomStyle } from '@shared/roomStyle/style';
import { assetUrl } from '../../../shared/assets/AssetLoader';
import { useBeans } from '../../../shared/beans/beansStore';
import { formatBeans } from '../../../shared/beans/format';
import { roomStyleStore, styleOfRoom, useRoomStyleView } from '../../../shared/roomStyleStore';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useOffice } from '../useOffice';
import {
  categoriesOf,
  ownedCards,
  placedCards,
  shopCards,
  type OwnedCard,
  type ShopCard,
} from './browseModel';
import { DecorController, decorStore, hintFor, openOn, pointerStore, type Hand } from './decorTool';
import { PieceBar } from './PieceBar';

interface Props {
  room: Room;
  style: RoomStyle;
}

type Mode = 'shop' | 'owned' | 'room';

function Thumb({ item, variant }: { item: OfficeItem; variant: string | null }) {
  const office = useOffice();
  const thumbs = office.scene.decor.thumbs;
  useSyncExternalStore(thumbs.subscribe, thumbs.getVersion);
  const drawn = thumbs.get(item.id, variant);
  const src = drawn ?? (item.model ? assetUrl(`ui/catalog/${item.model}.webp`) : null);
  return src ? (
    <img className="rs-pic" src={src} alt="" draggable={false} data-drawn={drawn !== null} />
  ) : (
    <span className="rs-pic rs-pic-blank" aria-hidden="true" />
  );
}

function Swatches({
  item,
  value,
  onPick,
  disabled,
}: {
  item: OfficeItem;
  value: string | null;
  onPick(v: string | null): void;
  disabled?: boolean;
}) {
  const looks = useMemo(() => variantOptions(item), [item]);
  if (looks.length < 2) return null;
  return (
    <span className="rs-swatches" role="radiogroup" aria-label={`${item.name} looks`}>
      {looks.map((l) => (
        <button
          key={l.id ?? 'original'}
          type="button"
          role="radio"
          className="rs-swatch"
          aria-checked={value === l.id}
          aria-label={l.name}
          disabled={disabled}
          style={{ ['--rs-swatch' as string]: l.swatch }}
          onClick={(e) => {
            e.stopPropagation();
            onPick(l.id);
          }}
          {...tip(l.premium ? `${l.name} (finer finish, dearer)` : l.name)}
        />
      ))}
    </span>
  );
}

export function DecorateTab({ room, style }: Props) {
  const office = useOffice();
  const account = useRoomStyleView().account;
  const beans = useBeans();
  const have = beans.ready ? beans.wallet.beans : 0;

  // the tool reads the room from the store (what main said last, not what React drew last
  const haveRef = useRef(have);
  useEffect(() => {
    haveRef.current = have;
  });
  const [tool, setTool] = useState<DecorController | null>(null);
  useEffect(() => {
    const made = new DecorController({
      office,
      roomId: () => room.id,
      style: () => styleOfRoom(roomStyleStore.getSnapshot(), room.id),
      beans: () => haveRef.current,
    });
    setTool(made);
    return () => {
      made.dispose();
      setTool(null);
    };
  }, [office, room.id]);
  useEffect(() => {
    tool?.onStyle();
  }, [tool, style]);
  // the room can be rebuilt under the panel (another desk, a level up)
  const layoutVersion = useSyncExternalStore(office.subscribeLayout, office.getLayoutVersion);
  useEffect(() => {
    void tool?.migrate().then(() => {
      // the piece the user clicked to get here
      const key = openOn.key;
      openOn.key = null;
      if (key && styleOfRoom(roomStyleStore.getSnapshot(), room.id).decor[key]) tool.select(key);
    });
  }, [tool, style.decor, layoutVersion, room.id]);

  // keys while the tab is open: the tool gets them first (Esc puts a piece back before it would
  // close the panel)
  useEffect(() => {
    if (!tool) return;
    const onKey = (e: KeyboardEvent): void => {
      if (tool.onKey(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [tool]);

  const st = useSyncExternalStore(decorStore.subscribe, decorStore.get);
  const [mode, setMode] = useState<Mode>('shop');
  const [category, setCategory] = useState<ShopCategory | null>(null);
  const [query, setQuery] = useState('');
  const [looks, setLooks] = useState<Record<string, string | null>>({});

  const shop = useMemo(() => shopCards(style, account, { category, query }), [style, account, category, query]);
  const owned = useMemo(() => ownedCards(style, account, { category, query }), [style, account, category, query]);
  const everyShop = useMemo(() => shopCards(style, account, { category: null, query }), [style, account, query]);
  const everyOwned = useMemo(() => ownedCards(style, account, { category: null, query }), [style, account, query]);
  const here = useMemo(() => placedCards(style, { category, query }), [style, category, query]);
  const everyHere = useMemo(() => placedCards(style, { category: null, query }), [style, query]);
  const chips = useMemo(
    () => categoriesOf((mode === 'shop' ? everyShop : mode === 'owned' ? everyOwned : everyHere).map((c) => c.item)),
    [mode, everyShop, everyOwned, everyHere],
  );
  const freeCount = useMemo(() => Object.values(style.stash).reduce((a, b) => a + b, 0), [style.stash]);

  const heldItem = st.hand ? itemOf(st.hand.item) : null;
  const selectedHeld = st.selected ? style.decor[st.selected] : undefined;
  const selectedItem = selectedHeld ? itemOf(selectedHeld.item) : null;
  // pieces in the room's arrangement that have no place at the moment (a new desk or a door took
  // it)
  const waiting = office.scene.decor.hidden.filter((h) => h.why !== 'level').length;

  const pickShop = (card: ShopCard): void => {
    if (card.lockedUntil !== null || !tool) return;
    tool.pick({ item: card.item.id, variant: looks[card.item.id] ?? null, source: 'shop', from: null });
  };
  const pickOwned = (card: OwnedCard): void => {
    if (!tool) return;
    // a copy that is free here is put down for nothing
    tool.pick({ item: card.item.id, variant: card.variant, source: card.free > 0 ? 'owned' : 'shop', from: null });
  };

  return (
    <div className="rs-stack">
      <section className="rs-hand" aria-label="In hand" data-testid="decor-hand-area">
        <div className="rs-hand-slot">
        {st.hand && heldItem ? (
          <HandBar
            hand={st.hand}
            item={heldItem}
            have={have}
            kind={st.aim?.at.k ?? null}
            turn={st.hand.turn}
            onLook={(v) => tool?.pick({ ...st.hand!, variant: v })}
            onTurn={() => tool?.rotate()}
            onCancel={() => tool?.cancel()}
          />
        ) : selectedItem && selectedHeld && st.selected ? (
          <SelectedBar
            item={selectedItem}
            variant={selectedHeld.variant}
            where={tool?.whereIs(st.selected) ?? ''}
            canTurn={(tool?.turnsOf(st.selected) ?? 1) > 1}
            onMove={() => tool?.startMove()}
            onTurn={() => tool?.rotate()}
            onStore={() => tool?.putAway()}
            onClose={() => tool?.cancel()}
          />
        ) : (
          <div className="rs-howto">
            <p className="rs-row-name">Drag your things to move them</p>
            <p className="rs-hint">Click one to turn it or put it away. Pick something below to add it.</p>
          </div>
        )}
        </div>
        {waiting > 0 && !st.hand && (
          <p className="rs-note" role="status" data-testid="decor-waiting">
            {waiting === 1 ? '1 piece has no place now' : `${waiting} pieces have no place now`} (a desk or a door took it).{' '}
            <button type="button" className="ghost rs-act" onClick={() => void tool?.putAwayWaiting()}>
              Put away
            </button>
          </p>
        )}
        <div className="rs-undo-row">
          <button
            type="button"
            className="ghost rs-act"
            disabled={!st.undo}
            onClick={() => void tool?.undo()}
            data-testid="decor-undo"
            {...tip(st.undo ? `Undo: ${st.undo.label}` : 'Nothing to undo yet', { kbd: 'Ctrl+Z' })}
          >
            <Icon icon={Undo2} /> Undo
          </button>
          <button
            type="button"
            className="ghost rs-act"
            disabled={!st.redo}
            onClick={() => void tool?.redo()}
            data-testid="decor-redo"
            {...tip(st.redo ? `Redo: ${st.redo.label}` : 'Nothing to redo', { kbd: 'Ctrl+Y' })}
          >
            <Icon icon={Redo2} /> Redo
          </button>
          {st.note ? (
            <span className="rs-note" role="status">
              {st.note}
            </span>
          ) : (
            st.undo && <span className="rs-row-sub">{st.undo.label}</span>
          )}
        </div>
      </section>

      <section className="rs-browse" aria-label="Browse">
        <div className="rs-seg rs-seg-two" role="tablist" aria-label="Shop, owned or in this room">
          <button
            type="button"
            role="tab"
            className="ghost rs-seg-btn"
            aria-selected={mode === 'shop'}
            onClick={() => setMode('shop')}
            data-testid="decor-tab-shop"
          >
            Shop <span className="rs-count">{everyShop.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            className="ghost rs-seg-btn"
            aria-selected={mode === 'owned'}
            onClick={() => setMode('owned')}
            data-testid="decor-tab-owned"
          >
            Owned <span className="rs-count">{everyOwned.length}</span>
            {freeCount > 0 && <span className="rs-dot" aria-label={`${freeCount} to put down here`} />}
          </button>
          <button
            type="button"
            role="tab"
            className="ghost rs-seg-btn"
            aria-selected={mode === 'room'}
            onClick={() => setMode('room')}
            data-testid="decor-tab-room"
          >
            In room <span className="rs-count">{everyHere.length}</span>
          </button>
        </div>
        <input
          type="search"
          className="rs-search"
          placeholder="Search: lamp, cosy, winter…"
          aria-label="Search decor"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="decor-search"
        />
        <div className="rs-chips" role="group" aria-label="Sections">
          <button type="button" className="ghost rs-chip" data-label="All" aria-pressed={category === null} onClick={() => setCategory(null)}>
            All
          </button>
          {chips.map((c) => (
            <button
              key={c}
              type="button"
              className="ghost rs-chip"
              data-label={CATEGORY_NAMES[c]}
              aria-pressed={category === c}
              onClick={() => setCategory(category === c ? null : c)}
            >
              {CATEGORY_NAMES[c]}
            </button>
          ))}
        </div>

        {mode === 'room' ? (
          here.length === 0 ? (
            <Empty>{everyHere.length === 0 && query === '' ? 'Nothing of yours here yet. Pick something in the shop.' : 'Nothing matches. Try another word.'}</Empty>
          ) : (
            <ul className="rs-grid" aria-label="In this room">
              {here.map((card) => (
                <li key={card.key} className="rs-cell">
                  <button
                    type="button"
                    className="rs-item"
                    data-key={card.key}
                    aria-pressed={st.selected === card.key || st.hand?.from === card.key}
                    onClick={() => tool?.select(card.key)}
                  >
                    <Thumb item={card.item} variant={card.variant} />
                    <span className="rs-item-name">{card.item.name}</span>
                    <span className="rs-item-sub">{office.scene.decor.placeOf(card.key) ? (tool?.whereIs(card.key) ?? '') : 'No place now'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : mode === 'shop' ? (
          shop.length === 0 ? (
            <Empty>Nothing matches. Try another word.</Empty>
          ) : (
            <ul className="rs-grid" aria-label="Shop">
              {shop.map((card) => {
                const variant = looks[card.item.id] ?? null;
                const price = priceOf(card.item, variant);
                const locked = card.lockedUntil !== null;
                return (
                  <li key={card.item.id} className="rs-cell" data-locked={locked}>
                    <button
                      type="button"
                      className="rs-item"
                      data-key={card.item.id}
                      disabled={locked}
                      aria-pressed={st.hand?.item === card.item.id && st.hand.source === 'shop'}
                      aria-label={`${card.item.name}, ${formatBeans(price)} Beans`}
                      onClick={() => pickShop(card)}
                    >
                      <Thumb item={card.item} variant={variant} />
                      <span className="rs-item-name">{card.item.name}</span>
                      <span className="rs-item-sub">
                        {locked ? (
                          <span className="rs-lock">
                            <Icon icon={Lock} /> Level {card.lockedUntil}
                          </span>
                        ) : (
                          <>
                            <span className="rs-price">{formatBeans(price)}</span>
                            {card.owned > 0 && <span className="rs-owned-tag">{`Owned (${card.owned})`}</span>}
                          </>
                        )}
                      </span>
                    </button>
                    {!locked && (
                      <Swatches item={card.item} value={variant} onPick={(v) => setLooks((m) => ({ ...m, [card.item.id]: v }))} />
                    )}
                  </li>
                );
              })}
            </ul>
          )
        ) : owned.length === 0 ? (
          <Empty>
            {everyOwned.length === 0 && query === '' && category === null
              ? 'Nothing yet. What you buy is yours in every room.'
              : 'Nothing matches. Try another word.'}
          </Empty>
        ) : (
          <ul className="rs-grid" aria-label="Owned">
            {owned.map((card) => (
              <li key={`${card.item.id}|${card.variant ?? ''}`} className="rs-cell">
                <button
                  type="button"
                  className="rs-item"
                  data-key={`${card.item.id}|${card.variant ?? ''}`}
                  aria-pressed={st.hand?.item === card.item.id && st.hand.variant === card.variant}
                  aria-label={`${card.item.name}, ${card.lookName}, ${card.free} to put down here`}
                  onClick={() => pickOwned(card)}
                >
                  <Thumb item={card.item} variant={card.variant} />
                  <span className="rs-item-name">{card.item.name}</span>
                  <span className="rs-item-sub">
                    {card.free > 0 ? (
                      <span className="rs-owned-tag" data-free="true">
                        {card.free === 1 ? 'Free to place' : `${card.free} to place`}
                      </span>
                    ) : (
                      <span className="rs-row-sub">Here · buy another</span>
                    )}
                    {card.owned > 1 && <span className="rs-owned-tag">{`(${card.owned})`}</span>}
                  </span>
                </button>
                {card.lookName !== 'Original' && <span className="rs-look-name">{card.lookName}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <PlacementHint />
      <PieceBar tool={tool} style={style} />
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rs-empty rs-empty-inline">{children}</p>;
}

function HandBar({
  hand,
  item,
  have,
  kind,
  turn,
  onLook,
  onTurn,
  onCancel,
}: {
  hand: Hand;
  item: OfficeItem;
  have: number;
  kind: 'floor' | 'wall' | 'top' | null;
  turn: number;
  onLook(v: string | null): void;
  onTurn(): void;
  onCancel(): void;
}) {
  const price = priceOf(item, hand.variant);
  const buying = hand.source === 'shop';
  const canTurn = kind ? freeTurnChoices(item.id, kind).length > 1 : freeTurns(item, { k: freeKindOf(item) }).length > 1;
  const short = Math.max(0, price - have);
  return (
    <div className="rs-handbar" data-testid="decor-hand">
      <Thumb item={item} variant={hand.variant} />
      <div className="rs-handbar-text">
        <span className="rs-row-name">{item.name}</span>
        <span className="rs-row-sub">
          {hand.source === 'move'
            ? hand.dragged
              ? 'Let go where it goes, or here to put it in storage.'
              : 'Click where it goes.'
            : buying
              ? `${formatBeans(price)} Beans${short > 0 ? ` · ${formatBeans(short)} more to go` : ''}`
              : 'Yours · free to place'}
        </span>
        {hand.source !== 'move' && (
          <Swatches item={item} value={hand.variant} onPick={onLook} />
        )}
      </div>
      <div className="rs-handbar-actions">
        {canTurn && (
          <button
            type="button"
            className="ghost icon-button compact"
            aria-label="Turn"
            onClick={onTurn}
            data-testid="decor-turn"
            {...tip(`Turn it (R)${turn ? ` · ${turn * 90}°` : ''}`)}
          >
            <Icon icon={RotateCw} />
          </button>
        )}
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Put it back"
          onClick={onCancel}
          data-testid="decor-cancel"
          {...tip('Put it back (Esc)')}
        >
          <Icon icon={X} />
        </button>
      </div>
    </div>
  );
}

function SelectedBar({
  item,
  variant,
  where,
  canTurn,
  onMove,
  onTurn,
  onStore,
  onClose,
}: {
  item: OfficeItem;
  variant: string | null;
  where: string;
  canTurn: boolean;
  onMove(): void;
  onTurn(): void;
  onStore(): void;
  onClose(): void;
}) {
  return (
    <div className="rs-handbar" data-testid="decor-selected">
      <Thumb item={item} variant={variant} />
      <div className="rs-handbar-text">
        <span className="rs-row-name">{item.name}</span>
        <span className="rs-row-sub">{where}</span>
        <span className="rs-handbar-buttons">
          <button type="button" className="secondary compact" onClick={onMove} data-testid="decor-move" {...tip('Pick it up, then click where it goes. Dragging it works too', { kbd: 'M' })}>
            <Icon icon={Move} /> Move
          </button>
          {canTurn && (
            <button type="button" className="secondary compact" onClick={onTurn} data-testid="decor-turn" {...tip('Turn it a quarter', { kbd: 'R' })}>
              <Icon icon={RotateCw} /> Turn
            </button>
          )}
          <button type="button" className="secondary compact" onClick={onStore} data-testid="decor-store" {...tip('It goes to storage, free to put back', { kbd: 'Del' })}>
            <Icon icon={Archive} /> Store
          </button>
        </span>
      </div>
      <button type="button" className="ghost icon-button compact" aria-label="Done" onClick={onClose} {...tip('Done (Esc)')}>
        <Icon icon={X} />
      </button>
    </div>
  );
}

function PlacementHint() {
  const st = useSyncExternalStore(decorStore.subscribe, decorStore.get);
  const pointer = useSyncExternalStore(pointerStore.subscribe, pointerStore.get);
  if (!pointer) return null;
  const hint = hintFor(st);
  if (!hint) return null;
  const x = Math.min(pointer.x + 16, window.innerWidth - 340);
  const y = Math.min(pointer.y + 20, window.innerHeight - 40);
  return createPortal(
    <div className="rs-pointer-hint" data-tone={hint.tone} role="status" style={{ left: x, top: y }} data-testid="decor-hint">
      {hint.text}
    </div>,
    document.body,
  );
}
