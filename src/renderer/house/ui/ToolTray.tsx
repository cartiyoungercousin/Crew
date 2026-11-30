import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ReactElement,
  type RefObject,
} from 'react';
import { Album, Bubbles, Camera, SprayCan, Volleyball } from 'lucide-react';
import {
  STENCIL_IDS,
  STENCIL_NAMES,
  SPRAY_COLOR_NAMES,
  SPRAY_PALETTE,
  type StencilId,
} from '@shared/home/botsStencils';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import type { HouseController } from '../HouseController';
import type { BotNeighborhood } from '../neighborhood/BotNeighborhood';
import type { HomeTools, ToolView } from '../toys/HomeTools';
import { FILTER_NAMES, photoCaption } from '../photos/albumModel';
import { FILTER_CSS } from '../photos/develop';
import { openPhotoAlbum, photoAlbum } from '../photos/PhotoAlbum';
import { ATLAS_COLS, CELL, cellOfStencil, drawAtlas } from '../toys/stencilArt';
import { TOOLS, TOOL_BY_ID, type ToolId } from '../toys/toolBelt';
import { TOYS, TOY_BY_ID, type ToyId } from '../toys/toyState';
import './toolTray.css';

const TOOL_ICON: Record<ToolId, typeof Camera> = {
  camera: Camera,
  bubbles: Bubbles,
  ball: Volleyball,
};
const TOY_ICON: Record<ToyId, typeof Camera> = { spray: SprayCan };

let atlas: HTMLCanvasElement | null = null;
const previews = new Map<string, string>();

function stencilPreview(id: StencilId, color: string): string {
  const key = `${id}:${color}`;
  const hit = previews.get(key);
  if (hit) return hit;
  try {
    if (!atlas) {
      atlas = document.createElement('canvas');
      drawAtlas(atlas);
    }
    const cell = cellOfStencil(id);
    const c = document.createElement('canvas');
    c.width = 56;
    c.height = 56;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(
      atlas,
      (cell % ATLAS_COLS) * CELL + 16,
      Math.floor(cell / ATLAS_COLS) * CELL + 16,
      CELL - 32,
      CELL - 32,
      0,
      0,
      56,
      56,
    );
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 56, 56);
    const url = c.toDataURL();
    previews.set(key, url);
    return url;
  } catch {
    return '';
  }
}

const NO_VIEW: ToolView = {
  equipped: null,
  ready: 1,
  charging: false,
  zoom: 1,
  ballOut: false,
  note: null,
  polaroid: null,
  flash: 0,
  filter: 'none',
  photoMode: false,
  snowball: false,
};
const noop = (): (() => void) => () => undefined;

export const TRAY_HEIGHT_VAR = '--ht-tray-h';

function useTrayHeight(tray: RefObject<HTMLDivElement | null>, shown: boolean): void {
  useLayoutEffect(() => {
    const el = tray.current;
    const stage = el?.closest<HTMLElement>('.house-stage');
    if (!shown || !el || !stage) return;
    const apply = (): void =>
      stage.style.setProperty(TRAY_HEIGHT_VAR, `${Math.ceil(el.offsetHeight)}px`);
    apply();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(apply) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      stage.style.removeProperty(TRAY_HEIGHT_VAR);
    };
  }, [tray, shown]);
}

function useCameraLook(anchor: RefObject<HTMLElement | null>, v: ToolView): void {
  const look = v.equipped === 'camera' ? v.filter : 'none';
  const photoMode = v.equipped === 'camera' && v.photoMode;
  useEffect(() => {
    const stage = anchor.current?.closest<HTMLElement>('.house-stage');
    const host = stage?.querySelector<HTMLElement>('.house-canvas-host');
    if (!host || look === 'none') return;
    host.style.filter = FILTER_CSS[look];
    return () => {
      host.style.filter = '';
    };
  }, [anchor, look]);
  useEffect(() => {
    const stage = anchor.current?.closest<HTMLElement>('.house-stage');
    if (!stage || !photoMode) return;
    stage.dataset.photoMode = 'on';
    return () => {
      delete stage.dataset.photoMode;
    };
  }, [anchor, photoMode]);
}

export function ToolTray({ controller }: { controller: HouseController }): ReactElement | null {
  const tools = useSyncExternalStore(controller.subscribe, () => controller.player?.tools ?? null);
  const bots = useSyncExternalStore(controller.subscribe, () => controller.bots);
  const hud = useSyncExternalStore(controller.hud.subscribe, controller.hud.getState);
  if (!tools || !hud.ready || hud.mode !== 'first' || hud.card) return null;
  return <Tray tools={tools} bots={bots} hint={hud.hint} />;
}

function Tray({
  tools,
  bots,
  hint,
}: {
  tools: HomeTools;
  bots: BotNeighborhood | null;
  hint: boolean;
}): ReactElement {
  const v = useSyncExternalStore(tools.subscribe, tools.getView) ?? NO_VIEW;
  const album = photoAlbum();
  const albumView = useSyncExternalStore(album.subscribe, album.getState);
  const street = useSyncExternalStore(
    bots?.store.subscribe ?? noop,
    () => bots?.store.getState() ?? null,
  );
  const outdoors = !!street?.toysShown;
  const toy = outdoors ? (street?.equipped ?? null) : null;
  const toolDef = v.equipped ? TOOL_BY_ID[v.equipped] : null;
  // when it snows outdoors the ball in the hand is a snowball: the name says so
  const toolName = (id: string, name: string): string =>
    id === 'ball' && v.snowball ? 'Snowball' : name;
  const ballName = toolName('ball', 'Ball');
  const toyDef = toy ? TOY_BY_ID[toy] : null;
  const trayRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  useTrayHeight(trayRef, !hint);
  useCameraLook(anchor, v);
  const line =
    v.note ??
    (toyDef ? (street?.note ?? `${toyDef.name}: ${toyDef.hint} · Q puts it away`) : null) ??
    (toolDef
      ? v.equipped === 'ball' && v.ballOut
        ? `${ballName}: click to call it back · or walk over it, or press E on it`
        : `${toolName(toolDef.id, toolDef.name)}: ${toolDef.hint} · Q puts it away`
      : null);
  const photos = albumView.photos.length;
  return (
    <>
      <span ref={anchor} hidden />
      {v.equipped === 'ball' && v.charging && !v.ballOut && (
        <div className="ht-power" aria-hidden="true" data-snow={v.snowball}>
          <span className="ht-power-fill" style={{ width: `${v.ready * 100}%` }} />
          <span className="ht-power-label">{v.ready >= 0.98 ? 'Full power' : 'Power'}</span>
        </div>
      )}
      {v.equipped === 'camera' && (
        <div className="ht-finder" aria-hidden="true" data-mode={v.photoMode ? 'photo' : 'walk'}>
          <span className="ht-corner" data-c="tl" />
          <span className="ht-corner" data-c="tr" />
          <span className="ht-corner" data-c="bl" />
          <span className="ht-corner" data-c="br" />
          {v.photoMode && (
            <>
              <span className="ht-third" data-l="v1" />
              <span className="ht-third" data-l="v2" />
              <span className="ht-third" data-l="h1" />
              <span className="ht-third" data-l="h2" />
            </>
          )}
          <span className="ht-zoom">
            {v.zoom.toFixed(1)}x · {FILTER_NAMES[v.filter]}
          </span>
          {v.photoMode && (
            <span className="ht-photomode">Photo mode · click: photo · R: look · X: done</span>
          )}
        </div>
      )}
      {v.flash > 0 && <div className="ht-flash" style={{ opacity: v.flash }} aria-hidden="true" />}
      {v.polaroid && (
        <button
          type="button"
          className="ht-polaroid"
          aria-label="Photo saved. Open it in your album"
          onClick={() => {
            const id = v.polaroid?.id;
            tools.dismissPolaroid();
            openPhotoAlbum(id);
          }}
        >
          <img src={v.polaroid.thumb} alt="" />
          <span className="ht-polaroid-cap">{photoCaption(v.polaroid)}</span>
          <span className="ht-polaroid-open">
            Open in your album <kbd>G</kbd>
          </span>
        </button>
      )}
      {!hint && (
        <div className="ht-tray" role="toolbar" aria-label="What you hold" ref={trayRef}>
          {toy === 'spray' && street && bots && (
            <div className="ht-spray">
              <div className="ht-stencils" role="radiogroup" aria-label="Stencil">
                {STENCIL_IDS.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={street.stencil === id}
                    className="ht-stencil"
                    data-on={street.stencil === id}
                    aria-label={STENCIL_NAMES[id]}
                    onClick={() => bots.toys.setStencil(id)}
                    {...tip(STENCIL_NAMES[id], { side: 'top' })}
                  >
                    <img
                      src={stencilPreview(id, SPRAY_PALETTE[street.color] as string)}
                      alt=""
                      width={28}
                      height={28}
                    />
                  </button>
                ))}
              </div>
              <div className="ht-colors" role="radiogroup" aria-label="Colour">
                {SPRAY_PALETTE.map((c, i) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={street.color === i}
                    aria-label={SPRAY_COLOR_NAMES[i]}
                    className="ht-swatch"
                    data-on={street.color === i}
                    style={{ background: c }}
                    onClick={() => bots.toys.setColor(i)}
                    {...tip(SPRAY_COLOR_NAMES[i] ?? '', { side: 'top', kbd: 'C' })}
                  />
                ))}
              </div>
            </div>
          )}
          <div className="ht-slots">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                className="ht-slot"
                data-on={v.equipped === t.id}
                aria-pressed={v.equipped === t.id}
                aria-label={t.name}
                onClick={() => {
                  tools.key(t.key);
                  if (tools.state.equipped) bots?.toys.holsterAll();
                }}
                {...tip(toolName(t.id, t.name), { side: 'top', kbd: t.key })}
              >
                <kbd>{t.key}</kbd>
                <Icon icon={TOOL_ICON[t.id]} size={22} />
                {t.id === 'ball' && v.ballOut && <span className="ht-out">out</span>}
                {v.equipped === t.id && (
                  <span
                    className="ht-ready"
                    data-charging={v.charging}
                    style={{ width: `${v.ready * 100}%` }}
                  />
                )}
              </button>
            ))}
            <button
              type="button"
              className="ht-slot ht-album"
              aria-label={photos > 0 ? `Photo album, ${photos} photos` : 'Photo album'}
              onClick={() => openPhotoAlbum()}
              {...tip('Photo album', { side: 'top', kbd: 'G' })}
            >
              <kbd>G</kbd>
              <Icon icon={Album} size={22} />
              {photos > 0 && <span className="ht-count">{photos}</span>}
            </button>
            {outdoors && bots && <span className="ht-sep" aria-hidden="true" />}
            {outdoors &&
              bots &&
              TOYS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="ht-slot"
                  data-on={toy === t.id}
                  aria-pressed={toy === t.id}
                  aria-label={t.name}
                  onClick={() => {
                    bots.toys.key(t.key, false);
                    if (bots.toys.state.equipped) tools.holsterAll();
                  }}
                  {...tip(t.name, { side: 'top', kbd: t.key })}
                >
                  <kbd>{t.key}</kbd>
                  <Icon icon={TOY_ICON[t.id]} size={22} />
                  {toy === t.id && street && (
                    <span className="ht-ready" style={{ width: `${street.ready * 100}%` }} />
                  )}
                </button>
              ))}
          </div>
          {line && (
            <div className="ht-hint" role="status">
              {line}
            </div>
          )}
        </div>
      )}
    </>
  );
}
