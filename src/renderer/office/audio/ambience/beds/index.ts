import type { Kit } from '../graph';
import type { BedKind } from '../mixer';
import { CityBed, LeavesBed, RoomBed, WindBed } from './air';
import type { Bed } from './Bed';
import { FireBed } from './fire';
import { BirdsBed, InsectsBed } from './life';
import { FountainBed, RainBed, StreamBed, WaterfallBed, WavesBed } from './water';

export type { Bed, Window } from './Bed';

export function createBed(kind: BedKind, kit: Kit, destination: AudioNode): Bed {
  switch (kind) {
    case 'waterfall':
      return new WaterfallBed(kit, destination);
    case 'stream':
      return new StreamBed(kit, destination);
    case 'fountain':
      return new FountainBed(kit, destination);
    case 'rain':
      return new RainBed(kit, destination);
    case 'waves':
      return new WavesBed(kit, destination);
    case 'wind':
      return new WindBed(kit, destination);
    case 'leaves':
      return new LeavesBed(kit, destination);
    case 'city':
      return new CityBed(kit, destination);
    case 'birds':
      return new BirdsBed(kit, destination);
    case 'night-insects':
      return new InsectsBed(kit, destination);
    case 'fire':
      return new FireBed(kit, destination);
    case 'room':
      return new RoomBed(kit, destination);
  }
}
