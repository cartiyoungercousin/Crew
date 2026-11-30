// Running a slash command typed in a composer (the chat panel's and a Chats tile's).

import type { AgentState } from '@shared/agent';
import {
  effortName,
  profileNeedsWarning,
  resolveSlash,
  type SlashAction,
} from '@shared/chatOptions';
import { profileText } from '@shared/engines';
import { errorMessage } from '../format';
import { replaceTextWithNotice, setDraftText } from './composerStore';
import { autoWarningSeen } from './pickerMemory';

export const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,63}$/;

export type Picker = 'model' | 'effort' | 'mode';

export type SlashOutcome =
  { handled: false } | { handled: true; error?: string; open?: Picker; confirmAuto?: boolean };

export async function runSlash(agent: AgentState, text: string): Promise<SlashOutcome> {
  const id = agent.config.id;
  const action: SlashAction = resolveSlash(text, agent.config.adapter, MODEL_NAME);
  const apply = async (
    patch: Parameters<typeof window.crew.updateAgent>[1],
    done: string,
  ): Promise<SlashOutcome> => {
    try {
      const result = await window.crew.updateAgent(id, patch);
      if (!result.ok) return { handled: true, error: result.error };
      replaceTextWithNotice(id, done);
      return { handled: true };
    } catch (e) {
      return { handled: true, error: errorMessage(e) };
    }
  };

  // A running turn keeps its settings (main refuses the change too): say so plainly instead of a
  // refusal later
  const changes = !['none', 'send', 'error', 'help'].includes(action.kind);
  if (changes && agent.busy) {
    return {
      handled: true,
      error: `${agent.config.name} is working. Run it again when this turn ends, or press Stop first.`,
    };
  }

  switch (action.kind) {
    case 'none':
    case 'send':
      return { handled: false };
    case 'error':
      return { handled: true, error: action.message };
    case 'help':
      // the menu itself is the help: a bare "/" lists every command with a line each
      setDraftText(id, '/');
      return { handled: true };
    case 'pick':
      setDraftText(id, '');
      return { handled: true, open: action.picker };
    case 'new-session':
      try {
        const result = await window.crew.newSession(id);
        if (!result.ok) return { handled: true, error: result.error };
        replaceTextWithNotice(
          id,
          'Fresh start: the next message begins a new conversation. The chat above stays for reference.',
        );
        return { handled: true };
      } catch (e) {
        return { handled: true, error: errorMessage(e) };
      }
    case 'set-model':
      return apply(
        { model: action.model },
        `Model: ${action.model ?? 'the default'}. It applies from the next message.`,
      );
    case 'set-effort':
      return apply(
        { effort: action.effort },
        `Effort: ${effortName(action.effort)}. It applies from the next message.`,
      );
    case 'set-profile': {
      if (profileNeedsWarning(action.profile) && !autoWarningSeen()) {
        // Auto is switched on from the picker, where its one-time explanation is shown first
        setDraftText(id, '');
        return { handled: true, open: 'mode', confirmAuto: true };
      }
      return apply(
        { permissionProfile: action.profile },
        `Mode: ${profileText(agent.config.adapter, action.profile).name}. It applies from the next message.`,
      );
    }
  }
}
