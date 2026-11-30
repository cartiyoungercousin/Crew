import {
  Menu,
  Tray,
  nativeImage,
  type MenuItemConstructorOptions,
  type NativeImage,
} from 'electron';
import { attentionOf, type MonitorAgent } from '@shared/monitor';
import { nextNeeds } from '@shared/nextNeeds';
import { appIconPath } from './appIcon';
import { attentionCount, dotBitmap } from './attention';

export type TrayAction = 'show' | 'desk' | 'jump' | 'quit';

export type TrayItem =
  | { kind: 'action'; id: TrayAction; label: string; enabled: boolean; checked?: boolean }
  | { kind: 'separator' };

export interface TrayModel {
  tooltip: string;
  /** Agents that need the user (a waiting approval or an error) */
  needs: number;
  /** show the amber dot on the icon */
  dot: boolean;
  items: TrayItem[];
}

const MAX_TOOLTIP = 127;

export function trayTooltip(needs: number, names: readonly string[] = []): string {
  if (needs <= 0) return 'Crew';
  const clean = names.map((n) => n.replace(/\s+/g, ' ').trim()).filter((n) => n !== '');
  let text: string;
  if (clean.length === 1 && needs === 1) text = `Crew: ${clean[0]} needs you`;
  else if (clean.length === 2 && needs === 2) text = `Crew: ${clean[0]} and ${clean[1]} need you`;
  else if (clean.length > 0) text = `Crew: ${needs} need you: ${clean.join(', ')}`;
  else text = `Crew: ${needs} ${needs === 1 ? 'needs' : 'need'} you`;
  return text.length <= MAX_TOOLTIP ? text : `${text.slice(0, MAX_TOOLTIP - 1).trimEnd()}…`;
}

export function trayModel(
  agents: readonly MonitorAgent[],
  deskVisible: boolean,
  options: { pro?: boolean } = {},
): TrayModel {
  const needs = attentionCount(agents);
  const names = agents.filter((a) => attentionOf(a) !== null).map((a) => a.config.name);
  return {
    tooltip: trayTooltip(needs, names),
    needs,
    dot: needs > 0,
    items: [
      { kind: 'action', id: 'show', label: 'Show Crew', enabled: true },
      {
        kind: 'action',
        id: 'desk',
        label: options.pro ? 'Status strip' : 'Desk buddies',
        enabled: true,
        checked: deskVisible,
      },
      {
        kind: 'action',
        id: 'jump',
        label: 'Jump to what needs you',
        enabled: nextNeeds(agents) !== null,
      },
      { kind: 'separator' },
      { kind: 'action', id: 'quit', label: 'Quit Crew', enabled: true },
    ],
  };
}

export type CloseAction = 'quit' | 'hide' | 'guard';

export function closeAction(facts: {
  // A real quit is under way (the quit guard's "leaving").
  leaving: boolean;
  keepInTray: boolean;
  reachable: boolean;
}): CloseAction {
  if (facts.leaving) return 'quit';
  if (!facts.keepInTray) return 'guard';
  if (!facts.reachable) return 'quit';
  return 'hide';
}

export function canHideToTray(platform: string, trayActive: boolean): boolean {
  return platform === 'darwin' || trayActive;
}

export interface TrayNote {
  title: string;
  body: string;
}

// the one-time note the first time closing the window hid Crew.
export function trayNotice(platform: string): TrayNote {
  const where = platform === 'darwin' ? 'menu bar' : 'tray';
  return {
    title: 'Crew',
    body: `Crew is still running in the ${where}. Quit from the ${where} icon, or turn this off in Settings > Starting Crew.`,
  };
}

export function noticeOnce(deps: {
  shown: () => boolean;
  markShown: () => void;
  show: (note: TrayNote) => void;
  platform: string;
}): boolean {
  if (deps.shown()) return false;
  deps.markShown();
  try {
    deps.show(trayNotice(deps.platform));
  } catch {
    // no notifications on this computer: the setting row says the same
  }
  return true;
}

export function withDot(icon: Buffer, size: number): Buffer {
  const out = Buffer.from(icon);
  if (icon.length !== size * size * 4) return out;
  const d = Math.max(6, Math.round(size / 2));
  const dot = dotBitmap(d);
  const at = size - d;
  for (let y = 0; y < d; y++) {
    for (let x = 0; x < d; x++) {
      const s = (y * d + x) * 4;
      const t = ((at + y) * size + (at + x)) * 4;
      const sa = dot[s + 3]! / 255;
      if (sa === 0) continue;
      const da = out[t + 3]! / 255;
      const a = sa + da * (1 - sa);
      for (let c = 0; c < 3; c++) {
        out[t + c] = Math.round((dot[s + c]! * sa + out[t + c]! * da * (1 - sa)) / a);
      }
      out[t + 3] = Math.round(a * 255);
    }
  }
  return out;
}

export interface TrayLike {
  setToolTip(text: string): void;
  setImage(image: unknown): void;
  setContextMenu(menu: unknown): void;
  on(event: 'click', listener: () => void): unknown;
  destroy(): void;
  isDestroyed(): boolean;
}

export interface CrewTrayDeps {
  create: (image: unknown) => TrayLike;
  /** the icon, plain or with the amber dot */
  icon: (dot: boolean) => unknown;
  buildMenu: (items: readonly TrayItem[], run: (id: TrayAction) => void) => unknown;
  actions: Record<TrayAction, () => void>;
  platform: string;
  log?: (line: string) => void;
}

export class CrewTray {
  private tray: TrayLike | null = null;
  private model: TrayModel | null = null;
  private shownKey = '';
  private readonly icons = new Map<boolean, unknown>();

  constructor(private readonly deps: CrewTrayDeps) {}

  setEnabled(on: boolean): void {
    if (!on) {
      this.destroy();
      return;
    }
    if (this.tray && !this.tray.isDestroyed()) return;
    try {
      this.tray = this.deps.create(this.icon(this.model?.dot ?? false));
    } catch (error) {
      // A desktop without a tray (some Linux setups)
      this.tray = null;
      this.deps.log?.(`tray: could not make the icon (${String(error)})`);
      return;
    }
    this.shownKey = '';
    // Windows and Linux: a click on the icon brings Crew back (the menu is on the right button).
    if (this.deps.platform !== 'darwin') this.tray.on('click', () => this.run('show'));
    this.apply();
  }

  /** true while the icon exists */
  get active(): boolean {
    return this.tray !== null && !this.tray.isDestroyed();
  }

  update(model: TrayModel): void {
    this.model = model;
    this.apply();
  }

  run(id: TrayAction): void {
    try {
      this.deps.actions[id]();
    } catch (error) {
      this.deps.log?.(`tray: "${id}" failed (${String(error)})`);
    }
  }

  dispose(): void {
    this.destroy();
  }

  private destroy(): void {
    if (this.tray && !this.tray.isDestroyed()) this.tray.destroy();
    this.tray = null;
    this.shownKey = '';
  }

  private icon(dot: boolean): unknown {
    if (!this.icons.has(dot)) this.icons.set(dot, this.deps.icon(dot));
    return this.icons.get(dot);
  }

  private apply(): void {
    const tray = this.tray;
    const model = this.model;
    if (!tray || tray.isDestroyed() || !model) return;
    const key = JSON.stringify(model);
    if (key === this.shownKey) return;
    const before = this.shownKey ? (JSON.parse(this.shownKey) as TrayModel) : null;
    this.shownKey = key;
    if (!before || before.dot !== model.dot) tray.setImage(this.icon(model.dot));
    if (!before || before.tooltip !== model.tooltip) tray.setToolTip(model.tooltip);
    if (!before || JSON.stringify(before.items) !== JSON.stringify(model.items))
      tray.setContextMenu(this.deps.buildMenu(model.items, (id) => this.run(id)));
  }
}

const ICON_PX = 32;

function trayImage(dot: boolean): NativeImage {
  const base = nativeImage.createFromPath(appIconPath());
  if (base.isEmpty()) {
    // no icon file (a broken install): the dot alone, or Electron's empty image (the tray still
    // works)
    return dot ? nativeImage.createFromBitmap(dotBitmap(16), { width: 16, height: 16 }) : base;
  }
  const sized = base.resize({ width: ICON_PX, height: ICON_PX, quality: 'best' });
  const pixels = sized.toBitmap();
  if (pixels.length !== ICON_PX * ICON_PX * 4) return sized;
  return nativeImage.createFromBitmap(dot ? withDot(pixels, ICON_PX) : pixels, {
    width: ICON_PX,
    height: ICON_PX,
    scaleFactor: 2,
  });
}

function menuFor(items: readonly TrayItem[], run: (id: TrayAction) => void): Menu {
  const template: MenuItemConstructorOptions[] = items.map((item) => {
    if (item.kind === 'separator') return { type: 'separator' };
    return {
      label: item.label,
      enabled: item.enabled,
      ...(item.checked === undefined ? {} : { type: 'checkbox' as const, checked: item.checked }),
      click: () => run(item.id),
    };
  });
  return Menu.buildFromTemplate(template);
}

/** The real tray (Electron). The icon is Crew's own, from appIconPath(). */
export function createCrewTray(
  actions: Record<TrayAction, () => void>,
  log?: (line: string) => void,
): CrewTray {
  return new CrewTray({
    create: (image) => new Tray(image as NativeImage) as unknown as TrayLike,
    icon: trayImage,
    buildMenu: menuFor,
    actions,
    platform: process.platform,
    ...(log ? { log } : {}),
  });
}
