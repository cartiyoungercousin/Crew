import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { rankEntries, sortByGroup, type PaletteGroup } from '@shared/palette';
import { Icon } from '../../../shared/theme/Icon';
import { Presence } from '../Presence';
import { usePaletteCommands, type PaletteCommand, type PaletteContext } from './commands';
import { closePalette, togglePalette, usePaletteOpen } from './paletteState';

const QUIET_GROUPS: readonly PaletteGroup[] = [
  'Go to',
  'Projects',
  'Panels',
  'Actions',
  'Interface',
];

interface Props extends PaletteContext {
  extra?: readonly PaletteCommand[];
}

export function CommandPaletteHost(props: Props) {
  const isOpen = usePaletteOpen();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if ((k === 'k' && !e.shiftKey) || (k === 'p' && e.shiftKey)) {
        e.preventDefault();
        togglePalette();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <Presence show={isOpen} panel>
      {isOpen && <Palette {...props} />}
    </Presence>
  );
}

function Palette({ extra, onOpenChat, onSelectRoom }: Props) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
  const all = usePaletteCommands({ onOpenChat, onSelectRoom }, extra);

  const shown = useMemo(() => {
    const quiet = query.trim() === '';
    const pool = quiet ? all.filter((c) => QUIET_GROUPS.includes(c.group)) : all;
    const ranked = rankEntries(pool, query, quiet ? 80 : 40) as PaletteCommand[];
    return quiet ? (sortByGroup(ranked) as PaletteCommand[]) : ranked;
  }, [all, query]);

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [index, shown]);

  const at = Math.min(Math.max(index, 0), shown.length - 1);
  const choose = (command: PaletteCommand | undefined): void => {
    if (!command) return;
    closePalette();
    // after the palette has gone, so a panel it opens takes the focus
    window.setTimeout(command.run, 0);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex(Math.max(0, Math.min(shown.length - 1, at + 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex(Math.max(0, at - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(shown[at]);
    } else if (e.key === 'Tab') {
      // the field is the only stop
      e.preventDefault();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePalette();
    }
  };

  const quiet = query.trim() === '';
  const headings = shown.map((c, i) =>
    quiet && (i === 0 || shown[i - 1]!.group !== c.group) ? c.group : null,
  );
  return (
    <div
      className="palette-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closePalette();
      }}
    >
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Go to or run a command"
        onKeyDown={onKeyDown}
        data-testid="palette"
      >
        <div className="palette-field">
          <Icon icon={Search} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="Go to a view, project or agent, or run a command"
            aria-label="Go to or run a command"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={shown[at] ? `palette-${shown[at]!.id}` : undefined}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
          />
        </div>
        <ul id="palette-list" role="listbox" aria-label="Results" ref={listRef}>
          {shown.map((c, i) => {
            const heading = headings[i];
            return (
              <li key={c.id} role="presentation">
                {heading && (
                  <div className="palette-group" aria-hidden="true">
                    {heading}
                  </div>
                )}
                <div
                  id={`palette-${c.id}`}
                  role="option"
                  aria-selected={i === at}
                  className="palette-item"
                  onMouseEnter={() => setIndex(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(c);
                  }}
                >
                  <span className="palette-label">{c.label}</span>
                  {!quiet && <span className="palette-where">{c.group}</span>}
                  {c.hint && <span className="palette-hint">{c.hint}</span>}
                  {c.current && <span className="palette-current">here</span>}
                  {c.kbd && <kbd>{c.kbd}</kbd>}
                </div>
              </li>
            );
          })}
          {shown.length === 0 && (
            <li className="palette-none">Nothing matches. Try fewer words.</li>
          )}
        </ul>
        <footer className="palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> choose
          </span>
          <span>
            <kbd>Enter</kbd> go
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
          <span className="palette-foot-gap" />
          <span>{isMac ? '⌘K' : 'Ctrl+K'}</span>
        </footer>
      </div>
    </div>
  );
}
