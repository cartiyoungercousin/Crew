// wires the user's avatar into the office

import type { Vector3 } from 'three';
import type { Handoff } from '@shared/handoff';
import { ownerAvatarId } from '@shared/ownerAvatar';
import type { OwnerAction } from '@shared/ownerAction';
import { settingsStore } from '../../shared/settingsStore';
import type { CharacterActor } from '../character/CharacterActor';
import { characterRegistry } from '../character/registry';
import type { Carrier } from '../handoff/HandoffAnimator';
import type { Crowd } from '../scene/crowd';
import type { Rect } from '../scene/bubbleStack';
import type { DeskSlot, OfficeLayout } from '../scene/deskLayout';
import type { OfficeScene, Projected } from '../scene/OfficeScene';
import { OwnerAvatar, type OwnerEnv } from './OwnerAvatar';

export interface OwnerHostDeps {
  scene: OfficeScene;
  actorOf(agentId: string): CharacterActor | null;
  slotOf(agentId: string): DeskSlot | null;
  // Agents with something going on (for the idle "glance at the busy agents").
  busyAgents(): readonly string[];
}

// The id the hover machinery uses for "the pointer is on the user's avatar" (never a real agent
// id).
export const OWNER_HOVER_ID = '__owner__';

export class OwnerAvatarHost {
  private avatar: OwnerAvatar | null = null;
  private layout: OfficeLayout | null = null;
  private crowd: Crowd | null = null;
  private unsubscribeSettings: (() => void) | null = null;
  private unsubscribeRoster: (() => void) | null = null;
  private unsubscribeActions: (() => void) | null = null;
  private reducedMotion = false;
  private started = false;

  constructor(private readonly deps: OwnerHostDeps) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    this.unsubscribeSettings = settingsStore.subscribeChanges(() => this.applySettings());
    // A character the user added, edited or removed (Settings, the picker)
    this.unsubscribeRoster = characterRegistry.subscribe(() => this.applySettings());
    try {
      this.unsubscribeActions =
        window.crew?.onOwnerAction?.((action: OwnerAction) => this.avatar?.push(action)) ?? null;
    } catch {
      this.unsubscribeActions = null; // no bridge (a test page): the avatar just lounges
    }
  }

  attach(layout: OfficeLayout, crowd: Crowd): void {
    this.layout = layout;
    this.crowd = crowd;
    if (!this.avatar) {
      this.avatar = new OwnerAvatar(
        {
          parent: this.deps.scene.scene,
          labelLayer: this.deps.scene.labelLayer,
          shadowTexture: this.deps.scene.shadowTexture,
          characters: characterRegistry,
        },
        this.env(layout, crowd),
      );
      this.avatar.reducedMotion = this.reducedMotion;
    } else {
      this.avatar.setEnv(this.env(layout, crowd));
    }
    this.applySettings();
  }

  private env(layout: OfficeLayout, crowd: Crowd): OwnerEnv {
    const { actorOf, slotOf, busyAgents } = this.deps;
    return {
      layout,
      crowd,
      slotOf,
      nodAgent: (id) => {
        const actor = actorOf(id);
        if (!actor) return false;
        actor.nod();
        return true;
      },
      headOf: (id) => actorOf(id)?.headWorld ?? null,
      busyAgents,
      whiteboardX: () => layout.furniture.find((f) => f.kind === 'whiteboard')?.position.x ?? null,
    };
  }

  applySettings(): void {
    const avatar = this.avatar;
    if (!avatar) return;
    avatar.setShown(settingsStore.get('owner.showAvatar'));
    const id = ownerAvatarId(settingsStore.get('owner.avatar'));
    avatar.setCharacter(characterRegistry.get(id) ? id : null, characterRegistry.revisionOf(id));
    if (!characterRegistry.get(id)) {
      // The roster may not be loaded yet (or the user's file is gone): try again when it changes
      void characterRegistry.load().then(() => {
        const again = ownerAvatarId(settingsStore.get('owner.avatar'));
        if (this.avatar) this.avatar.setCharacter(characterRegistry.get(again) ? again : null);
      });
    }
  }

  setReducedMotion(on: boolean): void {
    this.reducedMotion = on;
    if (this.avatar) this.avatar.reducedMotion = on;
  }

  get active(): boolean {
    return this.avatar?.active ?? false;
  }

  update(dt: number, project: (world: Vector3, out: Projected) => void): void {
    const avatar = this.avatar;
    if (!avatar) return;
    avatar.update(dt, this.deps.scene.currentHour());
    avatar.projectLabels(project);
  }

  placeLabels(labels: readonly Rect[], viewport: { w: number; h: number }): void {
    this.avatar?.placeLabels(labels, viewport);
  }

  // Is the user's avatar under this screen point?
  hit(clientX: number, clientY: number): boolean {
    const avatar = this.avatar;
    if (!avatar) return false;
    return this.deps.scene.pick(clientX, clientY, avatar.pickTargets) !== null;
  }

  setHover(on: boolean): void {
    this.avatar?.setHover(on);
  }

  carrierFor(handoff: Handoff): Carrier | null {
    if (handoff.kind !== 'owner') return null;
    if (!settingsStore.get('owner.carriesHandoffs') || this.reducedMotion) return null;
    const avatar = this.avatar;
    // (hidden, or its model failed to load
    if (!avatar || !avatar.currentCharacterId || !avatar.present || avatar.taskActive) return null;
    return avatar;
  }

  describe(): ReturnType<OwnerAvatar['describe']> | null {
    return this.avatar?.describe() ?? null;
  }

  debugPush(action: OwnerAction): void {
    this.avatar?.push(action);
  }

  get currentLayout(): OfficeLayout | null {
    return this.layout;
  }

  get currentCrowd(): Crowd | null {
    return this.crowd;
  }

  dispose(): void {
    this.unsubscribeSettings?.();
    this.unsubscribeRoster?.();
    this.unsubscribeActions?.();
    this.avatar?.dispose();
    this.avatar = null;
  }
}
