import { useEffect, useState } from 'react';
import { tip } from '../../shared/theme/TooltipHost';
import { useOwnAgents } from '../../shared/useAgents';
import { getLocalVoices, onVoicesChanged, testVoice } from '../voice/narrationPlayer';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { Select } from './Select';
import './settingsSections.css';

/** The names of the voices this computer has built in (the only ones Crew will use) */
function useLocalVoiceNames(): string[] {
  const [names, setNames] = useState(() => getLocalVoices().map((v) => v.name));
  useEffect(() => onVoicesChanged(() => setNames(getLocalVoices().map((v) => v.name))), []);
  return names;
}

export function VoicesSettings() {
  const agents = useOwnAgents();
  const voices = useLocalVoiceNames();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  if (agents.length === 0) return null;

  const choose = async (agentId: string, voice: string) => {
    setError(null);
    try {
      const result = await window.crew.updateAgent(agentId, { voice: voice === '' ? null : voice });
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const test = (voice: string | null) => {
    setError(null);
    setNote(null);
    const result = testVoice(voice);
    if (result.ok) setNote('Speaking a test sentence…');
    else if (result.reason === 'muted') setNote('Sound is muted.');
    else if (result.reason === 'volume') setNote('The voice volume is at zero.');
    else setError('No local voice is installed on this computer.');
  };

  return (
    <section className="setting-block" data-testid="voices-section">
      <h3
        className="setting-title"
        {...tip('Only voices built into this computer are listed. Nothing is sent online.', {
          side: 'left',
        })}
      >
        Voices
      </h3>
      {agents.map((agent) => {
        const current = agent.config.voice;
        return (
          <div className="setting-row voice-row" key={agent.config.id} data-testid="voice-row">
            <span className="setting-label voice-agent">{agent.config.name}</span>
            <div className="workspace-line">
              <Select
                value={current ?? ''}
                aria-label={`${agent.config.name}’s voice`}
                onChange={(e) => void choose(agent.config.id, e.target.value)}
              >
                <option value="">Default</option>
                {voices.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
                {current !== null && !voices.includes(current) && (
                  <option value={current}>{current} (not installed)</option>
                )}
              </Select>
              <button type="button" className="secondary compact" onClick={() => test(current)}>
                Test
              </button>
            </div>
          </div>
        );
      })}
      {note && <p className="muted small">{note}</p>}
      {error && <ErrorNote error={error} />}
    </section>
  );
}
