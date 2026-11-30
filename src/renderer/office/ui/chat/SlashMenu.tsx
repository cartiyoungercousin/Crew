// The list that opens above a composer while the box holds only "/word"

import { useState, type KeyboardEvent } from 'react';
import type { AdapterKind } from '@shared/agent';
import { slashMenu, type SlashCommand } from '@shared/chatOptions';

export interface SlashMenuState {
  items: SlashCommand[] | null;
  active: number;
  onKey: (e: KeyboardEvent<HTMLTextAreaElement>) => boolean | { run: string };
  pick: (command: SlashCommand) => void;
}

export function useSlashMenu(
  text: string,
  adapter: AdapterKind,
  setText: (text: string) => void,
): SlashMenuState {
  const [active, setActive] = useState(0);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const found = slashMenu(text, adapter);
  const items = found && found.length > 0 && closedFor !== text ? found : null;
  const at = items ? Math.min(active, items.length - 1) : 0;

  const pick = (command: SlashCommand) => {
    // a command that takes words gets a space after it
    setText(`/${command.name}${command.args ? ' ' : ''}`);
    setActive(0);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>): boolean | { run: string } => {
    if (!items) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((at + step + items.length) % items.length);
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setClosedFor(text);
      return true;
    }
    const chosen = items[at];
    if (!chosen) return false;
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      pick(chosen);
      return true;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      setActive(0);
      return { run: `/${chosen.name}` };
    }
    return false;
  };

  return { items, active: at, onKey, pick };
}

export function SlashMenu({ state, id }: { state: SlashMenuState; id: string }) {
  if (!state.items) return null;
  return (
    <div
      className="slash-menu"
      role="listbox"
      id={id}
      aria-label="Commands"
      data-testid="slash-menu"
    >
      {state.items.map((command, index) => (
        <div
          key={command.name}
          role="option"
          id={`${id}-${command.name}`}
          aria-selected={index === state.active}
          className="slash-item"
          data-command={command.name}
          onMouseDown={(e) => {
            // keep the focus in the box
            e.preventDefault();
            state.pick(command);
          }}
        >
          <span className="slash-name">
            /{command.name}
            {command.args && <span className="slash-args"> {command.args}</span>}
          </span>
          <span className="slash-summary">{command.summary}</span>
          {command.handledBy === 'engine' && <span className="slash-tag">engine</span>}
        </div>
      ))}
      <div className="slash-foot">Other /commands are sent to the engine as typed.</div>
    </div>
  );
}
