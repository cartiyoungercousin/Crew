import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Archive, Copy, Pencil, RotateCcw, RotateCw, X } from 'lucide-react';
import { itemOf } from '@shared/roomStyle/shop';
import type { RoomStyle } from '@shared/roomStyle/style';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useCurrentRoom } from '../../../shared/roomStores';
import { roomStyleStore, styleOfRoom } from '../../../shared/roomStyleStore';
import type { OfficeController } from '../../OfficeController';
import { openScreen, getScreenState } from '../screens/screenState';
import { useOffice } from '../useOffice';
import { decorStore, openOn, type DecorController } from './decorTool';

const GAP = 12;
const EDGE = 8;

function useOverPiece(office: OfficeController, key: string | null) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (key === null) return;
    let frame = 0;
    const place = (): void => {
      frame = requestAnimationFrame(place);
      const el = ref.current;
      const at = office.scene.decor.placeOf(key);
      if (!el) return;
      el.style.visibility = at ? 'visible' : 'hidden';
      if (!at) return;
      const { spot, item } = at;
      const half = spot.kind === 'wall' ? item.height / 2 : 0;
      const top = office.screenOf(spot.x, spot.y + (half || item.height), spot.z);
      const foot = office.screenOf(spot.x, spot.y - half, spot.z);
      const right = document.querySelector('.rs-panel')?.getBoundingClientRect().left ?? window.innerWidth;
      const ceiling = document.querySelector('.hud-bar')?.getBoundingClientRect().bottom ?? 0;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const x = Math.max(EDGE, Math.min(right - w - EDGE, top.x - w / 2));
      const above = top.y - h - GAP;
      const y = above > ceiling + EDGE ? above : Math.min(window.innerHeight - h - EDGE, foot.y + GAP);
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [office, key]);
  return ref;
}

export function PieceBar({ tool, style }: { tool: DecorController | null; style: RoomStyle }) {
  const office = useOffice();
  const { selected, hand } = useSyncExternalStore(decorStore.subscribe, decorStore.get);
  const held = selected && !hand ? style.decor[selected] : undefined;
  const item = held ? itemOf(held.item) : null;
  const ref = useOverPiece(office, item ? selected : null);
  if (!tool || !selected || !item) return null;
  return createPortal(
    <div className="rs-piecebar" role="toolbar" aria-label={`${item.name}, selected`} ref={ref} data-testid="decor-piecebar">
      <span className="rs-piecebar-name">{item.name}</span>
      {tool.turnsOf(selected) > 1 && (
        <>
          <button type="button" className="ghost icon-button compact" aria-label="Turn left" onClick={() => tool.rotate(-1)} {...tip('Turn left', { side: 'top', kbd: 'Shift+R' })}>
            <Icon icon={RotateCcw} />
          </button>
          <button
            type="button"
            className="ghost icon-button compact"
            aria-label="Turn right"
            onClick={() => tool.rotate(1)}
            data-testid="decor-bar-turn"
            {...tip('Turn right', { side: 'top', kbd: 'R' })}
          >
            <Icon icon={RotateCw} />
          </button>
        </>
      )}
      <button type="button" className="ghost icon-button compact" aria-label="Another one" onClick={() => tool.another()} {...tip('Another one like it', { side: 'top', kbd: 'Ctrl+D' })}>
        <Icon icon={Copy} />
      </button>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Put in storage"
        onClick={() => tool.putAway()}
        data-testid="decor-bar-store"
        {...tip('Put it in storage (you keep it)', { side: 'top', kbd: 'Del' })}
      >
        <Icon icon={Archive} />
      </button>
      <button type="button" className="ghost icon-button compact" aria-label="Done" onClick={() => tool.cancel()} {...tip('Done', { side: 'top', kbd: 'Esc' })}>
        <Icon icon={X} />
      </button>
    </div>,
    document.body,
  );
}

/** how long the Edit button stays by a piece that was clicked */
const CHIP_MS = 4500;

export function PieceChip() {
  const office = useOffice();
  const room = useCurrentRoom();
  const roomId = room?.id ?? null;
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    if (roomId === null) return;
    const edit = (piece: string): void => {
      openOn.key = piece;
      setKey(null);
      openScreen('roomStyle', { tab: 'decorate' });
    };
    const stop = office.listenDecorPiece((piece, how) => {
      // (only what stands in this room's own arrangement can be edited)
      if (!styleOfRoom(roomStyleStore.getSnapshot(), roomId).decor[piece]) return;
      if (how === 'menu') edit(piece);
      else setKey(piece);
    });
    return () => {
      stop();
      setKey(null);
    };
  }, [office, roomId]);
  // it goes by itself, with the next press anywhere else, or with Esc
  useEffect(() => {
    if (key === null) return;
    const away = (e: Event): void => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement | null)?.closest?.('.rs-piecechip')) setKey(null);
    };
    const timer = window.setTimeout(() => setKey(null), CHIP_MS);
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('wheel', away, true);
    window.addEventListener('keydown', away);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('wheel', away, true);
      window.removeEventListener('keydown', away);
    };
  }, [key]);
  const ref = useOverPiece(office, key);
  const held = key && roomId !== null ? styleOfRoom(roomStyleStore.getSnapshot(), roomId).decor[key] : undefined;
  const item = held ? itemOf(held.item) : null;
  if (!key || !item || getScreenState().open === 'roomStyle') return null;
  return createPortal(
    <div className="rs-piecebar rs-piecechip" ref={ref}>
      <button
        type="button"
        className="ghost compact"
        data-testid="decor-edit-chip"
        onClick={() => {
          openOn.key = key;
          setKey(null);
          openScreen('roomStyle', { tab: 'decorate' });
        }}
        {...tip('Or right-click a piece', { side: 'top' })}
      >
        <Icon icon={Pencil} /> Edit {item.name.toLowerCase()}
      </button>
    </div>,
    document.body,
  );
}
