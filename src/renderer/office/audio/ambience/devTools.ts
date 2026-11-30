import type { AudioSystem } from '../AudioSystem';
import {
  publishAmbient,
  currentAmbient,
  type AmbientKind,
  type AmbientSource,
} from './ambientSources';
import type { RenderResult, RenderScenario } from './offlineRender';

const PRODUCER = 'dev-inject';

export interface CrewAmbienceDev {
  set(kind: AmbientKind, level?: number, pan?: number): void;
  setAll(sources: readonly AmbientSource[]): void;
  remove(kind: AmbientKind): void;
  clear(): void;
  list(): readonly AmbientSource[];
  hour(hour: number | null): void;
  preview(): void;
  stats(): ReturnType<NonNullable<AudioSystem['ambience']>['stats']>;
  render(scenario: RenderScenario): Promise<RenderResult>;
}

export function installAmbienceDevTools(system: AudioSystem): () => void {
  let injected: AmbientSource[] = [];
  const publish = (): void => publishAmbient(PRODUCER, injected);
  const api: CrewAmbienceDev = {
    set(kind, level = 1, pan = 0) {
      injected = [...injected.filter((s) => s.kind !== kind), { kind, level, pan }];
      publish();
    },
    setAll(sources) {
      injected = [...sources];
      publish();
    },
    remove(kind) {
      injected = injected.filter((s) => s.kind !== kind);
      publish();
    },
    clear() {
      injected = [];
      publish();
    },
    list: () => currentAmbient(),
    hour(hour) {
      if (hour === null) delete window.__crewHour;
      else window.__crewHour = hour;
    },
    preview: () => system.previewAmbience(),
    stats: () => system.ambience?.stats() ?? null,
    async render(scenario) {
      const { renderScenario } = await import('./offlineRender');
      return renderScenario(scenario);
    },
  };
  window.__crewAmbience = api;
  return () => {
    injected = [];
    publish();
    if (window.__crewAmbience === api) delete window.__crewAmbience;
  };
}
