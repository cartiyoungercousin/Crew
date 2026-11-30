// The "Engine" picker, the model field and the permission choices, shared by Hire and Agent
// settings

import { useState } from 'react';
import type { AdapterKind, EffortLevel, PermissionProfile } from '@shared/agent';
import { AUTO_MODE_WARNING, EFFORT_TEXT } from '@shared/chatOptions';
import {
  ENGINES,
  ENGINE_INFO,
  LATER_ENGINES,
  effortsFor,
  engineReadyIn,
  engineSetupLine,
  isEngine,
  profileText,
  profilesFor,
  type EngineKind,
} from '@shared/engines';
import { DEFAULT_MODEL_NAME, defaultModelNote, isListedModel, modelFamilies } from '@shared/models';
import type { AppState } from '@shared/state';
import { tip } from '../../shared/theme/TooltipHost';
import { Select } from './Select';

/** One plain line about the engine's setup ("Ready 2.1.3.", "Not installed. Install ..."). */
export function engineSetupText(engine: EngineKind, state: AppState | null): string {
  if (engine !== 'claude-cli') return engineSetupLine(engine, state?.engines?.[engine]);
  const cli = state?.cliStatus ?? null;
  const info = ENGINE_INFO['claude-cli'];
  if (!cli) return 'Checking…';
  if (!cli.installed) return `Not installed. ${info.installHint}`;
  if (!cli.loggedIn) return `Not signed in. ${info.signInHint}`;
  return `Ready${cli.version ? ` ${cli.version}` : ''}.`;
}

// The engine select: Practice, each engine with its state, and the researched-but-not-yet tools
// greyed out
export function EngineSelect({
  value,
  onChange,
  state,
  allowPractice = true,
}: {
  value: AdapterKind;
  onChange: (adapter: AdapterKind) => void;
  state: AppState | null;
  allowPractice?: boolean;
}) {
  return (
    <>
      <Select
        value={value}
        onChange={(e) => onChange(e.target.value as AdapterKind)}
        aria-label="Engine"
        data-testid="engine-select"
      >
        {allowPractice && <option value="mock">Practice (no AI)</option>}
        {ENGINES.map((engine) => {
          const ready = engineReadyIn(state, engine);
          const info = ENGINE_INFO[engine];
          return (
            <option key={engine} value={engine}>
              {info.label} · {info.maker}
              {ready ? '' : ' (set up first)'}
            </option>
          );
        })}
        {LATER_ENGINES.map((later) => (
          <option key={later.label} value={`later:${later.label}`} disabled>
            {later.label} · not yet ({later.reason})
          </option>
        ))}
      </Select>
    </>
  );
}

// The line under the engine select.
export function EngineHint({ adapter, state }: { adapter: AdapterKind; state: AppState | null }) {
  if (!isEngine(adapter)) {
    return <span className="field-hint">Scripted practice turns. Nothing is sent anywhere.</span>;
  }
  const ready = engineReadyIn(state, adapter);
  return (
    <span
      className="field-hint"
      data-tone={ready ? undefined : 'warn'}
      data-testid="engine-setup-line"
    >
      {engineSetupText(adapter, state)}
    </span>
  );
}

export function ModelField({
  adapter,
  value,
  onChange,
}: {
  adapter: AdapterKind;
  value: string;
  onChange: (model: string) => void;
}) {
  const engine = isEngine(adapter) ? adapter : null;
  const families = modelFamilies(engine);
  const custom = value !== '' && !isListedModel(engine, value);
  const [typing, setTyping] = useState(custom);
  const showInput = engine !== null && (typing || custom);
  return (
    <>
      <Select
        value={showInput ? '__other' : value}
        disabled={!engine}
        onChange={(e) => {
          if (e.target.value === '__other') {
            setTyping(true);
            return;
          }
          setTyping(false);
          onChange(e.target.value);
        }}
        aria-label="Model"
      >
        {/* "Default" alone fits the half-width select; whose choice it is is in the tooltip */}
        <option value="" title={engine ? defaultModelNote(ENGINE_INFO[engine].label) : undefined}>
          {DEFAULT_MODEL_NAME}
        </option>
        {families.map((family) => (
          <optgroup key={family.name} label={family.name}>
            {family.choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label} · {choice.id}
              </option>
            ))}
          </optgroup>
        ))}
        {engine && <option value="__other">Other model…</option>}
      </Select>
      {showInput && (
        <input
          type="text"
          value={value}
          maxLength={64}
          placeholder="Model name or full id"
          aria-label="Model name"
          onChange={(e) => onChange(e.target.value.trim())}
        />
      )}
    </>
  );
}

export function EffortField({
  adapter,
  value,
  onChange,
}: {
  adapter: AdapterKind;
  value: EffortLevel | null;
  onChange: (effort: EffortLevel | null) => void;
}) {
  const levels = effortsFor(adapter);
  if (levels.length === 0) return null;
  const current = value !== null && levels.includes(value) ? value : '';
  return (
    <Select
      value={current}
      onChange={(e) => onChange(e.target.value === '' ? null : (e.target.value as EffortLevel))}
      aria-label="Effort"
      data-testid="effort-select"
    >
      <option value="">Default</option>
      {levels.map((level) => (
        <option key={level} value={level}>
          {EFFORT_TEXT[level].name}
        </option>
      ))}
    </Select>
  );
}

export function PermissionOptions({
  adapter,
  value,
  onChange,
  name,
  disabled,
}: {
  adapter: AdapterKind;
  value: PermissionProfile;
  onChange: (profile: PermissionProfile) => void;
  name: string;
  disabled?: boolean;
}) {
  const engine = isEngine(adapter) ? adapter : null;
  const order = profilesFor(adapter);
  return (
    <fieldset className="field form-perms" disabled={disabled ?? !engine}>
      <legend className="field-label">Permissions</legend>
      {order.map((profile) => {
        const text = profileText(adapter, profile);
        return (
          <label className="option" key={profile}>
            <input
              type="radio"
              name={name}
              checked={value === profile}
              onChange={() => onChange(profile)}
            />
            <span className="option-name">{text.name}</span>
            {/* one line each (the note is cut when the dialog is narrow): the whole note on hover */}
            <span className="option-note" {...tip(text.note)}>
              {text.note}
            </span>
          </label>
        );
      })}
      {engine && !ENGINE_INFO[engine].approvalsInCrew && (
        <span className="field-hint" data-testid="approvals-elsewhere">
          {ENGINE_INFO[engine].approvalNote}
        </span>
      )}
      {value === 'auto' && (
        <span className="field-hint" data-tone="warn" data-testid="auto-mode-warning">
          {AUTO_MODE_WARNING}
        </span>
      )}
    </fieldset>
  );
}
