import { createContext, useContext, type FocusEvent, type KeyboardEvent } from 'react';
import type { ModulePanelId } from '@shared/dashModules/prefs';

export interface ModulesNav {
  openChat: (agentId: string) => void;
  // Panels left out for now because they have no data (moving a panel steps over them).
  unavailable: readonly ModulePanelId[];
}

export const NavContext = createContext<ModulesNav>({ openChat: () => undefined, unavailable: [] });

export const useNav = (): ModulesNav => useContext(NavContext);

const itemsOf = (list: HTMLElement): HTMLElement[] => [
  ...list.querySelectorAll<HTMLElement>('[data-rove]'),
];

export const rovingList = {
  onKeyDown: (e: KeyboardEvent<HTMLElement>): void => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const all = itemsOf(e.currentTarget);
    const at = all.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    const next =
      e.key === 'ArrowDown'
        ? Math.min(all.length - 1, at + 1)
        : e.key === 'ArrowUp'
          ? Math.max(0, at - 1)
          : e.key === 'Home'
            ? 0
            : all.length - 1;
    e.preventDefault();
    all[next]?.focus();
  },
  onFocus: (e: FocusEvent<HTMLElement>): void => {
    const target = e.target as HTMLElement;
    if (!target.hasAttribute('data-rove')) return;
    for (const el of itemsOf(e.currentTarget)) el.tabIndex = el === target ? 0 : -1;
  },
  onBlur: (e: FocusEvent<HTMLElement>): void => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    itemsOf(e.currentTarget).forEach((el, i) => {
      el.tabIndex = i === 0 ? 0 : -1;
    });
  },
};

export const rovingItem = (index: number): { 'data-rove': ''; tabIndex: number } => ({
  'data-rove': '',
  tabIndex: index === 0 ? 0 : -1,
});
