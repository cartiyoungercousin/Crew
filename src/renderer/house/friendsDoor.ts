// The one door from Crew House to friends' houses (friends' lots, visitors, the invite flow).

import type { ComponentType } from 'react';
import type { CatalogLookup } from '@shared/home/layout';
import type { Neighborhood } from '@shared/house/neighborhood';
import type { HouseController } from './HouseController';
import type { HouseScene } from './HouseScene';
import type { BotNeighborhood } from './neighborhood/BotNeighborhood';
import type { CollisionWorld } from './player/CollisionWorld';
import type { CollisionPlan, StepSpec } from './player/collisionPlan';
import type { PlayerSnapshot } from './player/PlayerController';
import type { FurnitureLibrary } from './world/FurnitureLibrary';
import type { HouseWorld } from './world/HouseWorld';
import type { ModuleLibrary } from './world/ModuleLibrary';

export interface FriendStreetDeps {
  scene: HouseScene;
  world: HouseWorld;
  lib: ModuleLibrary;
  furniture: FurnitureLibrary;
  catalog: CatalogLookup;
  neighborhood: Neighborhood;
  base: Neighborhood;
  bots: () => BotNeighborhood | null;
  rebuilt: () => void;
}

export interface FriendStreetView {
  online: boolean;
  guestOf: { userId: string; login: string } | null;
  visitors: readonly { userId: string; login: string }[];
  lots: readonly {
    lotId: string;
    kind: 'friend' | 'bot' | 'empty';
    name: string;
    tier: string;
    state?: 'ready' | 'waiting' | 'unavailable' | undefined;
    online?: boolean | undefined;
  }[];
}

export interface FriendStreetPort {
  readonly store: {
    getState(): FriendStreetView;
    subscribe(listener: () => void): () => void;
    set(patch: { sayOpen?: boolean }): void;
  };
  onAskedToLeave: (() => void) | null;
  prime(): Promise<void>;
  start(): void;
  suspend(visible: boolean): void;
  dispose(): void;
  onFriendLot(): boolean;
  people(): { x: number; y: number; z: number }[];
  notify(text: string): void;
  askToLeave(userId: string): Promise<unknown>;
  gateOutside(userId: string): { x: number; z: number; yaw: number } | null;
  placeName(x: number, z: number, level: number): string | null;
  mergeInto(plan: CollisionPlan): StepSpec[];
  attachCollision(collision: CollisionWorld): void;
  update(
    dt: number,
    night: number,
    player: { snapshot: PlayerSnapshot; pitch: number; reduced: boolean; active: boolean },
    setGate: (id: string, closed: boolean) => void,
  ): void;
}

export function openFriendStreet(_deps: FriendStreetDeps): FriendStreetPort | null {
  return null;
}

export const FriendsOverlay: ComponentType<{ controller: HouseController }> | null = null;

export const requestInvite: (() => void) | null = null;
