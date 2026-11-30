import type { AgentState } from '@shared/agent';
import { variantCount, type CharacterSource } from '@shared/character';
import { ownerAvatarId } from '@shared/ownerAvatar';
import { settingsStore } from '../../shared/settingsStore';
import { resolveVariants } from './castVariants';
import type { CharacterActor } from './CharacterActor';
import { ENTRANCE_STAGGER } from './entrance';
import {
  assignCharacters,
  drawPool,
  rerollCharacter,
  stableSessionPicks,
  type PoolCharacter,
} from './assign';
import type { CharacterRegistry } from './registry';
import { pickerGroupOf } from './rosterGroups';

export interface DirectorDeps {
  actor(agentId: string): CharacterActor | null;
  agents(): readonly AgentState[];
  windowOnly?(): readonly AgentState[];
  hasCustomRig(agentId: string): boolean;
  /** resolves once the user's saved VRM (if any) has been tried for this agent */
  settled(agentId: string): Promise<void>;
  save(agentId: string, characterId: string | null, source?: CharacterSource): Promise<void>;
  now(): number;
}

export class CharacterDirector {
  private started = false;
  private readonly shown = new Set<string>();
  private nextEntranceAt = 0;
  private reshuffled = false;
  private disposed = false;
  private unsubscribeSettings: (() => void) | null = null;

  constructor(
    private readonly registry: CharacterRegistry,
    private readonly deps: DirectorDeps,
  ) {}

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    settingsStore.start();
    await this.registry.load();
    if (this.disposed) return;
    this.unsubscribeSettings = settingsStore.subscribeChanges(() => this.ensureAssigned());
    this.registry.subscribe(() => {
      this.ensureAssigned();
      // A custom character was edited (its height, facing...) or removed: whoever wears it is
      // dressed again
      for (const agent of this.deps.agents()) if (this.wearsCustom(agent)) this.apply(agent);
    });
    this.ensureAssigned();
    for (const agent of this.deps.agents()) this.apply(agent);
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribeSettings?.();
  }

  private get ready(): boolean {
    return this.started && this.registry.list().length > 0;
  }

  private pool(): PoolCharacter[] {
    return this.registry.list().map((c) => ({
      id: c.def.id,
      source: c.source,
      inRandomPool: c.def.inRandomPool,
      group: pickerGroupOf(c),
    }));
  }

  private readonly pending = new Map<string, string>();
  private assignQueued = false;
  private queueAssign(): void {
    if (this.assignQueued) return;
    this.assignQueued = true;
    queueMicrotask(() => {
      this.assignQueued = false;
      if (!this.disposed) this.ensureAssigned();
    });
  }

  ensureAssigned(): void {
    if (!this.ready) return;
    const reshuffle = settingsStore.get('characters.reshuffle') && !this.reshuffled;
    this.reshuffled = true;
    const everyone = this.deps.agents();
    const sessions = everyone.filter((a) => a.config.adapter === 'external' && a.config.external);
    const own = everyone.filter((a) => !sessions.includes(a));
    const roster = this.pool();
    const excluded = settingsStore.get('characters.excluded');
    const accepted = settingsStore.get('characters.accepted');
    const included = settingsStore.get('characters.included');
    const avatar = ownerAvatarId(settingsStore.get('owner.avatar'));
    const used = new Map<string, number>([[avatar, 1]]);
    for (const a of own) {
      const id = a.config.characterId ?? this.pending.get(a.config.id);
      if (id) used.set(id, (used.get(id) ?? 0) + 1);
    }
    const stable = stableSessionPicks(
      sessions.map((a) => ({
        id: a.config.id,
        sessionId: a.config.external?.sessionId ?? a.config.id,
        characterId: a.config.characterId ?? this.pending.get(a.config.id),
      })),
      drawPool(roster, excluded, accepted, included),
      new Set(roster.map((c) => c.id)),
      used,
    );
    const picks = assignCharacters({
      agents: own.map((a) => ({
        id: a.config.id,
        characterId: a.config.characterId ?? this.pending.get(a.config.id),
      })),
      roster,
      excluded,
      favorites: settingsStore.get('characters.favorites'),
      accepted,
      included,
      reserved: [avatar, ...stable.worn],
      reshuffle,
    });
    for (const [id, character] of stable.picks) picks.set(id, character);
    for (const [agentId, characterId] of picks) {
      this.pending.set(agentId, characterId);
      void this.deps.save(agentId, characterId, 'random').catch((error) => {
        this.pending.delete(agentId); // let a later pass try again
        console.warn('[crew] could not save the character choice', error);
      });
    }
  }

  apply(agent: AgentState): void {
    if (!this.started) return;
    const actor = this.deps.actor(agent.config.id);
    if (!actor || this.deps.hasCustomRig(agent.config.id)) return;
    const wanted = agent.config.characterId ?? null;
    if (wanted !== null) this.pending.delete(agent.config.id);
    if (wanted === null && !this.pending.has(agent.config.id)) {
      // Nothing to show yet: draw one (batched, so a burst of new agents is assigned together)
      if (this.registry.list().length > 0) this.queueAssign();
      return;
    }
    if (wanted === null) return; // a choice is on its way
    this.syncVariants();
    const revision = this.registry.revisionOf(wanted);
    if (
      actor.currentCharacterId === wanted &&
      (this.revisionWorn.get(agent.config.id) ?? 0) === revision
    )
      return;
    if (actor.currentCharacterId === wanted) actor.forgetCharacter(); // edited since it was put on: load it again
    this.revisionWorn.set(agent.config.id, revision);
    if (!this.registry.get(wanted)) {
      // Saved character no longer exists (a removed drop-in): draw a new one
      void this.deps.save(agent.config.id, null);
      return;
    }
    const id = agent.config.id;
    void this.deps.settled(id).then(() => {
      if (this.disposed || this.deps.hasCustomRig(id)) return;
      const a = this.deps.actor(id);
      if (!a) return;
      const first = !this.shown.has(id);
      this.shown.add(id);
      a.setCharacter(
        wanted,
        first ? 'enter' : 'swap',
        first ? this.entranceDelay() : 0,
        this.variantOf(id),
      );
    });
  }

  private variants(): ReadonlyMap<string, number> {
    const agents = this.dressedAgents()
      .filter((a) => !!a.config.characterId)
      .map((a) => ({
        id: a.config.id,
        characterId: a.config.characterId,
        room: a.config.roomId ?? null,
      }));
    const reserved = [ownerAvatarId(settingsStore.get('owner.avatar'))];
    const counts = new Map(this.registry.list().map((c) => [c.def.id, variantCount(c.def)]));
    const key = `${reserved.join()}#${[...counts].join(';')}#${agents
      .map((a) => `${a.id}:${a.characterId}:${a.room ?? ''}`)
      .join(',')}`;
    if (this.variantKey !== key) {
      this.variantKey = key;
      this.variantCache = resolveVariants({ agents, reserved, variantCounts: counts });
    }
    return this.variantCache;
  }

  private dressedAgents(): readonly AgentState[] {
    const extra = this.deps.windowOnly?.() ?? [];
    return extra.length === 0 ? this.deps.agents() : [...this.deps.agents(), ...extra];
  }

  private readonly revisionWorn = new Map<string, number>();

  private wearsCustom(agent: AgentState): boolean {
    const id = agent.config.characterId;
    return !!id && !!this.registry.get(id)?.def.custom;
  }

  private variantKey = '';
  private variantCache: ReadonlyMap<string, number> = new Map();

  // The variant this agent wears (0 = its character's own look).
  variantOf(agentId: string): number {
    return this.variants().get(agentId) ?? 0;
  }

  private syncVariants(): void {
    const variants = this.variants();
    for (const agent of this.dressedAgents()) {
      const actor = this.deps.actor(agent.config.id);
      if (!actor || this.deps.hasCustomRig(agent.config.id)) continue;
      if (actor.currentCharacterId !== (agent.config.characterId ?? null)) continue;
      actor.setVariant(variants.get(agent.config.id) ?? 0);
    }
  }

  forgetShown(agentId: string): void {
    this.shown.delete(agentId);
  }

  holdEntrances(ms: number): void {
    this.nextEntranceAt = Math.max(this.nextEntranceAt, this.deps.now() + ms);
  }

  private entranceDelay(): number {
    const now = this.deps.now();
    const at = Math.max(now, this.nextEntranceAt);
    this.nextEntranceAt = at + ENTRANCE_STAGGER * 1000;
    return (at - now) / 1000;
  }

  async reroll(agentId: string): Promise<string | null> {
    const agents = this.deps.agents();
    const current = agents.find((a) => a.config.id === agentId)?.config.characterId ?? null;
    const others = agents
      .filter((a) => a.config.id !== agentId)
      .map((a) => a.config.characterId)
      .filter((id): id is string => !!id);
    others.push(ownerAvatarId(settingsStore.get('owner.avatar'))); // the user's own avatar is taken too
    const next = rerollCharacter(
      current,
      others,
      this.pool(),
      settingsStore.get('characters.excluded'),
      settingsStore.get('characters.accepted'),
      settingsStore.get('characters.included'),
    );
    if (next) await this.deps.save(agentId, next, 'random');
    return next;
  }

  async choose(agentId: string, characterId: string): Promise<void> {
    if (!this.registry.get(characterId)) return;
    await this.deps.save(agentId, characterId, 'owner');
  }
}
