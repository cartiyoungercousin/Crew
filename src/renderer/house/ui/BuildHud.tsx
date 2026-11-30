// The build-mode HUD (Crew House C8)

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { ROOM_NAME_MAX } from '@shared/home/roomNames';
import {
  AlertTriangle,
  Box,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Hand,
  Map as MapIcon,
  MousePointer2,
  Move,
  Paintbrush,
  Pencil,
  Pin,
  Redo2,
  RotateCcw,
  RotateCw,
  Scan,
  Trash2,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { WalletChip } from '../../shared/beans/WalletChip';
import { assetUrl } from '../../shared/assets/AssetLoader';
import type { HouseController } from '../HouseController';
import { HOUSE_CATALOG } from '../data/houseCatalog';
import { storageTray } from '../build/shop';
import type { BuildUiState, RoomChip } from '../build/BuildStore';
import { roomFieldKey } from '../build/roomRename';
import { ComfortBlock } from './ComfortMeter';
import { CatalogDrawer } from './CatalogDrawer';
import { ConfirmDialog } from './ConfirmDialog';

function useBuild(controller: HouseController) {
  return useSyncExternalStore(controller.buildStore.subscribe, controller.buildStore.getState);
}

function Notice({ controller }: { controller: HouseController }) {
  const { notice } = useBuild(controller);
  if (!notice) return null;
  return (
    <div className="bd-notice" data-tone={notice.tone} role="status">
      {notice.text}
    </div>
  );
}

function PinMarkers({ controller }: { controller: HouseController }) {
  const { markers, tool } = useBuild(controller);
  if (tool !== 'pin') return null;
  return (
    <>
      {markers.map((m) => (
        <div key={m.uid} className="bd-marker" style={{ left: m.x, top: m.y }} aria-hidden="true">
          {m.agents.map((a) => (
            <span key={a.agentId} className="bd-pin" style={{ background: a.color }} title={a.name}>
              {a.initial}
            </span>
          ))}
          {m.agents.length < m.seats && <span className="bd-pin bd-pin-empty">+</span>}
        </div>
      ))}
    </>
  );
}

function PinPicker({ controller }: { controller: HouseController }) {
  const { pinPicker, selection } = useBuild(controller);
  if (!pinPicker) return null;
  const agents = controller.residents();
  const pinnedHere = new Set(selection?.pinned.map((p) => p.agentId) ?? []);
  const x = Math.min(window.innerWidth - 250, Math.max(8, pinPicker.x + 14));
  const y = Math.min(window.innerHeight - 40 - agents.length * 36, Math.max(8, pinPicker.y - 20));
  return (
    <div
      className="bd-picker"
      style={{ left: x, top: y }}
      role="dialog"
      aria-label="Who works here?"
    >
      <div className="bd-picker-title">Who works at the {pinPicker.name.toLowerCase()}?</div>
      <p className="bd-picker-note">
        An agent sits here when it works, if a seat is free. Pins never start anything.
      </p>
      {agents.length === 0 && (
        <p className="bd-picker-note">No agents yet. Hire one in the office.</p>
      )}
      {agents.map((a) => (
        <button
          key={a.id}
          type="button"
          className="bd-picker-row"
          data-on={pinnedHere.has(a.id)}
          onClick={() =>
            void controller.build.pin(a.id, pinnedHere.has(a.id) ? null : pinPicker.uid)
          }
        >
          <span className="bd-dot" style={{ background: a.color }} aria-hidden="true" />
          <span>{a.name}</span>
          <span className="bd-picker-state">
            {pinnedHere.has(a.id) ? 'Pinned here: unpin' : 'Pin here'}
          </span>
        </button>
      ))}
      <button
        type="button"
        className="ghost compact"
        onClick={() => controller.buildStore.set({ pinPicker: null })}
      >
        Close
      </button>
    </div>
  );
}

function HandBar({ controller }: { controller: HouseController }) {
  const { carrying, ghost, fit, floors, level } = useBuild(controller);
  if (!carrying) return null;
  const noFit = fit?.noFit ?? null;
  const fromFloor =
    carrying.moving && carrying.fromLevel !== null && carrying.fromLevel !== level
      ? floors.find((f) => f.level === carrying.fromLevel)?.name
      : null;
  const status = noFit
    ? noFit.message
    : ghost
      ? ghost.ok
        ? 'Fits here. Click to place it.'
        : `${ghost.reason ?? 'Does not fit here'}.`
      : 'Move onto the floor: the green squares show where it fits.';
  const tone = noFit ? 'none' : ghost ? (ghost.ok ? 'ok' : 'bad') : 'info';
  return (
    <div className="bd-hand" data-tone={tone} role="status" aria-live="polite">
      <img
        className="bd-selection-thumb"
        src={assetUrl(`${carrying.thumbnail}.webp`)}
        alt=""
        draggable={false}
      />
      <div className="bd-hand-text">
        <strong>
          <Icon icon={Hand} size={14} />
          {carrying.moving ? 'Moving' : 'Placing'} the {carrying.name.toLowerCase()}
          {fromFloor ? ` from ${fromFloor.toLowerCase()}` : ''}
        </strong>
        <span className="bd-hand-status">{status}</span>
        {!noFit && fit && fit.rooms.length > 0 && (
          <span className="bd-hand-rooms">Fits in: {fit.rooms.join(', ')}</span>
        )}
      </div>
      {noFit?.goTo && (
        <button
          type="button"
          className="compact"
          onClick={() => controller.build.setLevel((noFit.goTo as { level: number }).level)}
        >
          Go to {noFit.goTo.name.toLowerCase()}
        </button>
      )}
      {!noFit && ghost?.ok && (
        <button
          type="button"
          className="compact"
          onClick={() => controller.build.placeHere()}
          {...tip('Put it down where the ghost is', { side: 'top', kbd: 'Click' })}
        >
          <Icon icon={Check} />
          Place here
        </button>
      )}
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Turn left"
        onClick={() => controller.build.rotate(false, -1)}
        {...tip('Turn left', { side: 'top', kbd: 'Q' })}
      >
        <Icon icon={RotateCcw} />
      </button>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Turn right"
        onClick={() => controller.build.rotate(false, 1)}
        {...tip('Turn right (or scroll)', { side: 'top', kbd: 'E' })}
      >
        <Icon icon={RotateCw} />
      </button>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label={carrying.moving ? 'Put it back' : 'Keep it in storage'}
        onClick={() => controller.build.cancelCarry()}
        {...tip(carrying.moving ? 'Put it back where it was' : 'Keep it in storage', {
          side: 'top',
          kbd: 'Esc',
        })}
      >
        <Icon icon={X} />
      </button>
    </div>
  );
}

function SelectionBar({ controller }: { controller: HouseController }) {
  const { selection, tool, carrying } = useBuild(controller);
  if (!selection || tool === 'paint' || carrying) return null;
  return (
    <div className="bd-selection" role="group" aria-label={`${selection.name}, selected`}>
      <img
        className="bd-selection-thumb"
        src={assetUrl(`${selection.thumbnail}.webp`)}
        alt=""
        draggable={false}
      />
      <div className="bd-selection-text">
        <strong>{selection.name}</strong>
        <span>
          {selection.comfort > 0 ? `Comfort ${selection.comfort}` : 'No Comfort'}
          {selection.pinned.length > 0 &&
            ` · ${selection.pinned.map((p) => p.name).join(', ')} works here`}
        </span>
      </div>
      <button
        type="button"
        className="ghost compact"
        onClick={() => controller.build.moveSelected()}
        {...tip('Pick it up to move it, here or to another floor', { side: 'top', kbd: 'M' })}
      >
        <Icon icon={Move} />
        Move
      </button>
      {selection.turnable && (
        <button
          type="button"
          className="ghost compact"
          onClick={() => controller.build.rotate(false)}
          {...tip('Turn a quarter (Shift: 15 degrees, Q the other way)', {
            side: 'top',
            kbd: 'R',
          })}
        >
          <Icon icon={RotateCw} />
          Turn
        </button>
      )}
      {selection.spare > 0 && (
        <button
          type="button"
          className="ghost compact"
          onClick={() => controller.build.duplicate()}
          {...tip(`Place another from storage (${selection.spare} left)`, {
            side: 'top',
            kbd: 'Ctrl+D',
          })}
        >
          <Icon icon={Copy} />
          Duplicate
        </button>
      )}
      {selection.styles.length > 0 && (
        <div className="bd-styles" role="radiogroup" aria-label="Colourway">
          {selection.styles.map((s) => (
            <button
              key={s.id ?? 'original'}
              type="button"
              role="radio"
              aria-checked={selection.style === s.id}
              aria-label={s.name}
              className="bd-style"
              data-on={selection.style === s.id}
              data-original={s.id === null}
              style={s.swatch ? { background: s.swatch } : undefined}
              onClick={() => controller.build.setStyle(s.id)}
              {...tip(`${s.name} (free)`, { side: 'top', kbd: 'C' })}
            />
          ))}
        </div>
      )}
      {selection.workSeats > 0 && (
        <button
          type="button"
          className="ghost compact"
          onClick={() => controller.build.setTool('pin')}
          {...tip('Choose who works here', { side: 'top' })}
        >
          <Icon icon={Users} />
          Pin an agent
        </button>
      )}
      <button
        type="button"
        className="ghost compact"
        onClick={() => controller.build.removeSelected()}
        {...tip('Back to storage (nothing is sold)', { side: 'top', kbd: 'Del' })}
      >
        <Icon icon={Trash2} />
        Put away
      </button>
    </div>
  );
}

// everything owned and not placed: always in sight while building, one click picks a piece up.
function StorageTray({ controller }: { controller: HouseController }) {
  const s = useBuild(controller);
  const home = useSyncExternalStore(controller.subscribeHome, controller.getHome);
  const tray = useMemo(() => {
    const view = controller.build.drawerView();
    return view ? storageTray(HOUSE_CATALOG, view.inventory) : [];
  }, [controller, s.version, home]); // eslint-disable-line react-hooks/exhaustive-deps
  // (a bigger house leaves hundreds of the old one's free pieces behind
  const [showFree, setShowFree] = useState(false);
  if (tray.length === 0 || s.tool !== 'place') return null;
  const total = tray.reduce((n, e) => n + e.count, 0);
  const free = tray.reduce((n, e) => n + (e.free ? e.count : 0), 0);
  const shown = showFree ? tray : tray.filter((e) => !e.free);
  return (
    <div className="bd-tray" role="group" aria-label={`In storage: ${total}`}>
      <span className="bd-tray-title">
        In storage
        <span className="bd-chip-n">{total}</span>
      </span>
      <div className="bd-tray-list">
        {free > 0 && (
          <button
            type="button"
            className="ghost compact"
            aria-expanded={showFree}
            onClick={() => setShowFree((v) => !v)}
            {...tip('Furniture that came free with your houses', { side: 'top' })}
          >
            {showFree ? 'Hide free pieces' : `Show ${free} free ${free === 1 ? 'piece' : 'pieces'}`}
          </button>
        )}
        {shown.map((e) => (
          <button
            key={e.item.id}
            type="button"
            className="bd-tray-item"
            data-active={s.carrying?.itemId === e.item.id && !s.carrying.moving}
            onClick={() => controller.build.pickFromDrawer(e.item.id, e.uids[0] ?? null)}
            {...tip(`Place the ${e.item.name.toLowerCase()}`, { side: 'top' })}
          >
            <img src={assetUrl(`${e.item.thumbnail}.webp`)} alt="" draggable={false} />
            <span className="bd-tray-name">{e.item.name}</span>
            {e.count > 1 && <span className="bd-tray-n">({e.count})</span>}
            <span className="bd-tray-place">Place</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Warnings({ controller }: { controller: HouseController }) {
  const { warnings, headline } = useBuild(controller);
  if (warnings.length === 0 && !headline) return null;
  return (
    <div className="bd-warn" role="alert">
      <Icon icon={AlertTriangle} />
      <div>
        {headline && <strong>{headline}</strong>}
        {warnings.map((w, i) => (
          <p key={i}>{w.message}</p>
        ))}
      </div>
    </div>
  );
}

function Toolbar({ controller }: { controller: HouseController }) {
  const s = useBuild(controller);
  const blocked = s.warnings.length > 0;
  return (
    <div className="bd-bar" role="toolbar" aria-label="Build tools">
      <div className="bd-seg" role="group" aria-label="Tool">
        {(
          [
            ['place', 'Place', MousePointer2, 'Pick things up, move, turn'],
            ['paint', 'Paint', Paintbrush, 'Paint walls and floors with paints you own'],
            ['pin', 'Pins', Pin, 'Choose who works at which desk'],
          ] as const
        ).map(([id, label, icon, tooltip]) => (
          <button
            key={id}
            type="button"
            className="bd-tool"
            data-active={s.tool === id}
            aria-pressed={s.tool === id}
            onClick={() => controller.build.setTool(id)}
            {...tip(tooltip, { side: 'bottom' })}
          >
            <Icon icon={icon} />
            <span className="bd-tool-label">{label}</span>
          </button>
        ))}
      </div>
      <span className="bd-sep" aria-hidden="true" />
      <button
        type="button"
        className="ghost icon-button compact"
        disabled={!s.canUndo}
        aria-label="Undo"
        onClick={() => controller.build.undo('undo')}
        {...tip(s.undoLabel ? `Undo: ${s.undoLabel}` : 'Nothing to undo', {
          side: 'bottom',
          kbd: 'Ctrl+Z',
        })}
      >
        <Icon icon={Undo2} />
      </button>
      <button
        type="button"
        className="ghost icon-button compact"
        disabled={!s.canRedo}
        aria-label="Redo"
        onClick={() => controller.build.undo('redo')}
        {...tip(s.redoLabel ? `Redo: ${s.redoLabel}` : 'Nothing to redo', {
          side: 'bottom',
          kbd: 'Ctrl+Y',
        })}
      >
        <Icon icon={Redo2} />
      </button>
      <span className="bd-sep" aria-hidden="true" />
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label={s.tilt ? 'Plan view' : '3D view'}
        aria-pressed={s.tilt}
        onClick={() => controller.build.toggleTilt()}
        {...tip(s.tilt ? 'Back to the plan (straight down)' : 'Tilt the view to see it in 3D', {
          side: 'bottom',
          kbd: 'T',
        })}
      >
        <Icon icon={s.tilt ? MapIcon : Box} />
      </button>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Frame the floor"
        onClick={() => controller.build.frameFloor()}
        {...tip('Fit the whole floor in view', { side: 'bottom', kbd: 'F' })}
      >
        <Icon icon={Scan} />
      </button>
      <span className="bd-sep" aria-hidden="true" />
      <button
        type="button"
        className="ghost compact"
        onClick={() => controller.build.requestLeave()}
        {...tip('Leave without saving', { side: 'bottom', kbd: 'Esc' })}
      >
        Cancel
      </button>
      <button
        type="button"
        className="compact"
        disabled={s.saving || blocked}
        onClick={() => void controller.build.done()}
        {...tip(
          blocked ? 'Fix what is cut off first' : s.dirty ? 'Save the house' : 'Nothing changed',
          { side: 'bottom', kbd: 'Enter' },
        )}
      >
        <Icon icon={Check} />
        {s.saving ? 'Saving…' : s.dirty ? `Done (${s.changes})` : 'Done'}
      </button>
    </div>
  );
}

function FloorSwitcher({ controller }: { controller: HouseController }) {
  const s = useBuild(controller);
  if (s.floors.length < 2) return null;
  const takes = s.carrying && s.fit ? new Set(s.fit.levels) : null;
  return (
    <div className="bd-floors" role="group" aria-label="Floors">
      <span className="bd-floors-title">Editing</span>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Up one floor"
        onClick={() => controller.build.stepFloor(1)}
        {...tip(s.carrying ? 'Up one floor, carrying it' : 'Up one floor', {
          side: 'right',
          kbd: 'PgUp',
        })}
      >
        <Icon icon={ChevronUp} />
      </button>
      <div className="bd-floor-list">
        {s.floors.map((f) => (
          <button
            key={f.level}
            type="button"
            className="bd-floor"
            data-active={f.level === s.level}
            data-takes={takes ? takes.has(f.level) : undefined}
            aria-pressed={f.level === s.level}
            aria-label={`${f.name}: ${f.note}`}
            onClick={() => controller.build.setLevel(f.level)}
            {...tip(
              takes && !takes.has(f.level)
                ? `${f.note}. No room here takes the ${s.carrying?.name.toLowerCase()}.`
                : f.note,
              { side: 'right' },
            )}
          >
            <span className="bd-floor-label">{f.label}</span>
            <span className="bd-floor-name">{f.name}</span>
          </button>
        ))}
      </div>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Down one floor"
        onClick={() => controller.build.stepFloor(-1)}
        {...tip(s.carrying ? 'Down one floor, carrying it' : 'Down one floor', {
          side: 'right',
          kbd: 'PgDn',
        })}
      >
        <Icon icon={ChevronDown} />
      </button>
    </div>
  );
}

/** The keys that matter right now (in hand, something selected, or nothing) */
function keyHints(s: BuildUiState): [string, string][] {
  const floors: [string, string][] = s.floors.length > 1 ? [['PgUp/PgDn', 'floors']] : [];
  if (s.tool === 'paint') return [['Click', 'paint a room'], ['Esc', 'back'], ...floors];
  if (s.tool === 'pin') return [['Click', 'a desk'], ['Esc', 'back'], ...floors];
  if (s.carrying)
    return [
      ['Click', 'place'],
      ['Q/E', 'turn'],
      ['Wheel', 'turn'],
      ['Shift+Click', 'keep placing'],
      ...floors,
      ['Esc', s.carrying.moving ? 'put back' : 'cancel'],
    ];
  if (s.selection)
    return [
      ['Drag/M', 'move'],
      ['R', 'turn'],
      ['C', 'colour'],
      ['Ctrl+D', 'duplicate'],
      ['Del', 'store'],
      ['Ctrl+Z', 'undo'],
    ];
  return [
    ['Click', 'select'],
    ['Drag', 'move or pan'],
    ['Wheel', 'zoom'],
    ['T', '3D view'],
    ['F', 'fit floor'],
    ...floors,
  ];
}

function RoomNameChip({ controller }: { controller: HouseController }) {
  const { focusRoom, room, renaming } = useBuild(controller);
  if (!focusRoom) {
    return room ? (
      <span className="bd-room" {...tip('Click a room to rename it')}>
        {room.name}
      </span>
    ) : null;
  }
  if (renaming)
    return <RoomNameField key={focusRoom.id} controller={controller} room={focusRoom} />;
  return (
    <div className="bd-room-chip">
      <button
        type="button"
        className="bd-room-name"
        aria-label={`Rename ${focusRoom.name}`}
        onClick={() => controller.build.startRename()}
        {...tip('Rename this room')}
      >
        {focusRoom.name}
      </button>
      <button
        type="button"
        className="bd-room-btn"
        aria-label={`Rename ${focusRoom.name}`}
        onClick={() => controller.build.startRename()}
        {...tip('Rename')}
      >
        <Icon icon={Pencil} />
      </button>
      {focusRoom.renamed && (
        <button
          type="button"
          className="bd-room-btn"
          aria-label={`Reset to default name, ${focusRoom.defaultName}`}
          onClick={() => controller.build.resetRoomName(focusRoom.id)}
          {...tip(`Reset to default name (${focusRoom.defaultName})`)}
        >
          <Icon icon={RotateCcw} />
        </button>
      )}
    </div>
  );
}

function RoomNameField({ controller, room }: { controller: HouseController; room: RoomChip }) {
  const [value, setValue] = useState(room.name);
  const input = useRef<HTMLInputElement | null>(null);
  const finished = useRef(false);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const finish = (how: 'save' | 'cancel' | 'reset') => {
    if (finished.current) return;
    finished.current = true;
    if (how === 'save') controller.build.commitRename(room.id, value);
    else if (how === 'reset') controller.build.resetRoomName(room.id);
    else controller.build.cancelRename();
  };
  const id = `bd-room-input-${room.id}`;
  return (
    <div
      className="bd-room-edit"
      onBlur={(e) => {
        // leaving the field for its own Reset button is not leaving it
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) finish('save');
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        const action = roomFieldKey(e.key, e.target === input.current);
        if (!action) return;
        e.preventDefault();
        finish(action);
      }}
      onKeyUp={(e) => e.stopPropagation()}
    >
      <label className="bd-room-label" htmlFor={id}>
        Room name
      </label>
      <div className="bd-room-row">
        <input
          ref={input}
          id={id}
          className="bd-room-input"
          type="text"
          value={value}
          maxLength={ROOM_NAME_MAX}
          placeholder={room.defaultName}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${id}-hint`}
          onChange={(e) => setValue(e.target.value)}
        />
        {(room.renamed || value.trim() !== room.defaultName) && (
          <button
            type="button"
            className="bd-room-btn"
            onClick={() => finish('reset')}
            aria-label={`Reset to default name, ${room.defaultName}`}
            {...tip(`Reset to default name (${room.defaultName})`)}
          >
            <Icon icon={RotateCcw} />
          </button>
        )}
      </div>
      <span id={`${id}-hint`} className="bd-room-hint">
        Enter to keep, Esc to cancel. Empty goes back to {room.defaultName}.
      </span>
    </div>
  );
}

function useInsets(controller: HouseController, root: RefObject<HTMLDivElement | null>) {
  const s = useBuild(controller);
  const lastDrawer = useRef(s.drawerOpen);
  const framed = useRef(false);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const of = (sel: string) => el.querySelector(sel)?.getBoundingClientRect() ?? null;
      const drawer = of('.bd-drawer');
      const bar = of('.bd-bar');
      const floors = of('.bd-floors');
      controller.build.setInsets({
        left: floors ? Math.max(0, floors.right - box.left) : 0,
        right: drawer ? Math.max(0, box.right - drawer.left) : 0,
        top: bar ? Math.max(0, bar.bottom - box.top) : 0,
        bottom: Math.min(BOTTOM_RESERVE, box.height * 0.3),
      });
    };
    measure();
    if (!framed.current) {
      framed.current = true;
      controller.build.frameFloor(true);
    } else if (lastDrawer.current !== s.drawerOpen) {
      lastDrawer.current = s.drawerOpen;
      controller.build.frameFloor();
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const sel of ['.bd-drawer', '.bd-floors', '.bd-bar']) {
      const t = el.querySelector(sel);
      if (t) ro.observe(t);
    }
    return () => ro.disconnect();
  }, [controller, root, s.drawerOpen, s.floors.length]);
}

const BOTTOM_RESERVE = 150;

export function BuildHud({ controller }: { controller: HouseController }) {
  const s = useBuild(controller);
  const root = useRef<HTMLDivElement | null>(null);
  useInsets(controller, root);
  // a narrow window starts with the drawer folded away, so the room is not covered
  useEffect(() => {
    if (window.innerWidth < 1000) controller.build.setDrawerOpen(false);
  }, [controller]);
  const hints = keyHints(s);
  return (
    <div
      ref={root}
      className="bd"
      data-tool={s.tool}
      data-drawer={s.drawerOpen}
      role="region"
      aria-label="Build mode"
    >
      <Toolbar controller={controller} />
      <FloorSwitcher controller={controller} />
      <Warnings controller={controller} />
      <PinMarkers controller={controller} />
      <PinPicker controller={controller} />
      <div className="bd-bottom">
        <div className="bd-meter">
          <WalletChip variant="house" />
          {s.comfort && <ComfortBlock meter={s.comfort} detail />}
          <RoomNameChip controller={controller} />
        </div>
        <div className="bd-stack">
          <Notice controller={controller} />
          <HandBar controller={controller} />
          <SelectionBar controller={controller} />
          {s.tool === 'paint' && !s.paint && (
            <div className="bd-hint">
              Pick a paint in the drawer (Storage tab), then click a room.
            </div>
          )}
          <StorageTray controller={controller} />
          <div className="bd-keys" aria-hidden="true">
            {hints.map(([k, what]) => (
              <span key={k + what}>
                <kbd>{k}</kbd> {what}
              </span>
            ))}
          </div>
        </div>
      </div>
      <CatalogDrawer controller={controller} />
      {s.stale && (
        <div className="bd-stale" role="alert">
          The house was changed somewhere else. You can keep looking, but Done will not save over
          it.
        </div>
      )}
      {s.confirmLeave && (
        <ConfirmDialog
          title="Leave without saving?"
          lines={[
            `${s.changes} change${s.changes === 1 ? '' : 's'} will be thrown away. Nothing you own is lost: placed things go back to where they were.`,
          ]}
          confirmLabel="Leave without saving"
          cancelLabel="Keep building"
          danger
          store={controller.buildStore}
          onConfirm={() => controller.build.answerLeave(true)}
          onCancel={() => controller.build.answerLeave(false)}
        />
      )}
      {s.confirmReset && (
        <ConfirmDialog
          title={`Put the ${s.confirmReset.name.toLowerCase()} back?`}
          lines={[
            'It goes back to how it came: its starter furniture and its own colours. Whatever you placed there goes to your storage, nothing is sold or deleted.',
          ]}
          confirmLabel="Put it back"
          danger
          store={controller.buildStore}
          onConfirm={() =>
            void controller.build.resetRoom((s.confirmReset as { roomId: string }).roomId)
          }
          onCancel={() => controller.buildStore.set({ confirmReset: null })}
        />
      )}
    </div>
  );
}
