import { validateCharacterDef, type CharacterDef, type RosterEntry } from '@shared/character';
import type { UserCharacterFile } from '@shared/ipc';
import { assetLoader, assetUrl, type AssetLoader } from '../../shared/assets/AssetLoader';
import { fetchBytes, type VrmLoadStats } from './vrmLoad';
import { settingsStore } from '../../shared/settingsStore';
import { ClipLibrary } from './clipLibrary';
import { loadVrm, type LoadVrmOptions } from './VrmRig';
import type { CharacterRig } from './CharacterRig';
import type { LicenseSummary } from './vrmLicense';
import { glbStats, GlbHumanRig, parseGlb, type GlbLoadStats } from './GlbHumanRig';
import { AnimalRig } from './animal/AnimalRig';
import { applyVariantTints } from './variantTint';
import { dressRig, type AccessoryHandle } from './accessories';
import { effectiveTints } from './personality';

export type LoadRigOptions = Omit<LoadVrmOptions, 'def'> & { variant?: number };

export interface RosterCharacter {
  def: CharacterDef;
  source: 'bundled' | 'user';
  modelUrl: string;
  // Can this character ship in a public release (bundled ones: from the manifest; user files:
  // never).
  shippable: boolean;
  /** Licence note from the manifest (assets tooling only: no screen shows it) */
  note?: string;
}

export interface RegistryDeps {
  loader: Pick<AssetLoader, 'manifest' | 'loadGltf'>;
  fetchJson(url: string): Promise<unknown>;
  listUserCharacters(): Promise<UserCharacterFile[]>;
  watchUserCharacters(listener: () => void): () => void;
  warn(message: string): void;
}

function defaultDeps(): RegistryDeps {
  return {
    loader: assetLoader,
    fetchJson: async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    },
    listUserCharacters: () =>
      typeof window !== 'undefined' && typeof window.crew?.listUserCharacters === 'function'
        ? window.crew.listUserCharacters()
        : Promise.resolve([]),
    watchUserCharacters: (listener) =>
      typeof window !== 'undefined' && typeof window.crew?.onCharactersChanged === 'function'
        ? window.crew.onCharactersChanged(listener)
        : () => undefined,
    warn: (message) => console.warn(message),
  };
}

export function toRosterEntry(c: RosterCharacter): RosterEntry {
  return {
    id: c.def.id,
    name: c.def.name,
    tagline: c.def.tagline,
    bio: c.def.bio,
    group: c.def.group,
    rig: c.def.rig,
    accent: c.def.accent,
    source: c.source,
  };
}

export interface LoadedCharacter {
  rig: CharacterRig;
  stats: VrmLoadStats | GlbLoadStats;
  license?: LicenseSummary;
  // the signature accessory this roster character wears (personality.ts), or null/absent
  accessory?: AccessoryHandle | null;
}

export class CharacterRegistry {
  private readonly deps: RegistryDeps;
  private readonly byId = new Map<string, RosterCharacter>();
  private ready: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();
  readonly clips: ClipLibrary;
  readonly stats = new Map<string, VrmLoadStats | GlbLoadStats>();
  private readonly signatures = new Map<string, string>();
  private readonly revisions = new Map<string, number>();

  constructor(deps: Partial<RegistryDeps> = {}) {
    this.deps = { ...defaultDeps(), ...deps };
    this.clips = new ClipLibrary(this.deps.loader as Pick<AssetLoader, 'loadGltf'>);
    // A character added, edited or removed in Settings or the picker (in any window) is picked up
    // without a restart
    this.deps.watchUserCharacters(() => {
      if (this.ready) void this.refresh();
    });
  }

  loadRoster(): Promise<void> {
    this.ready ??= this.scan();
    return this.ready;
  }

  load(): Promise<void> {
    void this.clips.load();
    return this.loadRoster();
  }

  /** scan again (a character was dropped into the user's folder) */
  refresh(): Promise<void> {
    this.ready = this.scan();
    return this.ready;
  }

  private async scan(): Promise<void> {
    const found = new Map<string, RosterCharacter>();
    const manifest = await this.deps.loader.manifest();
    for (const entry of manifest?.entries ?? []) {
      if (
        entry.kind !== 'character' ||
        entry.status !== 'ok' ||
        !(entry.path.endsWith('.vrm') || entry.path.endsWith('.glb'))
      )
        continue;
      const folder = entry.path.slice(0, entry.path.lastIndexOf('/'));
      const id = folder.split('/').pop() ?? '';
      const defUrl = assetUrl(`${folder}/${id}.char.json`);
      try {
        const result = validateCharacterDef(await this.deps.fetchJson(defUrl), id);
        if (!result.ok) {
          this.deps.warn(
            `[crew] character "${id}" has a bad definition: ${result.errors.join('; ')}`,
          );
          continue;
        }
        found.set(id, {
          def: result.def,
          source: 'bundled',
          modelUrl: assetUrl(`${folder}/${result.def.model}`),
          shippable: entry.shippable,
          note: entry.note,
        });
      } catch (error) {
        this.deps.warn(
          `[crew] character "${id}" has no readable definition (${error instanceof Error ? error.message : String(error)})`,
        );
      }
    }
    try {
      for (const file of await this.deps.listUserCharacters()) {
        const result = validateCharacterDef(file.def, file.id);
        if (!result.ok) {
          this.deps.warn(`[crew] dropped-in character "${file.id}": ${result.errors.join('; ')}`);
          continue;
        }
        if (found.has(result.def.id)) continue; // a bundled character wins over a copy with its id
        found.set(result.def.id, {
          def: result.def,
          source: 'user',
          modelUrl: assetUrl(`user/${file.id}/${result.def.model}`),
          shippable: false,
        });
      }
    } catch (error) {
      this.deps.warn(`[crew] could not list dropped-in characters: ${String(error)}`);
    }
    this.byId.clear();
    for (const [id, c] of found) this.byId.set(id, c);
    for (const id of [...this.signatures.keys()]) if (!found.has(id)) this.signatures.delete(id);
    for (const [id, c] of found) {
      if (!c.def.custom) continue;
      const signature = JSON.stringify(c.def);
      const before = this.signatures.get(id);
      if (before !== undefined && before !== signature)
        this.revisions.set(id, (this.revisions.get(id) ?? 0) + 1);
      this.signatures.set(id, signature);
    }
    for (const l of this.listeners) l();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  list(): RosterCharacter[] {
    return [...this.byId.values()].sort(
      (a, b) =>
        Number(a.source === 'user') - Number(b.source === 'user') ||
        a.def.name.localeCompare(b.def.name),
    );
  }

  revisionOf(id: string | null | undefined): number {
    return id ? (this.revisions.get(id) ?? 0) : 0;
  }

  get(id: string | null | undefined): RosterCharacter | null {
    return id ? (this.byId.get(id) ?? null) : null;
  }

  async loadRig(id: string, requested: LoadRigOptions = {}): Promise<LoadedCharacter | null> {
    const { variant, ...options } = requested;
    const loaded = await this.loadCanonical(id, options);
    if (loaded) {
      // The rig owns its materials (a model is parsed per load), so this tint is this rig's alone
      const tints = effectiveTints(this.get(id)?.def, variant);
      if (tints) applyVariantTints(loaded.rig.root, tints);
      if (!options.mini && !options.size && !this.get(id)?.def.custom)
        loaded.accessory = dressRig(loaded.rig, id);
    }
    return loaded;
  }

  private async loadCanonical(
    id: string,
    options: Omit<LoadVrmOptions, 'def'>,
  ): Promise<LoadedCharacter | null> {
    const character = this.get(id);
    if (!character) return null;
    try {
      const { buffer, ms } = await fetchBytes(character.modelUrl);
      if (character.def.kind === 'glb') return await this.loadGlb(character, buffer, ms, options);
      // "Graphics: low" halves every texture (about a quarter of the memory per character)
      const low = settingsStore.get('graphics.quality') !== 'high';
      const sized: LoadVrmOptions = {
        maxTextureSize: low ? 512 : 1024,
        detailTextureSize: low ? 256 : 512,
        ...options,
      };
      const loaded = await loadVrm(buffer, { ...sized, def: character.def }, ms);
      if (!options.mini) this.stats.set(id, loaded.stats);
      return loaded;
    } catch (error) {
      this.deps.warn(
        `[crew] could not load character "${id}": ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  private async loadGlb(
    character: RosterCharacter,
    buffer: ArrayBuffer,
    fetchMs: number,
    options: Omit<LoadVrmOptions, 'def'>,
  ): Promise<LoadedCharacter> {
    const t0 = performance.now();
    const gltf = await parseGlb(buffer);
    const stats = glbStats(gltf, buffer.byteLength, fetchMs, performance.now() - t0);
    const def = character.def;
    const rig: CharacterRig =
      def.rig === 'quadruped'
        ? new AnimalRig(gltf, { def, size: options.size })
        : new GlbHumanRig(gltf, { def, size: options.size }, stats);
    if (!options.mini) this.stats.set(def.id, stats);
    return { rig, stats };
  }
}

export const characterRegistry = new CharacterRegistry();

/** What an actor needs from the roster (a fake in tests) */
export type CharacterHost = Pick<CharacterRegistry, 'get' | 'loadRig' | 'clips'> &
  Partial<Pick<CharacterRegistry, 'loadRoster'>>;
