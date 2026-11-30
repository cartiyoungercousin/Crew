// The build-mode HUD (Crew House C8)

import { useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  MousePointer2,
  Paintbrush,
  Pin,
  Redo2,
  RotateCw,
  Trash2,
  Undo2,
  Users,
} from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { WalletChip } from '../../shared/beans/WalletChip';
import { assetUrl } from '../../shared/assets/AssetLoader';
import type { HouseController } from '../HouseController';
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

function SelectionBar({ controller }: { controller: HouseController }) {
  const { selection, tool } = useBuild(controller);
  if (!selection || tool === 'paint') return null;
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
        onClick={() => controller.build.rotate(false)}
        {...tip('Turn a quarter (Shift+R: 15 degrees)', { side: 'top', kbd: 'R' })}
      >
        <Icon icon={RotateCw} />
        Turn
      </button>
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
        {...tip('Back to your inventory (nothing is sold)', { side: 'top', kbd: 'Del' })}
      >
        <Icon icon={Trash2} />
        Put away
      </button>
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
            {label}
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
        {s.saving ? 'Saving...' : s.dirty ? `Done (${s.changes})` : 'Done'}
      </button>
    </div>
  );
}

function FloorPills({ controller }: { controller: HouseController }) {
  const s = useBuild(controller);
  if (s.floors.length < 2) return null;
  return (
    <div className="floor-strip bd-floors" role="group" aria-label="Floors">
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Up one floor"
        onClick={() => controller.build.stepFloor(1)}
        {...tip('Up one floor', { side: 'right', kbd: 'PgUp' })}
      >
        <Icon icon={ChevronUp} />
      </button>
      <div className="floor-list">
        {s.floors.map((f) => (
          <button
            key={f.level}
            type="button"
            className="floor-pill"
            data-active={f.level === s.level}
            aria-pressed={f.level === s.level}
            aria-label={f.note}
            onClick={() => controller.build.setLevel(f.level)}
            {...tip(f.note, { side: 'right' })}
          >
            {f.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Down one floor"
        onClick={() => controller.build.stepFloor(-1)}
        {...tip('Down one floor', { side: 'right', kbd: 'PgDn' })}
      >
        <Icon icon={ChevronDown} />
      </button>
    </div>
  );
}

export function BuildHud({ controller }: { controller: HouseController }) {
  const s = useBuild(controller);
  return (
    <div className="bd" data-tool={s.tool} role="region" aria-label="Build mode">
      <Toolbar controller={controller} />
      <FloorPills controller={controller} />
      <Warnings controller={controller} />
      <PinMarkers controller={controller} />
      <PinPicker controller={controller} />
      <div className="bd-bottom">
        <div className="bd-meter">
          <WalletChip variant="house" />
          {s.comfort && <ComfortBlock meter={s.comfort} detail />}
          {s.room && <span className="bd-room">{s.room.name}</span>}
        </div>
        <div className="bd-stack">
          {s.ghost && (
            <div className="bd-ghost" data-ok={s.ghost.ok} role="status">
              {s.carrying?.name}: {s.ghost.ok ? 'fits here' : (s.ghost.reason ?? 'does not fit')}
            </div>
          )}
          <Notice controller={controller} />
          <SelectionBar controller={controller} />
          {s.tool === 'paint' && !s.paint && (
            <div className="bd-hint">
              Pick a paint in the drawer (Owned tab), then click a room.
            </div>
          )}
        </div>
        <div className="bd-keys" aria-hidden="true">
          <kbd>R</kbd> turn <kbd>C</kbd> colour <kbd>Del</kbd> put away <kbd>Ctrl+Z</kbd> undo{' '}
          <kbd>PgUp</kbd>
          <kbd>PgDn</kbd> floors <kbd>Shift</kbd> keep placing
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
            'It goes back to how it came: its starter furniture and its own colours. Whatever you placed there goes to your inventory, nothing is sold or deleted.',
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
