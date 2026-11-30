// A tiny versioned migration runner

import { randomUUID } from 'node:crypto';
import { LEGACY_VROID_SAMPLES } from '@shared/character';
import { groupAgentsIntoRooms } from '@shared/rooms';
import { serializeDefinition, v1StepsToV2 } from '@shared/workflowDefinition';
import type { Db } from './types';

export interface Migration {
  version: number;
  name: string;
  sql: string;
  foreignKeysOff?: boolean;
  after?: (db: Db) => void;
}

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
      CREATE TABLE agents (
        id             TEXT PRIMARY KEY,
        name           TEXT NOT NULL,
        role           TEXT NOT NULL DEFAULT '',
        color          TEXT NOT NULL DEFAULT '#888888',
        voice          TEXT,
        workspace_path TEXT,
        model          TEXT,
        created_at     INTEGER NOT NULL            -- epoch milliseconds
      );

      CREATE TABLE workspaces (
        id         TEXT PRIMARY KEY,
        path       TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE messages (
        id         TEXT PRIMARY KEY,
        agent_id   TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        role       TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
        content    TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_messages_agent ON messages (agent_id, created_at);

      CREATE TABLE settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE tool_permissions (
        id             TEXT PRIMARY KEY,
        workspace_path TEXT NOT NULL,
        tool_name      TEXT NOT NULL,
        created_at     INTEGER NOT NULL,
        UNIQUE (workspace_path, tool_name)
      );
    `,
  },
  {
    version: 2,
    name: 'agents: adapter kind and saved VRM path',
    sql: `
      ALTER TABLE agents ADD COLUMN adapter  TEXT NOT NULL DEFAULT 'mock';
      ALTER TABLE agents ADD COLUMN vrm_path TEXT;
    `,
  },
  {
    version: 3,
    name: 'agents: CLI session id and permission profile; CLI path override setting',
    sql: `
      ALTER TABLE agents ADD COLUMN session_id TEXT;
      ALTER TABLE agents ADD COLUMN permission_profile TEXT NOT NULL DEFAULT 'read_only';
      -- Optional override for where the claude executable is. '' means "no override, auto-detect".
      INSERT OR IGNORE INTO settings (key, value) VALUES ('claude_cli_path', '');
    `,
  },
  {
    version: 4,
    name: 'live approvals: permission profiles are now ask / read_only, default ask',
    foreignKeysOff: true,
    sql: `
      -- Rebuild agents so the permission_profile column default becomes 'ask' (same column order).
      CREATE TABLE agents_new (
        id                 TEXT PRIMARY KEY,
        name               TEXT NOT NULL,
        role               TEXT NOT NULL DEFAULT '',
        color              TEXT NOT NULL DEFAULT '#888888',
        voice              TEXT,
        workspace_path     TEXT,
        model              TEXT,
        created_at         INTEGER NOT NULL,
        adapter            TEXT NOT NULL DEFAULT 'mock',
        vrm_path           TEXT,
        session_id         TEXT,
        permission_profile TEXT NOT NULL DEFAULT 'ask'
      );
      INSERT INTO agents_new
        (id, name, role, color, voice, workspace_path, model, created_at, adapter, vrm_path,
         session_id, permission_profile)
      SELECT id, name, role, color, voice, workspace_path, model, created_at, adapter, vrm_path,
             session_id,
             -- Phase 2's "can edit without asking" becomes "ask me first". read_only stays read_only.
             CASE permission_profile WHEN 'read_only' THEN 'read_only' ELSE 'ask' END
      FROM agents;
      DROP TABLE agents;
      ALTER TABLE agents_new RENAME TO agents;
    `,
  },
  {
    version: 5,
    name: 'workflows: definitions, steps, runs and per-run step results',
    sql: `
      CREATE TABLE workflows (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      -- agent_id is NOT a foreign key on purpose: removing an agent must not delete or block the
      -- workflow. A step whose agent no longer exists is simply "invalid" (the UI shows it and a
      -- run cannot start until it is fixed). instruction_template '' = the default for its position.
      CREATE TABLE workflow_steps (
        id                   TEXT PRIMARY KEY,
        workflow_id          TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
        position             INTEGER NOT NULL,
        agent_id             TEXT NOT NULL,
        instruction_template TEXT NOT NULL DEFAULT '',
        UNIQUE (workflow_id, position)
      );

      -- status: running | paused | done | stopped. A run that was in progress when the app closed is
      -- marked stopped at the next launch (tickets are never persisted, so nothing can resume it).
      CREATE TABLE workflow_runs (
        id          TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
        status      TEXT NOT NULL,
        started_at  INTEGER NOT NULL,
        finished_at INTEGER,
        error       TEXT
      );
      CREATE INDEX idx_workflow_runs_workflow ON workflow_runs (workflow_id, started_at);

      -- One row per step of a run. status: waiting | handing_off | queued | running | done | failed | skipped.
      CREATE TABLE workflow_run_steps (
        run_id         TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
        position       INTEGER NOT NULL,
        agent_id       TEXT NOT NULL,
        turn_id        TEXT,
        status         TEXT NOT NULL,
        result_excerpt TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (run_id, position)
      );
    `,
  },
  {
    version: 6,
    name: 'agents: per-agent narration mute',
    sql: `
      -- 1 = this agent's spoken narration (and caption) is muted. Local speech only; nothing leaves the PC.
      ALTER TABLE agents ADD COLUMN voice_muted INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 7,
    name: 'isolated workspaces (worktrees) and undo snapshots',
    sql: `
      -- worktree_of: the repository's main checkout when this agent works in a Crew worktree of it
      -- (NULL = the agent works in the folder the owner picked). base_branch: the branch (or commit)
      -- the worktree was started from, for the review desk. Removing an agent never removes its
      -- worktree: that is a separate, confirmed action.
      ALTER TABLE agents ADD COLUMN worktree_of TEXT;
      ALTER TABLE agents ADD COLUMN base_branch TEXT;

      -- One row per restore point. The snapshot itself is a commit in a SHADOW git repository under
      -- <userData>/snapshots/<sha1(workspace)>.git, reachable from refs/crew/<agent>/<turn> there; it
      -- never touches the owner's repository. ref = '' means no usable snapshot (warning says why).
      -- workspace_hash ties the row to the folder it was taken in (a rewind never restores one
      -- folder's snapshot into another).
      CREATE TABLE snapshots (
        id             TEXT PRIMARY KEY,
        agent_id       TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        turn_id        TEXT NOT NULL,
        ref            TEXT NOT NULL DEFAULT '',
        created_at     INTEGER NOT NULL,
        file_count     INTEGER NOT NULL DEFAULT 0,
        warning        TEXT,
        workspace_hash TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX idx_snapshots_agent ON snapshots (agent_id, created_at);
    `,
  },
  {
    version: 8,
    name: 'guard rules',
    sql: `
      -- The owner's guard rules (UTILITY_PASS C2). A rule can only BLOCK a tool request or force an
      -- approval card ('ask'); there is deliberately no 'allow' (the CHECK makes one impossible).
      --   scope    'global', or the absolute path of a project folder
      --   kind     protected_path (glob), blocked_command (command pattern), turn_budget ('20/day')
      --   builtin  shipped with Crew: can be switched off and re-aimed block/ask, never deleted
      --   note     the owner's own words shown when the rule fires ('' = the built-in's reason)
      CREATE TABLE guard_rules (
        id         TEXT PRIMARY KEY,
        scope      TEXT NOT NULL DEFAULT 'global',
        kind       TEXT NOT NULL CHECK (kind IN ('protected_path', 'blocked_command', 'turn_budget')),
        pattern    TEXT NOT NULL,
        action     TEXT NOT NULL CHECK (action IN ('block', 'ask')),
        enabled    INTEGER NOT NULL DEFAULT 1,
        builtin    INTEGER NOT NULL DEFAULT 0,
        note       TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_guard_rules_scope ON guard_rules (scope);

      -- The default rules, all on except the turn budget. shared/guard.ts (BUILTIN_GUARD_RULES) holds
      -- the reasons shown for them, and a test keeps both lists identical.
      INSERT INTO guard_rules (id, scope, kind, pattern, action, enabled, builtin, note, created_at) VALUES
        ('builtin:protect-env', 'global', 'protected_path', '.env*', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:protect-secrets', 'global', 'protected_path', 'secrets/**', 'block', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:protect-pem', 'global', 'protected_path', '**/*.pem', 'block', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:protect-ssh-keys', 'global', 'protected_path', '**/id_rsa*', 'block', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:outside-workspace', 'global', 'protected_path', '<outside-workspace>', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:git-push', 'global', 'blocked_command', 'git push', 'block', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:rm-outside-workspace', 'global', 'blocked_command', 'rm -r @outside-workspace', 'block', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:remote-script', 'global', 'blocked_command', '{curl,wget} * | {sh,bash,zsh,dash,ksh,fish}', 'block', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:remote-script-powershell', 'global', 'blocked_command', '* | {iex,invoke-expression}', 'block', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-npm', 'global', 'blocked_command', 'npm publish', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-yarn', 'global', 'blocked_command', 'yarn publish', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-pnpm', 'global', 'blocked_command', 'pnpm publish', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-cargo', 'global', 'blocked_command', 'cargo publish', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-twine', 'global', 'blocked_command', 'twine upload', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-pip', 'global', 'blocked_command', 'pip upload', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-poetry', 'global', 'blocked_command', 'poetry publish', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-uv', 'global', 'blocked_command', 'uv publish', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-docker', 'global', 'blocked_command', 'docker push', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-nuget', 'global', 'blocked_command', 'dotnet nuget push', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:publish-gem', 'global', 'blocked_command', 'gem push', 'ask', 1, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000),
        ('builtin:turn-budget', 'global', 'turn_budget', '50/day', 'block', 0, 1, '', CAST(strftime('%s','now') AS INTEGER) * 1000);
    `,
  },
  {
    version: 9,
    name: 'review desk',
    sql: `
      -- One row per finished turn that changed files (B3). The diff itself is never stored: it is
      -- read from the shadow snapshot repository (the snapshot before the turn -> after_ref) when the
      -- owner opens it.
      --   files        JSON array of repo-relative paths
      --   status       pending | accepted | sent_back | discarded
      --   after_ref    the workspace right after the turn, in the shadow repository ('' = not captured)
      --   commit_sha   set when the owner committed it in the agent's worktree
      --   merged_sha   set when the owner merged the worktree branch into the base branch
      CREATE TABLE reviews (
        id             TEXT PRIMARY KEY,
        agent_id       TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
        turn_id        TEXT NOT NULL,
        title          TEXT NOT NULL,
        files          TEXT NOT NULL DEFAULT '[]',
        status         TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'accepted', 'sent_back', 'discarded')),
        created_at     INTEGER NOT NULL,
        resolved_at    INTEGER,
        workspace_hash TEXT NOT NULL DEFAULT '',
        after_ref      TEXT NOT NULL DEFAULT '',
        commit_sha     TEXT,
        merged_sha     TEXT,
        note           TEXT,
        UNIQUE (agent_id, turn_id)
      );
      CREATE INDEX idx_reviews_status ON reviews (status, created_at);
    `,
  },
  {
    version: 10,
    name: 'task inbox',
    sql: `
      -- Task cards the owner wrote (B5). Dragging one onto a character assigns it and starts exactly
      -- one turn (the owner's gesture); the turn's end marks it done. agent_id and turn_id are set while
      -- assigned. Removing an agent returns its cards to the inbox.
      CREATE TABLE tasks (
        id         TEXT PRIMARY KEY,
        title      TEXT NOT NULL,
        body       TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        status     TEXT NOT NULL DEFAULT 'inbox' CHECK (status IN ('inbox', 'assigned', 'done')),
        agent_id   TEXT REFERENCES agents(id) ON DELETE SET NULL,
        turn_id    TEXT
      );
      CREATE INDEX idx_tasks_status ON tasks (status, created_at);
    `,
  },
  {
    version: 11,
    name: 'agents: roster character id (the anime character this agent is)',
    sql: `
      ALTER TABLE agents ADD COLUMN character_id TEXT;
    `,
  },
  {
    version: 12,
    name: 'home core',
    sql: `
      -- The home tables (H1). One row of home state; rooms and items are the saved layout. Items the owner
      -- owns but has not placed (inventory) have room_id NULL. The blueprint is NOT stored: tier +
      -- expansions pick it from the shipped files.
      CREATE TABLE home_state (
        id                  INTEGER PRIMARY KEY CHECK (id = 1),
        tier                TEXT NOT NULL DEFAULT 'desk',
        expansions          TEXT NOT NULL DEFAULT '[]',
        revision            INTEGER NOT NULL DEFAULT 0,
        avatar_character_id TEXT,
        comfort             INTEGER NOT NULL DEFAULT 0,
        created_at          INTEGER NOT NULL,
        updated_at          INTEGER NOT NULL
      );
      CREATE TABLE home_rooms (
        room_id   TEXT PRIMARY KEY,
        floor_mat TEXT,
        wall_mat  TEXT
      );
      CREATE TABLE home_items (
        uid         TEXT PRIMARY KEY,
        item_id     TEXT NOT NULL,
        variant     TEXT,
        source      TEXT NOT NULL CHECK (source IN ('starter', 'purchase', 'achievement', 'tier')),
        acquired_at INTEGER NOT NULL,
        room_id     TEXT,
        x           REAL,
        z           REAL,
        rot         INTEGER CHECK (rot IS NULL OR (rot >= 0 AND rot < 360 AND rot % 15 = 0)),
        mount_y     REAL,
        on_uid      TEXT REFERENCES home_items(uid) ON DELETE SET NULL
      );
      CREATE INDEX idx_home_items_room ON home_items (room_id);
      CREATE INDEX idx_home_items_item ON home_items (item_id);
      -- Which desk an agent sits at. Removing an agent drops its row; an unplaced desk is never assigned.
      CREATE TABLE home_desks (
        agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
        item_uid TEXT NOT NULL UNIQUE REFERENCES home_items(uid) ON DELETE CASCADE
      );
    `,
  },
  {
    version: 13,
    name: 'economy (wallet, ledger, counters)',
    sql: `
      -- Beans (H1). The ledger is the truth; home_wallet is a cache of its sum (tested to agree) and
      -- its CHECK is the last line of defence against spending below zero. source_key is UNIQUE so a
      -- fact pays once, even across restarts. agent_id has no FK: history survives "Let go".
      CREATE TABLE home_wallet (
        currency TEXT PRIMARY KEY CHECK (currency IN ('beans', 'stars')),
        balance  INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0)
      );
      INSERT INTO home_wallet (currency, balance) VALUES ('beans', 0), ('stars', 0);
      CREATE TABLE home_ledger (
        id         TEXT PRIMARY KEY,
        ts         INTEGER NOT NULL,
        day        TEXT NOT NULL,
        agent_id   TEXT,
        currency   TEXT NOT NULL CHECK (currency IN ('beans', 'stars')),
        amount     INTEGER NOT NULL CHECK (amount <> 0),
        reason     TEXT NOT NULL CHECK (reason IN (
                     'turn_done', 'review_accepted', 'tests_green', 'approval_quick',
                     'handoff_delivered', 'workflow_done', 'daily_first', 'achievement',
                     'purchase', 'tier_upgrade', 'room_expansion')),
        source_key TEXT NOT NULL UNIQUE,
        source_ids TEXT NOT NULL DEFAULT '[]',
        breakdown  TEXT NOT NULL DEFAULT '[]'
      );
      CREATE INDEX idx_home_ledger_day ON home_ledger (day);
      CREATE INDEX idx_home_ledger_agent ON home_ledger (agent_id, ts);
      -- Per local day: done turns (soft cap), approval Beans (daily cap), Beans earned.
      CREATE TABLE home_daily (
        day            TEXT PRIMARY KEY,
        done_turns     INTEGER NOT NULL DEFAULT 0,
        approval_beans INTEGER NOT NULL DEFAULT 0,
        earned         INTEGER NOT NULL DEFAULT 0
      );
      -- Small JSON values: lifetime counters, the streak, each agent's last test result, known agents.
      CREATE TABLE home_kv (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE home_achievements (
        id        TEXT PRIMARY KEY,
        earned_at INTEGER NOT NULL,
        ledger_id TEXT
      );
    `,
  },
  {
    version: 14,
    name: 'house_v2',
    sql: `
      -- The home tables, second version: the home becomes a multi-floor house: five new tiers (Cottage first), no
      -- utility items, work spots with owner pins instead of desk grants. What this does to an existing
      -- (H1-era) home:
      --   * the home goes back to the Cottage with no expansions and no room paint (the old room ids and
      --     rects do not exist any more);
      --   * the seven office utility items are deleted (they are monitoring mode only);
      --   * every other item goes to the inventory (never deleted): room_id, x, z, rot, mount_y, on_uid cleared;
      --   * home_desks (one desk per agent, UNIQUE item) becomes home_pins (an owner pin of an agent to a work
      --     spot; no UNIQUE, so several agents can pin one table). Old desk assignments mean nothing now;
      --   * home_ledger is rebuilt so its reason CHECK accepts 'refund' (rows are copied as they are).
      -- The one-time refund of old tier and expansion spends and the re-furnishing from the Cottage starter
      -- are done by HomeService on its first start after this migration (flag home_kv['house:v2']), through
      -- the ledger, so the wallet and the rows move together and the unique source_key
      -- 'refund:house-v2:<ledger id>' makes the refund happen exactly once.
      CREATE TABLE home_ledger_v2 (
        id         TEXT PRIMARY KEY,
        ts         INTEGER NOT NULL,
        day        TEXT NOT NULL,
        agent_id   TEXT,
        currency   TEXT NOT NULL CHECK (currency IN ('beans', 'stars')),
        amount     INTEGER NOT NULL CHECK (amount <> 0),
        reason     TEXT NOT NULL CHECK (reason IN (
                     'turn_done', 'review_accepted', 'tests_green', 'approval_quick',
                     'handoff_delivered', 'workflow_done', 'daily_first', 'achievement',
                     'purchase', 'tier_upgrade', 'room_expansion', 'refund')),
        source_key TEXT NOT NULL UNIQUE,
        source_ids TEXT NOT NULL DEFAULT '[]',
        breakdown  TEXT NOT NULL DEFAULT '[]'
      );
      INSERT INTO home_ledger_v2 (id, ts, day, agent_id, currency, amount, reason, source_key, source_ids, breakdown)
        SELECT id, ts, day, agent_id, currency, amount, reason, source_key, source_ids, breakdown FROM home_ledger;
      DROP TABLE home_ledger;
      ALTER TABLE home_ledger_v2 RENAME TO home_ledger;
      CREATE INDEX idx_home_ledger_day ON home_ledger (day);
      CREATE INDEX idx_home_ledger_agent ON home_ledger (agent_id, ts);

      UPDATE home_state SET tier = 'cottage', expansions = '[]';
      DELETE FROM home_rooms;
      DELETE FROM home_items WHERE item_id IN
        ('whiteboard', 'inbox', 'reviewDesk', 'filingCabinet', 'coffeeCounter', 'globe', 'guardPost');
      UPDATE home_items SET room_id = NULL, x = NULL, z = NULL, rot = NULL, mount_y = NULL, on_uid = NULL;

      CREATE TABLE home_pins (
        agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE,
        item_uid TEXT NOT NULL REFERENCES home_items(uid) ON DELETE CASCADE
      );
      DROP TABLE home_desks;
    `,
  },
  {
    version: 15,
    name: 'slot closed (no schema change)',
    sql: `
      -- Versions 12 to 15 were held for the home tables while the office branches landed as 16, 17 and 18.
      -- The home tables needed 12 to 14, so this slot is closed with nothing in it: the sequence has no gap and
      -- no reserved versions any more. Whatever the home tables add next is the next free version.
      SELECT 1;
    `,
  },
  {
    version: 16,
    name: 'workflows v2: step graphs, triggers, arm grants, automated-turn counter, run history',
    sql: `
      -- A v2 workflow keeps its steps, trigger and room as one JSON "definition" (shared/workflowDefinition.ts).
      -- schema_version 1 = a v1 row whose steps are still in workflow_steps; the "after" hook converts
      -- those. workflow_steps itself is left alone (nothing reads it any more).
      ALTER TABLE workflows ADD COLUMN schema_version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE workflows ADD COLUMN definition TEXT NOT NULL DEFAULT '';

      -- Run history: who started it (a gesture or an arm grant), what it cost, and the definition it ran.
      ALTER TABLE workflow_runs ADD COLUMN workflow_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE workflow_runs ADD COLUMN kind TEXT NOT NULL DEFAULT 'manual';
      ALTER TABLE workflow_runs ADD COLUMN grant_id TEXT;
      ALTER TABLE workflow_runs ADD COLUMN trigger_event_id TEXT;
      ALTER TABLE workflow_runs ADD COLUMN input TEXT NOT NULL DEFAULT '';
      ALTER TABLE workflow_runs ADD COLUMN turns_used INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE workflow_runs ADD COLUMN worst_case_turns INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE workflow_runs ADD COLUMN definition TEXT NOT NULL DEFAULT '';
      CREATE INDEX idx_workflow_runs_started ON workflow_runs (started_at);

      -- The recorded events of a run: replay plays them back at zero turns (nothing is asked of any agent).
      CREATE TABLE workflow_run_events (
        id      INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id  TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
        ts      INTEGER NOT NULL,
        type    TEXT NOT NULL,
        step_id TEXT,
        data    TEXT NOT NULL DEFAULT '{}'
      );
      CREATE INDEX idx_workflow_run_events_run ON workflow_run_events (run_id, id);

      -- Round-robin counters for "next in rotation" agent steps.
      CREATE TABLE workflow_rotation (
        workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
        step_id     TEXT NOT NULL,
        counter     INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (workflow_id, step_id)
      );

      -- The owner's standing permission for one workflow to start runs when its trigger fires.
      -- Persisted, but a restart brings every armed grant back as 'snoozed' (reason 'restart').
      CREATE TABLE arm_grants (
        id              TEXT PRIMARY KEY,
        workflow_id     TEXT NOT NULL UNIQUE REFERENCES workflows(id) ON DELETE CASCADE,
        per_run_budget  INTEGER NOT NULL,
        per_day_budget  INTEGER NOT NULL,
        armed_at        INTEGER NOT NULL,
        status          TEXT NOT NULL CHECK (status IN ('armed', 'snoozed', 'disarmed')),
        snooze_reason   TEXT CHECK (snooze_reason IN ('restart', 'paused')),
        quiet_start     INTEGER,
        quiet_end       INTEGER,
        disarmed_at     INTEGER,
        disarm_reason   TEXT
      );

      -- One row per automated turn a grant drew a ticket for: the counter behind "Automated turns
      -- (armed workflows)" and every budget. Deliberately no foreign keys: deleting a workflow must
      -- not reset today's count.
      CREATE TABLE automated_turns (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        ts               INTEGER NOT NULL,
        grant_id         TEXT NOT NULL,
        workflow_id      TEXT NOT NULL,
        run_id           TEXT NOT NULL,
        trigger_event_id TEXT NOT NULL
      );
      CREATE INDEX idx_automated_turns_ts ON automated_turns (ts);

      -- Every trigger that fired for an armed workflow and what happened to it (started or dropped).
      CREATE TABLE trigger_events (
        id          TEXT PRIMARY KEY,
        ts          INTEGER NOT NULL,
        workflow_id TEXT NOT NULL,
        kind        TEXT NOT NULL,
        summary     TEXT NOT NULL,
        outcome     TEXT NOT NULL,
        run_id      TEXT
      );
      CREATE INDEX idx_trigger_events_ts ON trigger_events (ts);
    `,
    after: (db) => {
      const workflows = db.all<{ id: string }>('SELECT id FROM workflows WHERE schema_version = 1');
      for (const { id } of workflows) {
        const steps = db
          .all<{ id: string; agent_id: string; instruction_template: string }>(
            'SELECT id, agent_id, instruction_template FROM workflow_steps WHERE workflow_id = ? ORDER BY position',
            [id],
          )
          .map((s) => ({
            id: s.id,
            agentId: s.agent_id,
            instructionTemplate: s.instruction_template,
          }));
        db.run('UPDATE workflows SET schema_version = 2, definition = ? WHERE id = ?', [
          serializeDefinition(v1StepsToV2(steps)),
          id,
        ]);
      }
      db.run(
        "UPDATE workflow_runs SET workflow_name = COALESCE((SELECT name FROM workflows WHERE workflows.id = workflow_runs.workflow_id), '')",
      );
    },
  },
  {
    version: 17,
    name: 'rooms: one project folder per room, agent templates and pinned notes',
    sql: `
      -- A room is one project folder (UTILITY_PASS B7). Agents, guard rules (scoped to the folder), pinned notes and
      -- reviews belong to it. git is a hint stored when the room is made; sort is the lobby's order.
      CREATE TABLE rooms (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        folder     TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        git        INTEGER NOT NULL DEFAULT 0,
        template   TEXT NOT NULL DEFAULT 'blank',
        sort       INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_rooms_sort ON rooms (sort, created_at);

      -- Removing a room row never removes an agent: it only clears the link, and the next start puts a room-less
      -- agent back in the room of its folder.
      ALTER TABLE agents ADD COLUMN room_id TEXT REFERENCES rooms(id) ON DELETE SET NULL;
      CREATE INDEX idx_agents_room ON agents (room_id);

      -- The corkboard: notes the owner pins in a room. Pinned ones can be written to the project's CLAUDE.md, only
      -- through the confirmed diff.
      CREATE TABLE room_notes (
        id         TEXT PRIMARY KEY,
        room_id    TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        text       TEXT NOT NULL,
        pinned     INTEGER NOT NULL DEFAULT 1,
        sort       INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX idx_room_notes_room ON room_notes (room_id, sort);

      -- The owner's own agent templates (the seven built-ins are data in shared/agentTemplates.ts).
      CREATE TABLE agent_templates (
        id                 TEXT PRIMARY KEY,
        name               TEXT NOT NULL,
        role               TEXT NOT NULL,
        permission_profile TEXT NOT NULL DEFAULT 'ask',
        model              TEXT,
        instructions       TEXT NOT NULL DEFAULT '',
        character          TEXT NOT NULL DEFAULT 'any',
        created_at         INTEGER NOT NULL
      );
    `,
    after: (db) => {
      // Existing agents go into rooms grouped by project folder (a single-folder setup is one room
      const rows = db.all<{
        id: string;
        adapter: string;
        workspace_path: string | null;
        worktree_of: string | null;
      }>(
        "SELECT id, adapter, workspace_path, worktree_of FROM agents WHERE adapter <> 'external' ORDER BY created_at, rowid",
      );
      const planned = groupAgentsIntoRooms(
        rows
          .filter((r) => r.workspace_path)
          .map((r) => ({
            id: r.id,
            adapter: r.adapter,
            workspace: r.workspace_path!,
            worktreeOf: r.worktree_of,
          })),
      );
      const now = Date.now();
      planned.forEach((room, index) => {
        const roomId = randomUUID();
        db.run(
          'INSERT INTO rooms (id, name, folder, created_at, git, template, sort) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [roomId, room.name, room.folder, now + index, room.git ? 1 : 0, 'blank', index],
        );
        for (const agentId of room.agentIds) {
          db.run('UPDATE agents SET room_id = ? WHERE id = ?', [roomId, agentId]);
        }
      });
    },
  },
  {
    version: 18,
    name: 'timeline: the monitor timeline survives a reload',
    sql: `
      -- One line per timeline event (src/shared/timeline.ts), a template filled from the event: nothing generated.
      -- Capped at 500 rows and 7 days by TimelineRecorder. id is "<ts>-<seq>", unique across app runs.
      CREATE TABLE timeline_events (
        agent_id TEXT NOT NULL,
        id       TEXT NOT NULL,
        ts       INTEGER NOT NULL,
        kind     TEXT NOT NULL,
        tone     TEXT NOT NULL,
        text     TEXT NOT NULL,
        PRIMARY KEY (agent_id, id)
      );
      CREATE INDEX idx_timeline_ts ON timeline_events (ts);
    `,
  },
  {
    version: 19,
    name: 'agents: how the roster character was chosen (the random draw or the owner)',
    sql: `
      -- 'random' = drawn by the office; 'owner' = picked in the character picker. NULL = never recorded (every agent before this
      -- version): the cast update offers a one-time refresh only to agents whose provenance says 'random'.
      ALTER TABLE agents ADD COLUMN character_source TEXT CHECK (character_source IN ('random', 'owner'));
    `,
    after: (db) => {
      // The five VRoid samples were drawn at random until the cast update
      const marks = LEGACY_VROID_SAMPLES.map(() => '?').join(', ');
      db.run(
        `UPDATE agents SET character_source = 'random' WHERE character_source IS NULL AND character_id IN (${marks})`,
        [...LEGACY_VROID_SAMPLES],
      );
    },
  },
  {
    version: 20,
    name: 'run view: one compact record per agent turn',
    sql: `
      -- What the Run view draws (src/shared/runRecord.ts): one row per agent turn, folded from the same events the windows get. The
      -- columns before "body" are the history list's row and what its filters and search read; "body" is the JSON of the steps
      -- (the owner's prompt, then one small step per tool call, helper, reply, error or note, with times, outcome and approvals).
      -- Only safe summaries are stored: a file path, a command's first line with secrets masked, counts from a result. Never a tool's
      -- output or a file's contents. No foreign key: a terminal session's turns outlive the session (it is not in "agents"); a removed
      -- agent's own turns are deleted by RunRecorder. Capped at 400 turns and 30 days.
      --   outcome   running | done | error | denied | stopped | interrupted (Crew closed while it ran)
      --   terminal  1 = a session in the owner's terminal (read-only monitoring)
      --   files     JSON array of the first changed paths
      --   search    lower-case words the history search looks through
      CREATE TABLE run_turns (
        agent_id     TEXT NOT NULL,
        turn_id      TEXT NOT NULL,
        agent_name   TEXT NOT NULL DEFAULT '',
        room_id      TEXT,
        terminal     INTEGER NOT NULL DEFAULT 0,
        started_at   INTEGER NOT NULL,
        ended_at     INTEGER,
        outcome      TEXT NOT NULL DEFAULT 'running'
                     CHECK (outcome IN ('running', 'done', 'error', 'denied', 'stopped', 'interrupted')),
        title        TEXT NOT NULL DEFAULT '',
        tool_count   INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0,
        helper_count INTEGER NOT NULL DEFAULT 0,
        file_count   INTEGER NOT NULL DEFAULT 0,
        files        TEXT NOT NULL DEFAULT '[]',
        search       TEXT NOT NULL DEFAULT '',
        body         TEXT NOT NULL,
        PRIMARY KEY (agent_id, turn_id)
      );
      CREATE INDEX idx_run_turns_started ON run_turns (started_at);
      CREATE INDEX idx_run_turns_agent ON run_turns (agent_id, started_at);
    `,
  },
  {
    version: 21,
    name: 'crew wrapped: lifetime totals that outlive the run history',
    sql: `
      -- Crew Wrapped's "All time" (src/shared/wrapped/archive.ts): one small row per finished agent turn, kept after run_turns
      -- drops it (that table keeps 400 turns and 30 days). "row" is the JSON of the turn's numbers (WrappedTurnRow): times, outcome,
      -- usage, counts, the agent's name and room. Changed files are stored as short fingerprints, never as paths, and there is no
      -- prompt, reply, command or file content. Written by RunRecorder when a turn ends; read only by Wrapped. Capped (archive.ts).
      CREATE TABLE wrapped_turns (
        agent_id TEXT NOT NULL,
        turn_id  TEXT NOT NULL,
        ended_at INTEGER NOT NULL,
        row      TEXT NOT NULL,
        PRIMARY KEY (agent_id, turn_id)
      );
      CREATE INDEX idx_wrapped_turns_ended ON wrapped_turns (ended_at);
    `,
  },
  {
    version: 22,
    name: 'message queue: messages waiting for a busy agent',
    sql: `
      -- The message queue (src/shared/queue, src/main/queue). One row per waiting or recently finished item and one row of
      -- choices per agent. "data" is the JSON of the item (text, conditions, limits, what happened). What is NOT stored, on purpose,
      -- is any authority: an item's single-use ticket lives in memory only, so after a restart every waiting item comes back
      -- paused and the owner's Resume click gives it a new one. started_at is kept as a column so "turns started today" is one
      -- query. Finished rows are pruned by the service (a few per agent, ten minutes); a removed agent's rows are deleted.
      CREATE TABLE queue_items (
        id         TEXT PRIMARY KEY,
        agent_id   TEXT NOT NULL,
        pos        INTEGER NOT NULL,
        status     TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        data       TEXT NOT NULL
      );
      CREATE INDEX idx_queue_items_agent ON queue_items (agent_id, pos);
      CREATE INDEX idx_queue_items_started ON queue_items (started_at);
      CREATE TABLE queue_agents (
        agent_id TEXT PRIMARY KEY,
        config   TEXT NOT NULL
      );
    `,
  },
  {
    version: 23,
    name: 'deliverables: what agents produced, and what the owner did with it',
    sql: `
      -- The Deliverables space (src/shared/deliverables, src/main/deliverables). One row per output an agent produced: a file it
      -- wrote (the row POINTS at the file where the agent left it; the file is never copied) or a long reply the owner or the
      -- report rule kept (its Markdown snapshot lives under the app's data folder, "deliverables/replies"). The run history is
      -- pruned after 400 turns or 30 days, so the row keeps what it needs to stand alone: who, which project, which turn, when,
      -- how big, the first lines. The owner's marks (pinned, hidden, viewed_at) live here too. id is 24 hex digits: a hash of the
      -- file's path (so the same file is the same row), or of the reply. viewed_at < updated_at means "changed since you looked".
      CREATE TABLE deliverables (
        id         TEXT PRIMARY KEY,
        source     TEXT NOT NULL,
        kind       TEXT NOT NULL,
        ext        TEXT NOT NULL,
        title      TEXT NOT NULL,
        name       TEXT NOT NULL,
        path       TEXT NOT NULL,
        root       TEXT NOT NULL,
        rel_path   TEXT NOT NULL,
        agent_id   TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        engine     TEXT NOT NULL DEFAULT '',
        room_id    TEXT,
        project    TEXT NOT NULL DEFAULT '',
        turn_id    TEXT NOT NULL DEFAULT '',
        size       INTEGER NOT NULL DEFAULT 0,
        excerpt    TEXT NOT NULL DEFAULT '',
        prompt     TEXT NOT NULL DEFAULT '',
        reason     TEXT NOT NULL DEFAULT 'new-file',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        viewed_at  INTEGER,
        pinned     INTEGER NOT NULL DEFAULT 0,
        hidden     INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_deliverables_updated ON deliverables (updated_at DESC);
      CREATE INDEX idx_deliverables_agent ON deliverables (agent_id);
    `,
  },
  {
    version: 24,
    name: 'deliverable requests: what the owner asked an agent to make, and by when',
    sql: `
      -- Requests for a deliverable (src/shared/deliverableRequests, src/main/deliverableRequests). One row per request the owner sent
      -- from the Deliverables page: the kind of file, what it should cover, the assignee, an optional due time. status is only
      -- open, delivered or cancelled; "in progress" and "overdue" are worked out when shown. A request is kept only once the message
      -- to the agent went (sent_at). delivered_item_id points at the deliverables row that met it (no foreign key: the deliverables
      -- table prunes itself, and the request keeps its own words). overdue_notified_at makes the calm notice happen once.
      CREATE TABLE deliverable_requests (
        id                  TEXT PRIMARY KEY,
        room_id             TEXT,
        agent_id            TEXT NOT NULL,
        agent_name          TEXT NOT NULL,
        type                TEXT NOT NULL,
        what                TEXT NOT NULL,
        file_name           TEXT NOT NULL DEFAULT '',
        due_at              INTEGER,
        status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'delivered', 'cancelled')),
        created_at          INTEGER NOT NULL,
        sent_at             INTEGER,
        delivered_item_id   TEXT,
        delivered_at        INTEGER,
        overdue_notified_at INTEGER,
        updated_at          INTEGER NOT NULL
      );
      CREATE INDEX idx_deliverable_requests_status ON deliverable_requests (status, due_at);
      CREATE INDEX idx_deliverable_requests_room ON deliverable_requests (room_id);
    `,
  },
];

// the newest schema version in a list.
export const latestVersion = (list: readonly Migration[] = migrations): number =>
  list.at(-1)?.version ?? 0;

export const RESERVED_VERSIONS: readonly number[] = [];

function assertVersions(list: readonly Migration[]): void {
  let previous = 0;
  for (const m of list) {
    const missing = Array.from(
      { length: Math.max(0, m.version - previous - 1) },
      (_, i) => previous + 1 + i,
    );
    if (m.version <= previous || missing.some((v) => !RESERVED_VERSIONS.includes(v))) {
      throw new Error(`Migration versions must be 1..n, got ${m.version} after ${previous}`);
    }
    previous = m.version;
  }
}

function repairSkippedMigrations(db: Db, list: readonly Migration[]): void {
  if (db.getUserVersion() < 11) return;
  const columns = db.all<{ name: string }>('PRAGMA table_info(agents)').map((c) => c.name);
  if (columns.length === 0 || columns.includes('worktree_of')) return;
  for (const migration of list.filter((m) => m.version >= 7 && m.version <= 10)) {
    db.transaction(() => db.exec(migration.sql));
  }
}

/** The table each home migration creates: if it is there, that migration has run */
const HOME_MIGRATION_MARKERS: readonly { version: number; table: string }[] = [
  { version: 12, table: 'home_state' },
  { version: 13, table: 'home_wallet' },
  { version: 14, table: 'home_pins' },
];

function repairSkippedHomeMigrations(db: Db, list: readonly Migration[]): void {
  if (db.getUserVersion() < 15) return;
  const tables = (): Set<string> =>
    new Set(
      db
        .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .map((row) => row.name),
    );
  if (!tables().has('agents')) return;
  for (const { version, table } of HOME_MIGRATION_MARKERS) {
    if (tables().has(table)) continue;
    const migration = list.find((m) => m.version === version);
    if (migration) db.transaction(() => db.exec(migration.sql));
  }
}

export function runMigrations(db: Db, list: Migration[] = migrations): number {
  assertVersions(list);
  const latest = latestVersion(list);
  if (list === migrations) {
    repairSkippedMigrations(db, list);
    repairSkippedHomeMigrations(db, list);
  }

  const current = db.getUserVersion();
  if (current > latest) {
    throw new Error(
      `Database schema v${current} is newer than this app understands (v${latest}). ` +
        'Update Crew or use a different data folder.',
    );
  }

  for (const migration of list.filter((m) => m.version > current)) {
    const apply = () =>
      db.transaction(() => {
        db.exec(migration.sql);
        migration.after?.(db);
        db.setUserVersion(migration.version);
      });
    if (!migration.foreignKeysOff) {
      apply();
      continue;
    }
    db.exec('PRAGMA foreign_keys = OFF');
    try {
      apply();
      // Nothing may be left pointing at a missing row after the rebuild
      const broken = db.all('PRAGMA foreign_key_check');
      if (broken.length > 0) throw new Error(`Migration ${migration.version} broke foreign keys.`);
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
  }
  return db.getUserVersion();
}
