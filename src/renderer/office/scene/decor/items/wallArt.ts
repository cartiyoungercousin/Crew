// Built-in pieces: wallArt (Cosmetics v2).

import type { ProcBuilder } from './kit';
import { archMirror, galleryTrio, ropeMirror, sunburstMirror, tapestry, worldMap } from './wallArtFrames';
import { craneMobile, cuckooClock, dartboardCabinet, dreamcatcher, roundClock, ukulele } from './wallArtObjects';
import { cubeShelves, pegboard, pictureLedge, trophyLedge } from './wallArtShelves';

export const WALLART_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  galleryTrio,
  worldMap,
  archMirror,
  ropeMirror,
  sunburstMirror,
  tapestry,
  ukulele,
  dreamcatcher,
  craneMobile,
  roundClock,
  cuckooClock,
  dartboardCabinet,
  cubeShelves,
  pictureLedge,
  trophyLedge,
  pegboard,
};
