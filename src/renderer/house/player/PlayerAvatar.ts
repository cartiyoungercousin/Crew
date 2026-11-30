// The body of a person in the house who is not an agent (Crew House C6)

import type { Object3D } from 'three';
import type { AgentConfig } from '@shared/agent';
import { DEFAULT_OWNER_AVATAR, ownerAvatarId } from '@shared/ownerAvatar';
import { characterRegistry } from '../../office/character/registry';
import { describeRef } from '../../office/character/refs';
import { HouseActor } from '../agents/HouseActor';
import { EMOTES, type EmoteDef } from './emotes';
import type { PlayerSnapshot } from './PlayerController';

const OWNER_COLOR = '#E8A87C';

function configFor(id: string, name: string, characterId: string | null): AgentConfig {
  return {
    id,
    name,
    role: '',
    color: OWNER_COLOR,
    voice: null,
    voiceMuted: true,
    workspacePath: '',
    model: null,
    adapter: 'mock',
    permissionProfile: 'ask',
    characterId,
  };
}

export class PlayerAvatar {
  readonly actor: HouseActor;
  private lastX = NaN;
  private lastZ = NaN;
  private emote: { id: string; until: number } | null = null;
  private currentPose = '';
  private shown = false;
  private disposed = false;

  constructor(
    parent: Object3D,
    readonly id: string,
    name: string,
    onReady?: () => void,
  ) {
    // The avatar's own name label and approval bubble are never shown: they live in a detached
    // layer.
    const layer = document.createElement('div');
    this.actor = new HouseActor(id, configFor(id, name, null), parent, layer, {
      allow: () => undefined,
      deny: () => undefined,
      openInOffice: () => undefined,
    });
    this.actor.label.setVisible(false);
    this.actor.onReady = () => onReady?.();
  }

  async setCharacter(setting: string): Promise<void> {
    await characterRegistry.load().catch(() => undefined);
    if (this.disposed) return;
    const wanted = ownerAvatarId(setting);
    const id = characterRegistry.get(wanted) ? wanted : DEFAULT_OWNER_AVATAR;
    await this.actor.setCharacter(characterRegistry.get(id) ? id : null);
  }

  get ready(): boolean {
    return this.actor.ready;
  }

  get report(): { ready: boolean; playing: string | null; pose: string; emote: string | null } {
    return {
      ready: this.actor.ready,
      playing: this.actor.playing,
      pose: this.currentPose,
      emote: this.emote?.id ?? null,
    };
  }

  setVisible(visible: boolean): void {
    this.shown = visible;
    this.actor.setVisible(visible);
  }

  /** Start an emote now; `now` is the frame's clock (ms) */
  playEmote(def: EmoteDef, now: number): void {
    if (!def.ref) return;
    this.emote = { id: def.id, until: now + def.seconds * 1000 };
    this.currentPose = '';
    this.actor.playRef(def.ref, 0.15);
  }

  lean(roll: number): void {
    this.actor.group.rotation.order = 'YXZ';
    this.actor.group.rotation.z = roll;
  }

  get emoting(): boolean {
    return this.emote !== null;
  }

  stopEmote(): void {
    this.emote = null;
    this.currentPose = '';
  }

  show(s: PlayerSnapshot, dt: number, now: number): void {
    const a = this.actor;
    if (this.emote && now >= this.emote.until) this.stopEmote();
    a.place(s.x, s.y, s.z, s.yaw);
    a.level = s.level;
    const moved = Number.isNaN(this.lastX) ? 0 : Math.hypot(s.x - this.lastX, s.z - this.lastZ);
    this.lastX = s.x;
    this.lastZ = s.z;
    const pose = this.emote ? 'emote' : s.pose;
    const surface = typeof s.detail === 'number' ? s.detail : 0;
    const key = `${pose}:${surface}`;
    if (key !== this.currentPose || pose === 'walk' || pose === 'jog') {
      if (pose === 'sit') {
        a.setStance('sit', surface > 0.05 ? surface : 0.45);
        a.playRef(a.hasLibraryClip('Sitting_Idle_Loop') ? 'clip:Sitting_Idle_Loop' : 'idle');
      } else if (pose === 'lie') {
        a.setStance('lie', surface > 0.05 ? surface : 0.45);
        a.playRef('idle');
      } else if (pose === 'emote') {
        a.setStance('stand');
        // the clip is already playing (playEmote)
      } else {
        a.setStance('stand');
        if (pose === 'jog') {
          a.playRef(a.hasLibraryClip('Jog_Fwd_Loop') ? 'clip:Jog_Fwd_Loop' : 'run');
        } else if (pose === 'walk') {
          a.playRef(a.hasLibraryClip('Walk_Loop') ? 'clip:Walk_Loop' : 'walk');
        } else {
          a.playRef('idle');
        }
      }
      this.currentPose = key;
    }
    a.walked(moved, pose === 'jog');
    a.update(dt);
    if (this.shown) a.finish(dt);
  }

  static lengthOf(def: EmoteDef): number {
    if (!def.ref) return def.seconds;
    const info = describeRef(def.ref, characterRegistry.clips);
    return info && info.oneShot ? Math.min(def.seconds, info.duration) : def.seconds;
  }

  dispose(): void {
    this.disposed = true;
    this.actor.dispose();
  }
}

export { EMOTES };
