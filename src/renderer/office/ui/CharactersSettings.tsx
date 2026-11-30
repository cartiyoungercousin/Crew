import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { FolderOpen, Pencil, Plus, Trash2 } from 'lucide-react';
import { ownerAvatarId } from '@shared/ownerAvatar';
import { CUSTOM_LIMITS } from '@shared/customCharacter/limits';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useAgents } from '../../shared/useAgents';
import { useSetting } from '../../shared/useSettings';
import { characterRegistry, type RosterCharacter } from '../character/registry';
import { CustomCharacterModal } from './CustomCharacterModal';
import { InlineEdit } from './InlineEdit';
import { Presence } from './Presence';
import { useCharacterPortrait } from './AgentSticker';
import { errorMessage } from './format';
import { kindOfDef, summaryLine, wornBy } from './customCharacterText';
import './customCharacter.css';

export function CharactersSettings() {
  const [, bump] = useState(0);
  const [avatar] = useSetting('owner.avatar');
  const agents = useAgents();
  const [open, setOpen] = useState<{ path?: string; characterId?: string } | null>(null);
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void characterRegistry.load().then(() => bump((n) => n + 1));
    return characterRegistry.subscribe(() => bump((n) => n + 1));
  }, []);

  const mine = characterRegistry.list().filter((c) => c.def.custom);
  const wearers = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const a of agents) {
      const id = a.config.characterId;
      if (id) out.set(id, [...(out.get(id) ?? []), a.config.name]);
    }
    const mine = ownerAvatarId(avatar);
    out.set(mine, ['you', ...(out.get(mine) ?? [])]);
    return out;
  }, [agents, avatar]);

  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    setOver(false);
    const file = event.dataTransfer.files[0];
    const path = file ? window.crew.getPathForFile(file) : '';
    if (path) setOpen({ path });
  };

  const remove = async (id: string): Promise<void> => {
    setError(null);
    try {
      const result = await window.crew.removeCustomCharacter(id);
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
    setRemoving(null);
  };

  return (
    <section
      className="setting-block"
      data-testid="characters-section"
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setOver(false);
      }}
      onDrop={onDrop}
    >
      <h3 className="setting-title">Characters</h3>
      <p className="setting-help">
        Bring your own VRM, person or animal. Files are copied into Crew and stay on this computer.
      </p>
      {mine.length === 0 ? (
        <div className="chars-drop" data-over={over}>
          Drop a .vrm, .glb or .gltf file here, or add one below.
        </div>
      ) : (
        <ul className="chars-list">
          {mine.map((c) => (
            <Row
              key={c.def.id}
              character={c}
              wornBy={wornBy(wearers.get(c.def.id) ?? [])}
              confirming={removing === c.def.id}
              onEdit={() => setOpen({ characterId: c.def.id })}
              onAskRemove={() => setRemoving(c.def.id)}
              onCancelRemove={() => setRemoving(null)}
              onRemove={() => void remove(c.def.id)}
            />
          ))}
        </ul>
      )}
      {error && <p className="small custom-footer-error">{error}</p>}
      <div className="setting-actions">
        <button
          type="button"
          className="secondary compact"
          disabled={mine.length >= CUSTOM_LIMITS.maxCharacters}
          onClick={() => setOpen({})}
        >
          <Icon icon={Plus} /> Add character…
        </button>
        <button
          type="button"
          className="ghost compact"
          onClick={() => void window.crew.revealCharactersFolder()}
          {...tip('Show the folder Crew keeps these in')}
        >
          <Icon icon={FolderOpen} /> Open folder
        </button>
      </div>
      <Presence show={open !== null} panel>
        {open && (
          <CustomCharacterModal
            {...(open.path ? { path: open.path } : {})}
            {...(open.characterId ? { characterId: open.characterId } : {})}
            target={{ kind: 'avatar' }}
            onClose={() => setOpen(null)}
          />
        )}
      </Presence>
    </section>
  );
}

function Row({
  character,
  wornBy: by,
  confirming,
  onEdit,
  onAskRemove,
  onCancelRemove,
  onRemove,
}: {
  character: RosterCharacter;
  wornBy: string;
  confirming: boolean;
  onEdit: () => void;
  onAskRemove: () => void;
  onCancelRemove: () => void;
  onRemove: () => void;
}) {
  const { def } = character;
  const portrait = useCharacterPortrait(def.id);
  const stats = def.custom?.stats;
  const meta = stats ? summaryLine(kindOfDef(def), stats.triangles, stats.fileBytes) : '';
  return (
    <li className="chars-row">
      <span className="chars-face" aria-hidden="true">
        {portrait ? <img src={portrait} alt="" draggable={false} /> : <span className="skeleton" />}
      </span>
      <span className="chars-text">
        <InlineEdit
          className="chars-name"
          value={def.name}
          label="name"
          maxLength={CUSTOM_LIMITS.maxNameLength}
          onSave={async (next) => {
            try {
              const result = await window.crew.updateCustomCharacter(def.id, { name: next });
              return result.ok ? { ok: true } : { ok: false, error: result.error };
            } catch (e) {
              return { ok: false, error: errorMessage(e) };
            }
          }}
        />
        <span className="chars-meta" data-confirm={confirming}>
          {confirming
            ? 'Remove it? Anyone wearing it gets a new character.'
            : by
              ? `${meta} · worn by ${by}`
              : meta}
        </span>
      </span>
      {confirming ? (
        <span className="chars-actions">
          <button type="button" className="secondary compact" onClick={onCancelRemove}>
            Keep
          </button>
          <button type="button" className="danger compact" onClick={onRemove}>
            Remove
          </button>
        </span>
      ) : (
        <span className="chars-actions">
          <button
            type="button"
            className="ghost icon-button compact"
            aria-label={`Edit ${def.name}`}
            onClick={onEdit}
            {...tip('Edit: height, facing, credit')}
          >
            <Icon icon={Pencil} />
          </button>
          <button
            type="button"
            className="ghost icon-button compact"
            aria-label={`Remove ${def.name}`}
            onClick={onAskRemove}
            {...tip('Remove')}
          >
            <Icon icon={Trash2} />
          </button>
        </span>
      )}
    </li>
  );
}
