import { useState, type FormEvent } from 'react';
import { MAX_NAME_LENGTH, type AgentState } from '@shared/agent';
import {
  CHARACTER_PREFERENCES,
  MAX_TEMPLATE_INSTRUCTIONS,
  permissionWords,
  type CharacterPreference,
} from '@shared/agentTemplates';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { Modal } from '../Modal';
import { Select } from '../Select';

const PREFERENCE_LABEL: Record<CharacterPreference, string> = {
  any: 'Any character',
  anime: 'Anime',
  people: 'People',
  animals: 'Animals',
};

export function SaveTemplateDialog({ agent, onClose }: { agent: AgentState; onClose: () => void }) {
  const config = agent.config;
  const [name, setName] = useState(config.name);
  const [instructions, setInstructions] = useState('');
  const [character, setCharacter] = useState<CharacterPreference>('any');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const valid = name.trim() !== '';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.saveAgentTemplate({
        name: name.trim(),
        role: config.role.trim() === '' ? 'Agent' : config.role.trim(),
        permissionProfile: config.permissionProfile,
        model: config.adapter === 'claude-cli' ? config.model : null,
        instructions,
        character,
      });
      if (result.ok) {
        setSaved(true);
        window.setTimeout(onClose, 800);
      } else {
        setError(result.error);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Save as template"
      subtitle={`${config.role || 'Agent'} · ${permissionWords(config.permissionProfile)}${config.model ? ` · ${config.model}` : ''}`}
      onClose={onClose}
      busy={busy}
      onSubmit={(e) => void submit(e)}
      className="save-template"
      footer={
        <>
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" disabled={!valid || busy || saved}>
            {saved ? 'Saved' : busy ? 'Saving…' : 'Save template'}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">Template name</span>
        <input
          type="text"
          value={name}
          maxLength={MAX_NAME_LENGTH}
          autoFocus
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="field">
        <span className="field-label">Instructions</span>
        <textarea
          rows={4}
          value={instructions}
          maxLength={MAX_TEMPLATE_INSTRUCTIONS}
          placeholder="How this role works. A note for you: Crew never sends it to an agent by itself."
          onChange={(e) => setInstructions(e.target.value)}
        />
      </label>
      <div className="field">
        <span className="field-label">Character</span>
        <Select
          value={character}
          onChange={(e) => setCharacter(e.target.value as CharacterPreference)}
          aria-label="Character preference"
        >
          {CHARACTER_PREFERENCES.map((c) => (
            <option key={c} value={c}>
              {PREFERENCE_LABEL[c]}
            </option>
          ))}
        </Select>
      </div>
      {error && <ErrorNote error={error} />}
    </Modal>
  );
}
