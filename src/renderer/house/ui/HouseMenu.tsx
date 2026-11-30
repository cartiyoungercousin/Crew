// The house menu (Crew House C8, C9)

import { useSyncExternalStore } from 'react';
import {
  Album,
  ClipboardList,
  Footprints,
  Hammer,
  House,
  LogOut,
  Map as MapIcon,
  MessageCircle,
  ShoppingBag,
  Trees,
} from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { WalletChip } from '../../shared/beans/WalletChip';
import { openScreen } from '../../office/ui/screens/screenState';
import { needsYouCount } from '../chat/chatLogic';
import type { HouseController } from '../HouseController';
import { photoAlbum } from '../photos/PhotoAlbum';

export function HouseMenu({ controller }: { controller: HouseController }) {
  const hud = useSyncExternalStore(controller.hud.subscribe, controller.hud.getState);
  const board = useSyncExternalStore(
    controller.boardStore.subscribe,
    controller.boardStore.getState,
  );
  const needs = needsYouCount(board.rows);
  const friends = controller.friends;
  const ui = useSyncExternalStore(
    friends?.store.subscribe ?? (() => () => undefined),
    () => friends?.store.getState() ?? null,
  );
  if (!hud.ready) return null;
  const map = hud.mode === 'map';
  // a guest in a friend's house: only what applies there (my own chat, the street's panel, the map,
  // the way back)
  const guest = ui?.guestOf ?? null;
  return (
    <div className="hm" role="toolbar" aria-label="House menu" data-mode={hud.mode}>
      {!guest && (
        <>
          <button
            type="button"
            className="hm-btn"
            aria-label="Build"
            onClick={() => controller.enterBuild()}
            {...tip('Build: place, move, paint, pin work spots', { side: 'top', kbd: 'B' })}
          >
            <Icon icon={Hammer} />
          </button>
          <button
            type="button"
            className="hm-btn"
            aria-label="Shop"
            onClick={() => controller.enterBuild({ tab: 'shop' })}
            {...tip('Shop: buy furniture, plants and paint with Beans', { side: 'top', kbd: 'P' })}
          >
            <Icon icon={ShoppingBag} />
          </button>
          <button
            type="button"
            className="hm-btn"
            aria-label="House upgrades"
            onClick={() => controller.setPanel(!controller.getState().panel)}
            {...tip('Your house: upgrade, add rooms, fit out floors', { side: 'top', kbd: 'H' })}
          >
            <Icon icon={House} />
          </button>
        </>
      )}
      <button
        type="button"
        className="hm-btn"
        aria-label={needs > 0 ? `Chat, ${needs} need you` : 'Chat'}
        data-needs={needs > 0}
        onClick={() => controller.openChat()}
        {...tip('Chat: talk to any agent, no walking', { side: 'top', kbd: map ? 'Enter' : 'T' })}
      >
        <Icon icon={MessageCircle} />
        {needs > 0 && <span className="hm-badge">{needs}</span>}
      </button>
      {!guest && (
        <button
          type="button"
          className="hm-btn"
          aria-label="Crew board"
          onClick={() => controller.setBoard(!controller.getState().board)}
          {...tip('The board: what every agent is doing and where', { side: 'top', kbd: 'N' })}
        >
          <Icon icon={ClipboardList} />
        </button>
      )}
      {!guest && (
        <button
          type="button"
          className="hm-btn"
          aria-label="Photo album"
          onClick={() => photoAlbum().toggle()}
          {...tip('Photo album: your photos, and what hangs in the frames', {
            side: 'top',
            kbd: 'G',
          })}
        >
          <Icon icon={Album} />
        </button>
      )}
      <button
        type="button"
        className="hm-btn"
        aria-label="Neighborhood"
        disabled={!controller.bots}
        onClick={() => controller.bots?.setPanel(!controller.bots.store.getState().panel)}
        {...tip('Your street: the bot neighbours, and room for friends', { side: 'top' })}
      >
        <Icon icon={Trees} />
      </button>
      {guest && (
        <button
          type="button"
          className="hm-btn"
          aria-label="Back to my street"
          data-testid="leave-friend-house"
          onClick={() => controller.sendBackToStreet()}
          {...tip(`Back to my street: leave ${guest.login}’s house`, { side: 'top' })}
        >
          <Icon icon={LogOut} />
        </button>
      )}
      <span className="hm-sep" aria-hidden="true" />
      <WalletChip variant="toolbar" onClick={() => openScreen('wallet')} />
      <span className="hm-sep" aria-hidden="true" />
      <button
        type="button"
        className="hm-btn"
        aria-label={map ? 'Back to walking' : 'Map'}
        aria-pressed={map}
        onClick={() => controller.player?.toggleMap()}
        {...tip(map ? 'Back to walking' : 'The map: the house from above', {
          side: 'top',
          kbd: 'Tab',
        })}
      >
        <Icon icon={map ? Footprints : MapIcon} />
      </button>
    </div>
  );
}
