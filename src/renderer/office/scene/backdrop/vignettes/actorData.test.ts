import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACTOR_DATA, actorDataOf } from './actorData';
import { CATALOG } from './catalog';

const root = resolve(import.meta.dirname, '../../../../../..');
const dir = join(root, 'assets', 'environment', 'vignettes');
interface ActorJson {
  manifestId: string;
  engineSize: number;
  scale: number;
  clips: Record<string, { duration: number; loop: boolean }>;
  nodes: Record<string, string | string[]>;
  emissive: { materials: string[] };
  variants: unknown[];
  metrics?: { wheelRadius?: number };
}
const actors = readdirSync(dir)
  .filter((id) => existsSync(join(dir, id, `${id}.actor.json`)))
  .map((id) => JSON.parse(readFileSync(join(dir, id, `${id}.actor.json`), 'utf8')) as ActorJson);

describe('actors.runtime.json is in step with the actor files', () => {
  it('has every actor, with its engine size, clips, nodes, glowing materials, variants and wheels', () => {
    expect(Object.keys(ACTOR_DATA).sort()).toEqual(actors.map((a) => a.manifestId).sort());
    for (const a of actors) {
      const d = actorDataOf(a.manifestId)!;
      expect(d.engineSize, a.manifestId).toBe(a.engineSize);
      expect(d.scale, a.manifestId).toBe(a.scale);
      expect(Object.keys(d.clips).sort(), a.manifestId).toEqual(Object.keys(a.clips).sort());
      for (const [name, c] of Object.entries(a.clips)) {
        expect(d.clips[name]!.loop, `${a.manifestId} ${name}`).toBe(c.loop);
        expect(d.clips[name]!.duration, `${a.manifestId} ${name}`).toBeCloseTo(c.duration, 3);
      }
      expect(d.lit, a.manifestId).toEqual(a.emissive?.materials ?? []);
      expect(d.variants.length, a.manifestId).toBe(a.variants.length);
      expect(d.wheel?.radius, a.manifestId).toBe(a.metrics?.wheelRadius);
      const nodes = [...new Set(Object.values(a.nodes).flat())].sort();
      expect(d.nodes, a.manifestId).toEqual(nodes);
    }
  });

  it('measured a ground speed for the walking and running people and the walking giraffe and elephant', () => {
    for (const id of ['person', 'marshal', 'jogger', 'mail-carrier', 'giraffe', 'elephant']) {
      const d = actorDataOf(`environment/vignettes/${id}/${id}`)!;
      expect(d.clips.walk?.stride, `${id} walk`).toBeGreaterThan(0.3);
    }
    // a run covers more ground per second than a walk
    for (const id of ['person', 'jogger', 'giraffe']) {
      const d = actorDataOf(`environment/vignettes/${id}/${id}`)!;
      expect(d.clips.run!.stride!, id).toBeGreaterThan(d.clips.walk!.stride!);
    }
  });
});

describe('the vignettes that use the actors', () => {
  const uses = CATALOG.flatMap((v) =>
    v.actors.flatMap((a) =>
      typeof a.model === 'string' && actorDataOf(a.model) ? [{ v, a }] : [],
    ),
  );

  it('there are some (the 14 that waited for Blender models now run)', () => {
    expect(new Set(uses.map((u) => u.v.id)).size).toBeGreaterThanOrEqual(14);
  });

  it('play only clips the model has, and show or hide only nodes it has', () => {
    for (const { v, a } of uses) {
      const d = actorDataOf(a.model as string)!;
      for (const b of v.beats) {
        if (!('actor' in b) || b.actor !== a.id) continue;
        if ('clip' in b && b.clip)
          expect(Object.keys(d.clips), `${v.id}/${a.id}`).toContain(b.clip.name);
        for (const n of 'show' in b ? b.show : 'hide' in b ? b.hide : [])
          expect(d.nodes, `${v.id}/${a.id} node ${n}`).toContain(n);
      }
    }
  });

  it('are sized by the actor (engineSize), and carry no bulbs of their own where the model glows by itself', () => {
    for (const { a } of uses) {
      const d = actorDataOf(a.model as string)!;
      expect(a.size, a.id).toBe(d.engineSize);
      if (d.lit.length > 0) expect(a.lights ?? [], a.id).toEqual([]);
    }
  });

  it('a walking or running beat names a clip with a measured ground speed (so the feet do not slide), or the actor stands still', () => {
    for (const { v, a } of uses) {
      const d = actorDataOf(a.model as string)!;
      for (const b of v.beats) {
        if (!('actor' in b) || b.actor !== a.id || !('clip' in b) || !b.clip) continue;
        if (!/^(walk|run)$/.test(b.clip.name)) continue;
        // the giraffe, the elephant and the people have it; a model without it would play on the
        // clock instead
        expect(d.clips[b.clip.name]?.stride, `${v.id}/${a.id} ${b.clip.name}`).toBeGreaterThan(0);
      }
    }
  });
});
