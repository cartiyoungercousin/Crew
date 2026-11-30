// "Change character...": the whole roster as cards, grouped Anime / People / Animals / Your own

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, Plus, Star } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useAgents } from '../../shared/useAgents';
import { useSettings } from '../../shared/useSettings';
import { settingsStore } from '../../shared/settingsStore';
import { ownerAvatarId } from '@shared/ownerAvatar';
import { drawPool, togglePool } from '../character/assign';
import { PreviewRenderer } from '../character/CharacterPreview';
import { characterRegistry, type RosterCharacter } from '../character/registry';
import { groupRoster } from '../character/rosterGroups';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { CustomCharacterModal } from './CustomCharacterModal';
import { Modal } from './Modal';
import { Presence } from './Presence';
import { useFileDrop } from './useFileDrop';
import { useOffice } from './useOffice';
import './characterPicker.css';
import './customCharacter.css';

interface Props {
  agentId?: string;
  mode?: 'agent' | 'avatar';
  onClose: () => void;
}

function Card({
  character,
  current,
  inPool,
  favorite,
  renderer,
  avatarMode,
  yours,
  onPick,
  onPool,
  onFavorite,
  onEdit,
}: {
  character: RosterCharacter;
  current: boolean;
  inPool: boolean;
  favorite: boolean;
  renderer: PreviewRenderer;
  avatarMode: boolean;
  // This is the user's avatar (a tag on the cards of agent mode).
  yours: boolean;
  onPick: () => void;
  onPool: () => void;
  onFavorite: () => void;
  onEdit?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // until the picture is drawn the card shows a skeleton thumbnail, never a blank box.
  const [loaded, setLoaded] = useState(false);
  const { def } = character;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let cancelled = false;
    setLoaded(false);
    void renderer
      .draw(el, def.id, () => !cancelled)
      .catch(() => false)
      .then(() => {
        // A model that cannot load leaves the tinted box (no shimmer that never ends).
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [renderer, def.id]);

  const tags = [
    character.source === 'user' && 'your file',
    yours && !avatarMode && 'your avatar',
  ].filter((t): t is string => typeof t === 'string');
  const quiet = !avatarMode && !inPool;

  return (
    <div
      className="char-card"
      data-current={current}
      style={{ ['--card-accent' as string]: def.accent }}
    >
      <div className="char-thumb">
        <canvas ref={canvas} role="img" aria-label={def.name} />
        {!loaded && <span className="skeleton char-skeleton" aria-hidden="true" />}
      </div>
      <div className="char-card-head">
        <h3>
          <span className="char-dot" aria-hidden="true" />
          {def.name}
        </h3>
        {onEdit && (
          <button
            type="button"
            className="ghost icon-button char-edit"
            aria-label={`Edit ${def.name}`}
            onClick={onEdit}
            {...tip('Edit: height, facing, credit')}
          >
            <Icon icon={Pencil} />
          </button>
        )}
        {!avatarMode && (
          <button
            type="button"
            className="ghost icon-button"
            aria-pressed={favorite}
            aria-label={favorite ? `Unfavourite ${def.name}` : `Favourite ${def.name}`}
            data-on={favorite}
            onClick={onFavorite}
            {...tip(favorite ? 'Favourite: new agents draw from these first' : 'Add to favourites')}
          >
            <Icon icon={Star} />
          </button>
        )}
      </div>
      <p className="char-tagline" {...(def.bio ? tip(def.bio, { side: 'top' }) : {})}>
        {def.tagline}
      </p>
      {(tags.length > 0 || quiet) && (
        <div className="char-tags">
          {tags.map((t) => (
            <span key={t} className="char-tag">
              {t}
            </span>
          ))}
          {quiet && (
            <span
              className="char-tag"
              data-quiet="true"
              {...tip(
                'New agents never draw this one by themselves. You can still choose it, or switch it into the pool below.',
                { side: 'top' },
              )}
            >
              Not in the random pool
            </span>
          )}
        </div>
      )}
      {!avatarMode && (
        <label className="char-pool">
          <input
            type="checkbox"
            className="switch"
            role="switch"
            checked={inPool}
            onChange={onPool}
          />
          <span>In the random pool</span>
        </label>
      )}
      <button type="button" className="compact" onClick={onPick} disabled={current}>
        {current ? 'Current' : 'Choose'}
      </button>
    </div>
  );
}

export function CharacterPicker({ agentId, mode = 'agent', onClose }: Props) {
  const office = useOffice();
  const agents = useAgents();
  const settings = useSettings();
  const avatarMode = mode === 'avatar';
  const avatarId = ownerAvatarId(settings['owner.avatar']);
  const agent = avatarMode ? undefined : agents.find((a) => a.config.id === agentId);
  const [roster, setRoster] = useState<RosterCharacter[]>(() => characterRegistry.list());
  // One small WebGL renderer shared by every card; freed when the picker closes
  const [renderer] = useState(() => new PreviewRenderer(characterRegistry));
  const [error, setError] = useState<string | null>(null);
  // Add character: the dialog (on a dropped or picked file, or on one of your own to edit) and the
  // drop overlay
  const [adding, setAdding] = useState<{ path?: string; characterId?: string } | null>(null);
  const dropping = useFileDrop(adding === null, (path) => setAdding({ path }));

  useEffect(() => {
    void characterRegistry.load().then(() => setRoster(characterRegistry.list()));
    return characterRegistry.subscribe(() => setRoster(characterRegistry.list()));
  }, []);

  useEffect(() => () => renderer.dispose(), [renderer]);

  const pool = useMemo(
    () =>
      new Set(
        drawPool(
          roster.map((c) => ({ id: c.def.id, source: c.source, inRandomPool: c.def.inRandomPool })),
          settings['characters.excluded'],
          settings['characters.accepted'],
          settings['characters.included'],
        ),
      ),
    [roster, settings],
  );

  const apply = async (id: string) => {
    if (avatarMode) await settingsStore.set('owner.avatar', id);
    else if (agentId) await office.chooseCharacter(agentId, id);
  };

  const choose = async (character: RosterCharacter) => {
    setError(null);
    try {
      const accepted = settings['characters.accepted'];
      if (character.source === 'user' && !accepted.includes(character.def.id)) {
        await settingsStore.set('characters.accepted', [...accepted, character.def.id]);
      }
      await apply(character.def.id);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const reroll = async () => {
    setError(null);
    try {
      const next = agentId ? await office.rerollCharacter(agentId) : null;
      if (!next) setError('There is no other character in the random pool.');
      else onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const flipPool = (c: RosterCharacter) => {
    const next = togglePool(
      { id: c.def.id, source: c.source, inRandomPool: c.def.inRandomPool },
      pool.has(c.def.id),
      settings['characters.excluded'],
      settings['characters.included'],
    );
    void settingsStore.set('characters.excluded', next.excluded);
    void settingsStore.set('characters.included', next.included);
  };

  const flipFavorite = (c: RosterCharacter) => {
    const favorites = settings['characters.favorites'];
    void settingsStore.set(
      'characters.favorites',
      favorites.includes(c.def.id)
        ? favorites.filter((id) => id !== c.def.id)
        : [...favorites, c.def.id],
    );
  };

  const name = agent?.config.name;
  const groups = useMemo(() => groupRoster(roster), [roster]);
  return (
    <>
      <Modal
        title={avatarMode ? 'Your avatar' : name ? `${name}’s character` : 'Change character'}
        subtitle={
          avatarMode
            ? 'Pick who you are in the office. You lounge in the corner with a newspaper and react when you send or approve something.'
            : 'Pick who sits at this desk.'
        }
        onClose={onClose}
        busy={adding !== null}
        className="char-picker"
        footer={
          <>
            <span className="muted small char-hint">
              Drop a .vrm or .glb file anywhere here to add your own character.
            </span>
            <button type="button" className="secondary" onClick={() => setAdding({})}>
              <Icon icon={Plus} /> Add character…
            </button>
            {!avatarMode && (
              <button type="button" className="secondary" onClick={() => void reroll()}>
                Reroll
              </button>
            )}
            <button type="button" onClick={onClose}>
              Done
            </button>
          </>
        }
      >
        {groups.map((group) => (
          <section key={group.id} className="char-group" aria-labelledby={`char-group-${group.id}`}>
            <h3 id={`char-group-${group.id}`} className="char-group-title">
              {group.label}
              <span className="char-group-count">{group.items.length}</span>
            </h3>
            {group.items.length === 0 && group.id !== 'own' ? null : (
              <div className="char-grid">
                {group.items.map((c) => (
                  <Card
                    key={c.def.id}
                    character={c}
                    current={
                      avatarMode ? avatarId === c.def.id : agent?.config.characterId === c.def.id
                    }
                    inPool={pool.has(c.def.id)}
                    favorite={settings['characters.favorites'].includes(c.def.id)}
                    renderer={renderer}
                    avatarMode={avatarMode}
                    yours={avatarId === c.def.id}
                    onPick={() => void choose(c)}
                    onPool={() => flipPool(c)}
                    onFavorite={() => flipFavorite(c)}
                    {...(c.def.custom
                      ? { onEdit: () => setAdding({ characterId: c.def.id }) }
                      : {})}
                  />
                ))}
                {group.id === 'own' && (
                  <button type="button" className="char-add-card" onClick={() => setAdding({})}>
                    <Icon icon={Plus} size="lg" />
                    Add a character
                    <span className="muted">
                      A VRM, a .glb person or an animal. Drop a file anywhere in this window.
                    </span>
                  </button>
                )}
              </div>
            )}
          </section>
        ))}
        {error && <ErrorNote error={error} {...(name ? { agent: name } : {})} />}
        {!avatarMode && (
          <label className="switch-row">
            <span>
              <strong>New look at every launch</strong>
              <span className="muted small">
                Give everyone a fresh random character each time Crew starts.
              </span>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={settings['characters.reshuffle']}
              onChange={(e) => void settingsStore.set('characters.reshuffle', e.target.checked)}
            />
          </label>
        )}
      </Modal>
      {dropping &&
        document.querySelector('.modal.char-picker') &&
        createPortal(
          <div className="char-drop-overlay" aria-hidden="true">
            Drop the file to add it
          </div>,
          document.querySelector('.modal.char-picker') as Element,
        )}
      <Presence show={adding !== null} panel>
        {adding && (
          <CustomCharacterModal
            {...(adding.path ? { path: adding.path } : {})}
            {...(adding.characterId ? { characterId: adding.characterId } : {})}
            target={
              avatarMode
                ? { kind: 'avatar' }
                : agentId && name
                  ? { kind: 'agent', agentId, name }
                  : null
            }
            onClose={() => setAdding(null)}
          />
        )}
      </Presence>
    </>
  );
}
