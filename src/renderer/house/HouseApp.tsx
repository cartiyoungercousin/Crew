import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { HouseController } from './HouseController';
import { BoardPanel, BoardSide, GuideHint } from './ui/BoardPanel';
import { BuildHud } from './ui/BuildHud';
import { ChatPanel } from './ui/ChatPanel';
import { FloorStrip } from './ui/FloorStrip';
import { HouseMenu } from './ui/HouseMenu';
import { HousePanel } from './ui/HousePanel';
import { FriendsOverlay } from './friendsDoor';
import { NeighborhoodUi } from './ui/NeighborhoodUi';
import { ToolTray } from './ui/ToolTray';
import { PhotoAlbumPanel } from './photos/PhotoAlbumPanel';
import { PlayerHud } from './ui/PlayerHud';
import { PromptToast } from './ui/PromptToast';
import { BackToOffice } from './ui/BackToOffice';
import './house.css';
import './outside.css';

// Hidden this long, the house gives its GPU memory back.
export const RELEASE_AFTER_MS = 2 * 60 * 1000;

function isDebug(): boolean {
  try {
    const ls = window.localStorage;
    return ls.getItem('crew.' + 'houseDebug') === '1' || ls.getItem('crew.' + 'debugTools') === '1';
  } catch {
    return false;
  }
}

export function HouseApp({ visible }: { visible: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<HouseController | null>(null);
  const releaseTimer = useRef<number | null>(null);
  const [controller, setController] = useState<HouseController | null>(null);

  // create the controller on first need; release it after two minutes hidden
  useEffect(() => {
    if (visible) {
      if (releaseTimer.current !== null) {
        window.clearTimeout(releaseTimer.current);
        releaseTimer.current = null;
      }
      const host = hostRef.current;
      const labels = labelsRef.current;
      if (!controllerRef.current && host && labels) {
        const created = new HouseController(host, labels);
        controllerRef.current = created;
        if (import.meta.env.DEV || isDebug()) Object.assign(window, { __house: created });
        void created.start();
        setController(created);
      }
      controllerRef.current?.setVisible(true);
    } else if (controllerRef.current) {
      controllerRef.current.setVisible(false);
      releaseTimer.current ??= window.setTimeout(() => {
        releaseTimer.current = null;
        controllerRef.current?.dispose();
        controllerRef.current = null;
        setController(null);
      }, RELEASE_AFTER_MS);
    }
  }, [visible]);

  useEffect(
    () => () => {
      if (releaseTimer.current !== null) window.clearTimeout(releaseTimer.current);
      controllerRef.current?.dispose();
      controllerRef.current = null;
    },
    [],
  );

  return (
    <div className="house-stage" hidden={!visible} role="region" aria-label="Crew House">
      <div className="house-canvas-host" ref={hostRef} />
      <div className="label-layer house-labels" ref={labelsRef} />
      {controller && <HouseOverlay controller={controller} />}
    </div>
  );
}

function HouseOverlay({ controller }: { controller: HouseController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const hud = useSyncExternalStore(controller.hud.subscribe, controller.hud.getState);
  return (
    <>
      {state.building ? (
        <BuildHud controller={controller} />
      ) : (
        <>
          {/* The floor strip belongs to the map; walking has no work chrome */}
          {hud.ready && hud.mode === 'map' && !state.upgrading && (
            <FloorStrip controller={controller} state={state} />
          )}
          <PlayerHud controller={controller} />
        </>
      )}
      {!state.building && !state.upgrading && <HouseMenu controller={controller} />}
      {!state.building && !state.upgrading && <BackToOffice controller={controller} />}
      {!state.building && !state.upgrading && <NeighborhoodUi controller={controller} />}
      {!state.building && !state.upgrading && <ToolTray controller={controller} />}
      {FriendsOverlay && !state.building && !state.upgrading && (
        <FriendsOverlay controller={controller} />
      )}
      {state.panel && <HousePanel controller={controller} />}
      {state.board && <BoardPanel controller={controller} />}
      {state.chat && <ChatPanel controller={controller} />}
      {!state.building && <PhotoAlbumPanel controller={controller} />}
      {!state.building && !state.upgrading && <PromptToast controller={controller} />}
      {!state.building &&
        !state.upgrading &&
        hud.ready &&
        hud.mode === 'map' &&
        !state.board &&
        !state.chat && <BoardSide controller={controller} />}
      {!state.building && <GuideHint controller={controller} />}
      {state.upgrading && (
        <div className="house-upgrading" role="status">
          {state.upgrading.title}
        </div>
      )}
      <div className="house-veil" style={{ opacity: state.veil }} aria-hidden="true" />
      {!state.ready && <div className="house-loading">Opening your house…</div>}
      {state.error && <div className="house-error">{state.error}</div>}
    </>
  );
}
