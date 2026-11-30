import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Check, ChevronDown, Cpu, Gauge, ShieldCheck } from 'lucide-react';
import type { AgentState, EffortLevel, PermissionProfile } from '@shared/agent';
import {
  AUTO_MODE_WARNING,
  EFFORT_TEXT,
  effectiveEffort,
  effortName,
  profileNeedsWarning,
} from '@shared/chatOptions';
import { CLAUDE_APP_MODE_NAME, claudeAppModeNote } from '@shared/claudeModes';
import { ENGINE_INFO, isEngine, profileText, profilesFor } from '@shared/engines';
import type { AgentSettingsPatch } from '@shared/ipc';
import {
  DEFAULT_MODEL_NAME,
  defaultModelNote,
  isListedModel,
  modelChipParts,
  modelDescription,
  modelFamilies,
  modelLabel,
} from '@shared/models';
import { shortName } from '../../../shared/copy';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { errorMessage } from '../format';
import { rememberAutoWarning, autoWarningSeen } from './pickerMemory';
import { MODEL_NAME, type Picker } from './slashCommands';

interface Props {
  agent: AgentState;
  open: Picker | null;
  onOpen: (picker: Picker | null) => void;
  confirmAuto?: boolean;
  onError: (message: string | null) => void;
  compact?: boolean;
}

export function ComposerPickers({ agent, open, onOpen, confirmAuto, onError, compact }: Props) {
  const { adapter, model, permissionProfile } = agent.config;
  const engine = isEngine(adapter) ? adapter : null;
  const wrapRef = useRef<HTMLDivElement>(null);
  if (!engine) return null; // the practice agent has no model, effort or modes to pick
  const info = ENGINE_INFO[engine];
  const effort = effectiveEffort(adapter, agent.config.effort);
  const locked = agent.busy;
  const who = shortName(agent.config.name);
  const lockedTip = `Locked while ${who} works. Stop the turn or wait, then change it for the next message.`;

  const toggle = (picker: Picker) => onOpen(open === picker ? null : picker);
  // the chosen model by name ("Opus 5.5", "Latest Opus", "Default")
  const chip = modelChipParts(model, agent.model, { short: true });
  const lastTurn = agent.model ? ` Last turn ran on ${modelLabel(agent.model)}.` : '';

  return (
    <div className="pickers" ref={wrapRef} data-compact={compact ? 'true' : undefined}>
      <button
        type="button"
        className="ghost compact pick-chip"
        data-picker="model"
        aria-haspopup="menu"
        aria-expanded={open === 'model'}
        aria-label={`Model: ${modelDescription(model, info.label)}`}
        disabled={locked}
        onClick={() => toggle('model')}
        {...tip(locked ? lockedTip : `Model: ${modelDescription(model, info.label)}.${lastTurn}`)}
      >
        <Icon icon={Cpu} size={14} />
        <span className="pick-text">
          {chip.main}
          {chip.used && (
            <span className="pick-used" data-testid="pick-model-used">
              {' '}
              · {chip.used}
            </span>
          )}
        </span>
        <Icon icon={ChevronDown} size={12} className="pick-caret" />
      </button>
      {info.efforts.length > 0 && (
        <button
          type="button"
          className="ghost compact pick-chip"
          data-picker="effort"
          data-set={effort ? 'true' : undefined}
          aria-haspopup="menu"
          aria-expanded={open === 'effort'}
          aria-label={`Effort: ${effortName(effort)}`}
          disabled={locked}
          onClick={() => toggle('effort')}
          {...tip(locked ? lockedTip : `Effort: ${effortName(effort)}. How hard it thinks.`)}
        >
          <Icon icon={Gauge} size={14} />
          <span className="pick-text">{effort ? EFFORT_TEXT[effort].name : 'Effort'}</span>
          <Icon icon={ChevronDown} size={12} className="pick-caret" />
        </button>
      )}
      <button
        type="button"
        className="ghost compact pick-chip"
        data-picker="mode"
        data-profile={permissionProfile}
        aria-haspopup="menu"
        aria-expanded={open === 'mode'}
        aria-label={`Permission mode: ${profileText(adapter, permissionProfile).name}`}
        disabled={locked}
        onClick={() => toggle('mode')}
        {...tip(
          locked
            ? lockedTip
            : `Permissions: ${profileText(adapter, permissionProfile).name}. ${profileText(adapter, permissionProfile).note}${
                engine === 'claude-cli' ? ` ${claudeAppModeNote(permissionProfile)}` : ''
              } Applies from the next message.`,
        )}
      >
        <Icon icon={ShieldCheck} size={14} />
        <span className="pick-text">
          {compact ? '' : <span className="pick-prefix">Permissions: </span>}
          {profileText(adapter, permissionProfile).name}
        </span>
        <Icon icon={ChevronDown} size={12} className="pick-caret" />
      </button>
      {open !== null && !locked && (
        <ChoiceMenu
          agent={agent}
          picker={open}
          effort={effort}
          confirmAuto={confirmAuto === true}
          anchor={wrapRef}
          onClose={(refocus) => {
            onOpen(null);
            if (refocus) {
              wrapRef.current?.querySelector<HTMLButtonElement>(`[data-picker="${open}"]`)?.focus();
            }
          }}
          onError={onError}
        />
      )}
    </div>
  );
}

interface MenuProps {
  agent: AgentState;
  picker: Picker;
  effort: EffortLevel | null;
  confirmAuto: boolean;
  anchor: RefObject<HTMLDivElement | null>;
  onClose: (refocus: boolean) => void;
  onError: (message: string | null) => void;
}

function ChoiceMenu({ agent, picker, effort, confirmAuto, anchor, onClose, onError }: MenuProps) {
  const { adapter, model, permissionProfile, id } = agent.config;
  const engine = isEngine(adapter) ? adapter : 'claude-cli';
  const info = ENGINE_INFO[engine];
  const menuRef = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [askAuto, setAskAuto] = useState(confirmAuto && !autoWarningSeen());
  const families = modelFamilies(engine);
  const custom = model !== null && !isListedModel(engine, model);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState(custom ? (model ?? '') : '');

  // Click anywhere else closes the menu (the chips toggle it themselves).
  useEffect(() => {
    const close = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && (menuRef.current?.contains(target) || anchor.current?.contains(target))) return;
      onClose(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [anchor, onClose]);

  // focus the current choice when the menu opens, so the arrows start from it.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const current =
      menu.querySelector<HTMLElement>('[aria-checked="true"]') ??
      menu.querySelector<HTMLElement>('[role="menuitemradio"]');
    current?.focus();
  }, [picker, askAuto]);

  const apply = async (patch: AgentSettingsPatch) => {
    if (saving) return;
    setSaving(true);
    onError(null);
    try {
      const result = await window.crew.updateAgent(id, patch);
      if (!result.ok) onError(result.error);
      else onClose(true);
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      // the menu peels first: the chat panel's own Esc (restore size, close) waits for the next
      // press
      e.preventDefault();
      e.stopPropagation();
      if (askAuto) setAskAuto(false);
      else onClose(true);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const items = [
      ...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []),
    ];
    if (items.length === 0) return;
    e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };

  const option = (
    key: string,
    checked: boolean,
    name: string,
    note: string | null,
    run: () => void,
    id?: boolean,
  ) => (
    <button
      key={key}
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      className="pick-option"
      data-id-note={id ? 'true' : undefined}
      disabled={saving}
      data-value={key}
      onClick={run}
    >
      <span className="pick-check" aria-hidden="true">
        {checked && <Icon icon={Check} size={14} />}
      </span>
      <span className="pick-option-name">{name}</span>
      {note &&
        (id ? (
          <code className="pick-option-note pick-option-id">{note}</code>
        ) : (
          <span className="pick-option-note">{note}</span>
        ))}
    </button>
  );

  let title: string;
  let body: ReactNode;
  let foot: string | null;

  if (picker === 'model') {
    title = 'Model';
    foot = `Sent to ${info.label} as ${engine === 'claude-cli' ? '--model' : '-m'} <id>.${
      agent.model && agent.model !== model
        ? ` The last turn ran on ${modelDescription(agent.model, info.label)}.`
        : ''
    }`;
    const submitTyped = () => {
      const name = typed.trim();
      if (name === '') return;
      if (!MODEL_NAME.test(name)) {
        onError(`That is not a model name: ${name}.`);
        return;
      }
      void apply({ model: name });
    };
    body = (
      <>
        {option(
          '',
          model === null,
          DEFAULT_MODEL_NAME,
          defaultModelNote(info.label),
          () => void apply({ model: null }),
        )}
        {families.map((family) => (
          <div
            key={family.name}
            className="pick-group"
            role="group"
            aria-label={family.name}
            data-family={family.name}
          >
            <div className="pick-group-title" aria-hidden="true">
              {family.name}
            </div>
            {family.choices.map((choice) =>
              option(
                choice.id,
                model === choice.id,
                choice.label,
                choice.id,
                () => void apply({ model: choice.id }),
                true,
              ),
            )}
          </div>
        ))}
        {custom &&
          model &&
          (modelLabel(model) === model
            ? option(model, true, model, 'Typed by you', () => onClose(true))
            : option(model, true, modelLabel(model), model, () => onClose(true), true))}
        {typing ? (
          <form
            className="pick-other"
            onSubmit={(e) => {
              e.preventDefault();
              submitTyped();
            }}
          >
            <input
              type="text"
              value={typed}
              maxLength={64}
              placeholder="Model name or full id"
              aria-label="Model name"
              autoFocus
              onChange={(e) => setTyped(e.target.value)}
            />
            <button type="submit" className="compact" disabled={typed.trim() === '' || saving}>
              Use
            </button>
          </form>
        ) : (
          <button
            type="button"
            role="menuitemradio"
            aria-checked={false}
            className="pick-option pick-option-other"
            onClick={() => setTyping(true)}
          >
            <span className="pick-check" aria-hidden="true" />
            <span className="pick-option-name">Other model…</span>
          </button>
        )}
      </>
    );
  } else if (picker === 'effort') {
    title = 'Effort';
    foot =
      engine === 'codex-cli'
        ? 'Sent to Codex as -c model_reasoning_effort=<level>.'
        : `Sent to ${info.label} as ${info.effortFlag ?? ''} <level>. Not every model takes every level.`;
    body = (
      <>
        {option(
          '',
          effort === null,
          'Default',
          'The engine decides.',
          () => void apply({ effort: null }),
        )}
        {info.efforts.map((level) =>
          option(
            level,
            effort === level,
            EFFORT_TEXT[level].name,
            EFFORT_TEXT[level].note,
            () => void apply({ effort: level }),
          ),
        )}
      </>
    );
  } else {
    title = 'Permission mode';
    foot = info.approvalsInCrew
      ? 'Every step still passes your guard rules. Crew never turns its checks off.'
      : info.approvalNote;
    const choose = (profile: PermissionProfile) => {
      if (profile === permissionProfile) {
        onClose(true);
        return;
      }
      if (profileNeedsWarning(profile) && !autoWarningSeen()) {
        setAskAuto(true);
        return;
      }
      void apply({ permissionProfile: profile });
    };
    body = askAuto ? (
      <div className="pick-warning" role="alert" data-testid="auto-mode-confirm">
        <p>{AUTO_MODE_WARNING}</p>
        <div className="pick-warning-actions">
          <button type="button" className="secondary compact" onClick={() => setAskAuto(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="compact"
            data-testid="auto-mode-use"
            disabled={saving}
            onClick={() => {
              rememberAutoWarning();
              void apply({ permissionProfile: 'auto' });
            }}
          >
            Use Auto
          </button>
        </div>
      </div>
    ) : (
      <>
        {profilesFor(adapter).map((profile) => {
          const text = profileText(adapter, profile);
          const appName = engine === 'claude-cli' ? CLAUDE_APP_MODE_NAME[profile] : null;
          return option(
            profile,
            permissionProfile === profile,
            text.name,
            appName && appName !== text.name ? `${text.note} Claude app: ${appName}.` : text.note,
            () => choose(profile),
          );
        })}
      </>
    );
  }

  return (
    <div
      ref={menuRef}
      className="pick-menu"
      role="menu"
      aria-label={title}
      data-picker={picker}
      data-testid={`pick-menu-${picker}`}
      onKeyDown={onKeyDown}
    >
      <div className="pick-menu-title">{title}</div>
      <div className="pick-menu-body">{body}</div>
      {foot && !askAuto && <p className="pick-menu-foot">{foot}</p>}
    </div>
  );
}
