import { useEffect, useMemo, useState } from 'react';
import { CAST_VERSION, type CharacterSource } from '@shared/character';
import { ownerAvatarId } from '@shared/ownerAvatar';
import { useAgents } from '../../shared/useAgents';
import { useSettings } from '../../shared/useSettings';
import { settingsStore } from '../../shared/settingsStore';
import {
  answeredCastVersion,
  castCard,
  planCastRefresh,
  planShuffleRepeats,
  type CastAgent,
} from '../character/castRefresh';
import { characterRegistry } from '../character/registry';
import { pickerGroupOf } from '../character/rosterGroups';
import type { PoolCharacter } from '../character/assign';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import './castRefresh.css';

function namesOf(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function CastRefreshHost() {
  const agents = useAgents();
  const settings = useSettings();
  const [roster, setRoster] = useState(() => characterRegistry.list());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    void characterRegistry.load().then(() => setRoster(characterRegistry.list()));
    return characterRegistry.subscribe(() => setRoster(characterRegistry.list()));
  }, []);

  const pool = useMemo<PoolCharacter[]>(
    () =>
      roster.map((c) => ({
        id: c.def.id,
        source: c.source,
        inRandomPool: c.def.inRandomPool,
        group: pickerGroupOf(c),
      })),
    [roster],
  );
  // Terminal sessions (adapter "external") are never saved and have no say in this.
  const cast = useMemo<(CastAgent & { name: string })[]>(
    () =>
      agents
        .filter((a) => a.config.adapter !== 'external')
        .map((a) => ({
          id: a.config.id,
          name: a.config.name,
          characterId: a.config.characterId,
          source: a.config.characterSource,
        })),
    [agents],
  );
  const answered = answeredCastVersion({
    refreshed: settings['characters.castRefreshed'],
    version: settings['characters.castVersion'],
  });
  const avatarSetting = settings['owner.avatar'];
  const reserved = useMemo(() => [ownerAvatarId(avatarSetting)], [avatarSetting]);
  const card = useMemo(
    () =>
      dismissed || roster.length === 0
        ? null
        : castCard({
            answered,
            agents: cast,
            roster: pool,
            excluded: settings['characters.excluded'],
            favorites: settings['characters.favorites'],
            accepted: settings['characters.accepted'],
            included: settings['characters.included'],
            reserved,
          }),
    [dismissed, roster.length, answered, cast, pool, settings, reserved],
  );
  if (!card) return null;

  const nameOfAgent = (id: string): string => cast.find((a) => a.id === id)?.name ?? id;
  const nameOfCharacter = (id: string): string =>
    roster.find((c) => c.def.id === id)?.def.name ?? id;
  const names = card.agentIds.map(nameOfAgent);

  const save = async (id: string, characterId: string, source: CharacterSource) => {
    const result = await window.crew.setAgentCharacter(id, characterId, source);
    if (!result.ok) throw new Error(result.error);
  };

  // Remember that this version was answered (both settings), and hide the card now.
  const answer = async (): Promise<void> => {
    setDismissed(true);
    await Promise.all([
      settingsStore.set('characters.castVersion', CAST_VERSION),
      settingsStore.set('characters.castRefreshed', true),
    ]);
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const common = {
    roster: pool,
    excluded: settings['characters.excluded'],
    favorites: settings['characters.favorites'],
    accepted: settings['characters.accepted'],
    included: settings['characters.included'],
    reserved,
  };

  const refresh = () =>
    run(async () => {
      for (const [id, characterId] of planCastRefresh({ ...common, agents: cast }))
        await save(id, characterId, 'random');
      await answer();
    });

  const shuffle = () =>
    run(async () => {
      for (const [id, characterId] of planShuffleRepeats({ ...common, agents: cast }))
        await save(id, characterId, 'random');
      await answer();
    });

  const keep = () =>
    run(async () => {
      // Keeping the older looks is a choice: they are theirs from now on, and no later refresh
      // touches them
      if (card.kind === 'older')
        for (const a of cast)
          if (card.agentIds.includes(a.id) && a.characterId)
            await save(a.id, a.characterId, 'owner');
      await answer();
    });

  if (card.kind === 'older') {
    return (
      <aside className="cast-refresh" role="region" aria-label="Meet the new cast">
        <h2>Meet the new cast: refresh your crew’s looks?</h2>
        <p>
          {namesOf(names)} {names.length === 1 ? 'was' : 'were'} drawn from the older set of
          characters. Refreshing gives {names.length === 1 ? 'them' : 'each of them'} a new look
          from the new cast. Anyone you picked yourself, and your own avatar, stay exactly as they
          are.
        </p>
        {error && <ErrorNote error={error} />}
        <div className="cast-refresh-actions">
          <button type="button" className="compact" disabled={busy} onClick={() => void refresh()}>
            Refresh
          </button>
          <button
            type="button"
            className="secondary compact"
            disabled={busy}
            onClick={() => void keep()}
          >
            Keep as is
          </button>
        </div>
      </aside>
    );
  }

  const joined = namesOf(card.joined.map(nameOfCharacter));
  const defaultAvatar = avatarSetting === '' && card.joined.includes(reserved[0] ?? '');
  const shufflable = card.agentIds.length > 0;
  return (
    <aside className="cast-refresh" role="region" aria-label="New faces joined the cast">
      <h2>New faces joined the cast</h2>
      <p>
        {joined} joined the random pool.{' '}
        {shufflable ? (
          <>
            {namesOf(names)} {names.length === 1 ? 'shares' : 'share'} a face with a crewmate.
            Shuffling gives {names.length === 1 ? 'them' : 'each of them'} a look nobody else has.
            Anyone you picked yourself, and your own avatar, stay exactly as they are.
          </>
        ) : (
          <>
            Anyone you add from now on is drawn from the bigger cast, and no two crewmates in a room
            ever look the same.
          </>
        )}
        {defaultAvatar && (
          <>
            {' '}
            Your own avatar is now {nameOfCharacter(reserved[0] ?? '')} until you pick another in
            Settings.
          </>
        )}
      </p>
      {error && <ErrorNote error={error} />}
      <div className="cast-refresh-actions">
        {shufflable ? (
          <>
            <button
              type="button"
              className="compact"
              disabled={busy}
              onClick={() => void shuffle()}
            >
              Shuffle repeats
            </button>
            <button
              type="button"
              className="secondary compact"
              disabled={busy}
              onClick={() => void keep()}
            >
              Keep as is
            </button>
          </>
        ) : (
          <button type="button" className="compact" disabled={busy} onClick={() => void keep()}>
            Got it
          </button>
        )}
      </div>
    </aside>
  );
}
