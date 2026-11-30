import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LEGACY_VROID_SAMPLES } from '@shared/character';
import { openBetterSqlite } from './betterSqliteDriver';
import { insertAgent, listAgents, setCharacterId } from './agents';
import { latestVersion, migrations, runMigrations } from './migrations';
import type { Db } from './types';

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
});
afterEach(() => db.close());

const upTo18 = () => migrations.filter((m) => m.version <= 18);
const columns = () => db.all<{ name: string }>('PRAGMA table_info(agents)').map((c) => c.name);

function agent(id: string, characterId: string | null): void {
  db.run(
    'INSERT INTO agents (id, name, adapter, workspace_path, character_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, id, 'mock', `C:/w/${id}`, characterId, 1],
  );
}

describe('migration 19: how the character was chosen', () => {
  it('is the newest version, contiguous with 1 to 18, and adds the one nullable column', () => {
    expect(migrations.map((m) => m.version)).toEqual(
      Array.from({ length: migrations.length }, (_, i) => i + 1),
    );
    expect(latestVersion()).toBeGreaterThanOrEqual(19);
    expect(runMigrations(db)).toBe(latestVersion());
    expect(columns()).toContain('character_source');
    expect(
      db.all("SELECT type FROM pragma_table_info('agents') WHERE name = 'character_source'"),
    ).toEqual([{ type: 'TEXT' }]);
  });

  it('upgrades a version 18 database: every agent kept, the five VRoid samples marked random, everything else left unknown', () => {
    expect(runMigrations(db, upTo18())).toBe(18);
    agent('shino', 'shino');
    agent('vivi', 'vivi');
    agent('victoria', 'victoria');
    agent('vita', 'vita');
    agent('shibu', 'shibu');
    agent('theo', 'theo');
    agent('fumi', 'fumiriya');
    agent('mine', 'my-own-drop-in');
    agent('none', null);

    expect(runMigrations(db)).toBe(latestVersion());
    const rows = db.all<{
      id: string;
      character_id: string | null;
      character_source: string | null;
    }>('SELECT id, character_id, character_source FROM agents ORDER BY id');
    expect(rows).toHaveLength(9);
    for (const id of LEGACY_VROID_SAMPLES) {
      expect(rows.find((r) => r.character_id === id)?.character_source, id).toBe('random');
    }
    // not one of the samples: provenance stays unknown (the app reads that as the user's, so it is
    // never touched)
    for (const id of ['theo', 'fumi', 'mine', 'none']) {
      expect(rows.find((r) => r.id === id)?.character_source, id).toBeNull();
    }
    // nothing else changed
    expect(rows.map((r) => r.character_id)).toEqual(
      ['fumi', 'mine', 'none', 'shibu', 'shino', 'theo', 'victoria', 'vita', 'vivi'].map((id) =>
        id === 'fumi' ? 'fumiriya' : id === 'mine' ? 'my-own-drop-in' : id === 'none' ? null : id,
      ),
    );
  });

  it('does not overwrite a source that is already there, and only accepts the two values', () => {
    runMigrations(db);
    agent('a', 'shino');
    db.run("UPDATE agents SET character_source = 'owner' WHERE id = 'a'");
    expect(db.all("SELECT character_source FROM agents WHERE id = 'a'")).toEqual([
      { character_source: 'owner' },
    ]);
    expect(() => db.run("UPDATE agents SET character_source = 'maybe' WHERE id = 'a'")).toThrow();
  });

  it('saves and reads the source with the character', () => {
    runMigrations(db);
    insertAgent(db, {
      id: 'x',
      name: 'X',
      role: 'R',
      color: '#fff',
      voice: null,
      voiceMuted: false,
      workspacePath: 'C:/w/x',
      model: null,
      adapter: 'mock',
      permissionProfile: 'ask',
    });
    expect(listAgents(db, 'C:/w')[0]).toMatchObject({ characterId: null, characterSource: null });
    setCharacterId(db, 'x', 'theo', 'random');
    expect(listAgents(db, 'C:/w')[0]).toMatchObject({
      characterId: 'theo',
      characterSource: 'random',
    });
    // a caller that says nothing is the user picking
    setCharacterId(db, 'x', 'maya');
    expect(listAgents(db, 'C:/w')[0]).toMatchObject({
      characterId: 'maya',
      characterSource: 'owner',
    });
    // no character, no source
    setCharacterId(db, 'x', null, 'random');
    expect(listAgents(db, 'C:/w')[0]).toMatchObject({ characterId: null, characterSource: null });
  });
});
