import data from './actors.runtime.json';

export interface ActorClipData {
  duration: number;
  loop: boolean;
  stride?: number;
  approx?: boolean;
}

export interface ActorData {
  engineSize: number;
  scale: number;
  clips: Record<string, ActorClipData>;
  nodes: string[];
  lit: string[];
  variants: { id: string; name: string; materials: Record<string, string> }[];
  wheel?: { radius: number; sign: 1 | -1 };
}

export const ACTOR_DATA: Readonly<Record<string, ActorData>> = data as unknown as Record<
  string,
  ActorData
>;

export function actorDataOf(modelId: string): ActorData | null {
  return ACTOR_DATA[modelId] ?? null;
}
