import type { OfficeController } from '../OfficeController';
import { offTrackStore } from '../../shared/offTrackStore';
import type { CharacterRegistry } from './registry';
import * as portraits from './characterPortrait';
import * as seatFit from './seatFit';

export function exposeDebugHandle(office: OfficeController, registry: CharacterRegistry): void {
  let enabled = import.meta.env.DEV;
  try {
    enabled ||=
      window.localStorage.getItem('crew.dev') === '1' ||
      window.localStorage.getItem('crew.debug') === '1';
  } catch {
    // storage blocked: no handle
  }
  if (!enabled) return;
  // The reach table is a plain object: tune it live from the console, then copy the numbers.
  Object.assign(window, {
    __office: office,
    __characters: registry,
    // the off-track alerts the office draws (a check can `.set([...])` a fixture list: nothing is
    // sent to main)
    __offTrack: offTrackStore,
    // the face portraits (characterPortrait.ts): request and read them for the roster contact sheet
    __portraits: portraits,
    __tune: {
      reach: seatFit.REACH_GOALS,
      // the seated skirt drape (skirtDrape.ts), loaded on demand: for probing a model's chains
      skirt: () => import('./skirtDrape'),
      // the desk-mode VRM chibi (overlay/scene/vrmMini.ts), loaded on demand: for the standalone
      // screenshot
      vrmMini: () => import('../../overlay/scene/vrmMini'),
      // full-body stills of roster characters (contactSheet.ts), for the cast contact sheets
      sheet: () => import('./contactSheet'),
      // filmstrips of animation refs on a character (clipStrip.ts), for the animation-depth contact
      // sheets
      clipStrip: () => import('./clipStrip'),
      // accessories (accessories.ts): measure a rig's head, rebuild an accessory with other numbers
      accessories: () => import('./accessories'),
    },
  });
}
