import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Armchair, ChevronDown, ClipboardCheck, Ellipsis, Focus, History, House, Inbox, Megaphone, PictureInPicture2, Plus, RotateCcw, Search, Settings, Sparkles, Terminal, Workflow } from 'lucide-react';
import { MAX_AGENTS_PER_ROOM, isExternalAgent } from '@shared/agent';
import { HOUSE_ENABLED } from '@shared/features';
import { deskShowing } from '@shared/overlay';
import { requiredSetupNeeded } from '@shared/setupChecklist';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useAppState } from '../../shared/useAppState';
import { useHotkey } from '../../shared/useHotkeys';
import { useSetting } from '../../shared/useSettings';
import { setFocusMode, useFocusMode } from '../../shared/useFocusMode';
import { usePendingReviews, useTasks } from '../../shared/utilityStores';
import { useCurrentRoom, useCurrentRoomId, useRoomAgents } from '../../shared/roomStores';
import { openSessions } from './sessions/sessionsState';
import { MuteButton } from './audio/MuteButton';
import { MusicCard } from './audio/MusicCard';
import { MusicControls } from './audio/MusicControls';
import { MenuButton, type MenuItem } from './dashboard/modules/MenuButton';
import { useCoverShown, useMonitorView } from './dashboard/monitorView';
import { NeedsYouStrip } from './NeedsYouStrip';
import { openScreen, useScreen } from './screens/screenState';
import { openBroadcast, useBroadcastState } from './broadcastState';
import { openNewAgent } from './newAgentState';
import { formatAccelerator } from '../../shared/copy';
import { WalletChip } from '../../shared/beans/WalletChip';
import { Presence } from './Presence';
import { FEEDBACK_SETTLE_MS, openFeedback } from './feedbackState';
import { SettingsModal } from './SettingsModal';
import { HallwayChip } from './rooms/HallwayChip';
import { goToRoom } from './nav/goToRoom';
import { ProjectBar } from './nav/ProjectBar';
import { openPalette } from './nav/paletteState';
import { closeSettingsPanel, openSettingsPanel, useSettingsPanel } from './nav/settingsPanel';
import { ViewSwitch } from './nav/ViewSwitch';
import { Tip } from './Tip';
import { openRunHistory } from './runview';
import { openWorkflowPanel } from './workflowPanelState';
import { openWrapped } from './wrapped/wrappedState';
import { WorkflowPills } from './WorkflowPills';
import { useDebugTools } from './debugFlag';
import { useOffice } from './useOffice';
import { rt } from '../../shared/uiModeBoot';

const MODE_LABEL = {
  full: '',
  steady: ' (steady)',
  reduced: ' (reduced)',
  calm: ' (calm)',
  hidden: ' (hidden)',
} as const;

const MODE_HINT = {
  full: 'Full speed: the office is in front.',
  steady: 'Half speed: nothing has been touched for a while. Any input brings full speed back.',
  reduced: 'Half speed: the window is in the background and nobody is using it.',
  calm: 'Resting: nobody is looking (or reduced motion is on and nothing moves), so the office redraws only a few times a second.',
  hidden: 'Paused: the window is hidden.',
} as const;

// How much the bar has had to give up to fit: 0 everything, 1 the words on the switcher and the
// search field go
type Density = 0 | 1 | 2 | 3;

type Tone = 'wait' | 'ok' | 'warn' | 'bad';

export function statusSummary(
  appCalls: number,
  cli: { installed: boolean; loggedIn: boolean } | null,
): { tone: Tone; text: string } {
  const cliTone: Tone =
    cli === null ? 'wait' : cli.installed && cli.loggedIn ? 'ok' : cli.installed ? 'warn' : 'bad';
  if (appCalls > 0)
    return { tone: 'bad', text: `${appCalls} AI ${appCalls === 1 ? 'call' : 'calls'}` };
  if (cliTone === 'bad') return { tone: 'bad', text: 'Claude Code missing' };
  if (cliTone === 'warn') return { tone: 'warn', text: 'Sign in needed' };
  return { tone: cliTone, text: '' };
}

interface Props {
  // Open an agent's chat (used by the hallway list: agents without a seat and terminal sessions
  // without a room)
  onSelectAgent: (agentId: string) => void;
}

export function Hud({ onSelectAgent }: Props) {
  const office = useOffice();
  const state = useAppState();
  const debug = useDebugTools();
  // A page of its own (the Board, the Dashboard) covers the office
  const cover = useCoverShown();
  const [view] = useMonitorView();

  const [fps, setFps] = useState(0);
  const [frameMode, setFrameMode] = useState<keyof typeof MODE_LABEL>('full');
  const [popover, setPopover] = useState<'status' | 'menu' | 'music' | null>(null);
  const settings = useSettingsPanel();
  const [narration, setNarration] = useSetting('voice.narration');
  const broadcast = useBroadcastState();
  const focusMode = useFocusMode();
  const screen = useScreen();
  const pendingReviews = usePendingReviews().length;
  const inboxCards = useTasks().filter((t) => t.status === 'inbox').length;

  useEffect(() => {
    if (!debug) return;
    const timer = window.setInterval(() => {
      setFps(office.fps);
      setFrameMode(office.scene.frameMode);
    }, 500);
    return () => window.clearInterval(timer);
  }, [office, debug]);

  const hudRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = hudRef.current;
    if (!el) return;
    const root = document.documentElement;
    const apply = () => root.style.setProperty('--hud-stack', `${el.offsetHeight}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--hud-stack');
    };
  }, []);

  const barRef = useRef<HTMLDivElement>(null);
  const [density, setDensity] = useState<Density>(0);
  const needed = useRef<number[]>([0, 0, 0, 0]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const observer = new ResizeObserver(() => setTick((n) => n + 1));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  // Anything that changes how wide the content is (not only the window) re-checks the fit
  const contentKey = [
    state?.deskModeVisible,
    state?.viewMode,
    view,
    state?.cliStatus?.installed,
    state?.cliStatus?.loggedIn,
    state?.usage.appInitiatedCalls,
    debug,
    broadcast.selected.length,
    pendingReviews,
    inboxCards,
  ].join('|');
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const width = bar.clientWidth;
    if (bar.scrollWidth > width + 1 && density < 3) {
      needed.current[density] = bar.scrollWidth;
      setDensity((density + 1) as Density);
    } else if (density > 0 && width >= needed.current[density - 1]!) {
      setDensity((density - 1) as Density);
    }
  }, [density, tick, contentKey]);

  useEffect(() => {
    if (!popover) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target?.closest('.popover, .hud-pop-anchor')) setPopover(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      setPopover(null);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [popover]);

  // A room holds twelve agents (the cap is per room)
  const roomAgents = useRoomAgents();
  const ownCount = roomAgents.filter((a) => !isExternalAgent(a)).length;
  const appCalls = state?.usage.appInitiatedCalls ?? 0;
  const cli = state?.cliStatus ?? null;
  const status = statusSummary(appCalls, cli);
  const needsSetup = requiredSetupNeeded(cli, state?.engines);
  const cliLine =
    cli === null
      ? 'Checking Claude Code…'
      : !cli.installed
        ? 'Claude Code isn’t installed. Open an agent’s chat to set it up.'
        : cli.loggedIn
          ? `Claude Code is ready${cli.version ? ` (${cli.version})` : ''}.`
          : 'Claude Code needs a sign-in. Run claude in a terminal.';
  const callsLine = `Crew made ${appCalls} AI ${appCalls === 1 ? 'call' : 'calls'}`;

  const full = ownCount >= MAX_AGENTS_PER_ROOM;
  const currentRoomId = useCurrentRoomId();
  const currentRoom = useCurrentRoom();
  const overlayOn = deskShowing(state);
  const toggleOverlay = () => void window.crew.toggleDeskMode();
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
  const key = (accelerator: string) => formatAccelerator(accelerator, isMac);
  const overlayKey = useHotkey('overlay');
  const focusKey = useHotkey('focus');
  const houseKey = useHotkey('house');
  const hotkey = state ? formatAccelerator(state.hotkey.accelerator, isMac) : undefined;
  // The view names go last: a newcomer needs them most (user: navigation must be intuitive).
  const quiet = density >= 1;
  const viewsQuiet = density >= 2;
  const inHouse = state?.viewMode === 'house';

  const waiting = pendingReviews + inboxCards;
  const workItems: MenuItem[] = [
    {
      id: 'workflows',
      label: 'Workflows',
      icon: Workflow,
      hint: 'Agents passing work along',
      onSelect: () => openWorkflowPanel(),
    },
    {
      id: 'reviews',
      label: 'Reviews',
      icon: ClipboardCheck,
      hint: 'Finished work to check',
      ...(pendingReviews > 0 ? { badge: pendingReviews } : {}),
      onSelect: () => openScreen('reviews'),
    },
    {
      id: 'inbox',
      label: 'Inbox',
      icon: Inbox,
      hint: 'Tasks to hand out',
      ...(inboxCards > 0 ? { badge: inboxCards } : {}),
      onSelect: () => openScreen('inbox'),
    },
    {
      id: 'history',
      label: 'Run history',
      icon: History,
      hint: 'Every step agents took, past 30 days',
      onSelect: () => openRunHistory(),
    },
    {
      id: 'broadcast',
      label: 'Broadcast',
      icon: Megaphone,
      hint: 'One message to several agents',
      ...(broadcast.selected.length > 0 ? { badge: broadcast.selected.length } : {}),
      onSelect: () => openBroadcast(),
    },
    ...(currentRoom
      ? [
          {
            id: 'sessions',
            label: 'Sessions',
            icon: Terminal,
            hint: `Past sessions in ${currentRoom.name}`,
            separatorBefore: true,
            onSelect: () => openSessions({ folder: currentRoom.folder, name: currentRoom.name }),
          } satisfies MenuItem,
        ]
      : []),
  ];
  const roomItems: MenuItem[] = [
    ...(currentRoomId !== null
      ? [
          {
            id: 'roomStyle',
            label: 'Customize room',
            icon: Armchair,
            hint: 'Move, turn and add things, or level it up',
            onSelect: () => openScreen('roomStyle'),
          } satisfies MenuItem,
        ]
      : []),
    {
      id: 'focus',
      label: 'Focus mode',
      icon: Focus,
      hint: 'Dim everyone who is fine',
      checked: focusMode,
      kbd: focusKey.kbd,
      onSelect: () => setFocusMode(!focusMode),
    },
    {
      id: 'overlay',
      label: 'Desk buddies',
      icon: PictureInPicture2,
      hint: overlayOn ? 'On: on your desktop' : 'Off',
      checked: overlayOn,
      kbd: overlayKey.kbd,
      onSelect: toggleOverlay,
    },
    ...(view === 'office'
      ? [
          {
            id: 'reset',
            label: 'Reset view',
            icon: RotateCcw,
            hint: 'Put the camera back',
            onSelect: () => office.scene.resetView(),
          } satisfies MenuItem,
        ]
      : []),
    // Labelled, not a bare house icon: a house icon alone reads as "home screen"
    ...(HOUSE_ENABLED
      ? [
          {
            id: 'house',
            label: inHouse ? 'Back to the office' : 'Go home',
            icon: House,
            hint: inHouse ? 'Back to monitoring mode' : 'Walk around your Crew House',
            kbd: houseKey.kbd,
            separatorBefore: true,
            onSelect: () => void window.crew.toggleViewMode(),
          } satisfies MenuItem,
        ]
      : []),
  ];

  return (
    <div className="hud" ref={hudRef}>
      <div
        className="hud-bar"
        role="toolbar"
        aria-label="Office"
        ref={barRef}
        data-density={density}
      >
        <div className="hud-group">
          <Tip
            side="bottom"
            text={
              full
                ? `This room holds ${MAX_AGENTS_PER_ROOM} agents. Open another room, or start a new project.`
                : 'Hire another agent'
            }
          >
            <button
              type="button"
              className="hud-new"
              onClick={openNewAgent}
              disabled={full}
            >
              <Icon icon={Plus} />
              New agent
            </button>
          </Tip>
        </div>

        <span className="hud-sep" aria-hidden="true" />

        <div className="hud-group">
          <ViewSwitch quiet={viewsQuiet} />
        </div>

        <span className="hud-sep" aria-hidden="true" />

        <div className="hud-group" role="group" aria-label="Tools">
          <MenuButton
            label="Work"
            menuLabel="Work tools"
            tipText="Work: workflows, reviews, inbox, run history, broadcast"
            tipSide="bottom"
            align="start"
            className="ghost hud-menu"
            testId="hud-work"
            items={workItems}
          >
            <Icon icon={Workflow} />
            <span>Work</span>
            {waiting > 0 && <span className="hud-count">{waiting > 99 ? '99+' : waiting}</span>}
            <Icon icon={ChevronDown} />
          </MenuButton>
          <MenuButton
            label={rt('Room')}
            menuLabel={`${rt('Room')} tools`}
            tipText={`${rt('Room')}: focus mode, desk buddies${view === 'office' ? ', reset view' : ''}`}
            tipSide="bottom"
            align="start"
            className="ghost hud-menu"
            testId="hud-room"
            items={roomItems}
          >
            <Icon icon={Armchair} />
            <span>{rt('Room')}</span>
            <Icon icon={ChevronDown} />
          </MenuButton>
          {HOUSE_ENABLED && (
            <button
              type="button"
              className="ghost hud-home"
              onClick={() => void window.crew.toggleViewMode()}
              aria-label="Crew House: a 3D house you walk around"
              data-testid="hud-home"
              {...tip(
                'Crew House: step into a 3D house you walk around (W A S D, mouse to look). Your agents keep working, and the Office button takes you back.',
                {
                  side: 'bottom',
                  ...(houseKey.kbd ? { kbd: houseKey.kbd } : {}),
                },
              )}
            >
              {/* a little world, not a plain menu word: a sky-and-grass tile and a 3D tag say "this takes you somewhere" */}
              <span className="hud-home-tile" aria-hidden="true">
                <Icon icon={House} size={14} />
              </span>
              <span className="hud-home-word">House</span>
              <span className="hud-home-3d" aria-hidden="true">
                3D
              </span>
            </button>
          )}
        </div>

        <span className="hud-spacer" />

        {debug && (
          <span
            className="fps"
            data-mode={frameMode}
            {...tip(`Frames per second. ${MODE_HINT[frameMode]}`, { side: 'bottom' })}
          >
            {fps > 0 ? `${Math.round(fps)} fps` : '- fps'}
            {MODE_LABEL[frameMode]}
          </span>
        )}

        <button
          type="button"
          className="ghost hud-find"
          data-quiet={quiet ? 'true' : undefined}
          onClick={openPalette}
          aria-label="Go to or run a command"
          data-testid="hud-find"
          {...tip('Go to any view, project, agent, panel or setting, or run a command', {
            side: 'bottom',
            kbd: key('CommandOrControl+K'),
          })}
        >
          <Icon icon={Search} />
          {!quiet && <span className="hud-find-text">Go to…</span>}
          {!quiet && <kbd>{key('CommandOrControl+K')}</kbd>}
        </button>

        <div className="hud-group hud-pop-anchor">
          <button
            type="button"
            className="ghost hud-status"
            data-tone={status.tone}
            data-text={status.text !== '' ? 'true' : 'false'}
            aria-label={
              needsSetup
                ? `${status.text}. Open setup`
                : status.text !== ''
                  ? `Status: ${status.text}`
                  : 'Status'
            }
            aria-expanded={needsSetup ? undefined : popover === 'status'}
            onClick={() => {
              // Claude Code missing or not signed in: the chip goes straight to the steps that fix
              // it
              if (needsSetup) {
                setPopover(null);
                openSettingsPanel('AI engines');
              } else setPopover(popover === 'status' ? null : 'status');
            }}
            data-testid="hud-status"
            {...tip(`${callsLine}\n${cliLine}${needsSetup ? '\nClick to open setup.' : ''}`, {
              side: 'bottom',
            })}
          >
            <span className="hud-status-dot" aria-hidden="true" />
            {status.text !== '' && <span className="hud-status-text">{status.text}</span>}
          </button>
          <button
            type="button"
            className="ghost hud-wrapped"
            aria-label="Crew Wrapped"
            onClick={openWrapped}
            data-testid="hud-wrapped"
            {...tip('Crew Wrapped: a picture of your work to share', { side: 'bottom' })}
          >
            <Icon icon={Sparkles} />
            {!quiet && <span>Wrapped</span>}
          </button>
          <WalletChip
            variant="toolbar"
            pressed={screen.open === 'wallet'}
            onClick={() => openScreen('wallet')}
          />
          <MusicControls
            density={density}
            cardOpen={popover === 'music'}
            onToggleCard={() => setPopover(popover === 'music' ? null : 'music')}
          />
          <MuteButton />
          <button
            type="button"
            className="ghost icon-button hud-icon"
            aria-label="Settings"
            aria-pressed={settings.open}
            onClick={() => (settings.open ? closeSettingsPanel() : openSettingsPanel())}
            data-testid="hud-settings"
            {...tip('Settings', { side: 'bottom' })}
          >
            <Icon icon={Settings} />
          </button>
          <button
            type="button"
            className="ghost icon-button hud-icon"
            aria-label="More"
            aria-haspopup="menu"
            aria-expanded={popover === 'menu'}
            onClick={() => setPopover(popover === 'menu' ? null : 'menu')}
            data-testid="hud-more"
            {...tip('More: narration, feedback', { side: 'bottom' })}
          >
            <Icon icon={Ellipsis} />
          </button>
        </div>
      </div>

      <ProjectBar onSelectRoom={(roomId) => goToRoom(office, roomId)} />
      {!cover && (
        <>
          <NeedsYouStrip onSelect={onSelectAgent} />
          <WorkflowPills />
          <HallwayChip onSelect={onSelectAgent} />
        </>
      )}

      <Presence show={popover === 'status' && state !== null}>
        {popover === 'status' && state && (
          <section className="popover" aria-label="Status">
            <h3>Status</h3>
            <div
              className="pop-row"
              {...tip(
                'Crew never asks an AI anything on its own. Agents only run when you send a message.',
                { side: 'left' },
              )}
            >
              <span className="muted">AI calls by Crew</span>
              <strong className={appCalls === 0 ? 'ok' : 'bad'}>{appCalls}</strong>
            </div>
            <div className="pop-row" {...tip(cliLine, { side: 'left' })}>
              <span className="muted">Claude Code</span>
              <strong className={cli?.installed && cli.loggedIn ? 'ok' : cli === null ? '' : 'bad'}>
                {cli === null
                  ? 'Checking'
                  : !cli.installed
                    ? 'Not installed'
                    : cli.loggedIn
                      ? 'Ready'
                      : 'Sign in needed'}
              </strong>
            </div>
            <div className="pop-row">
              <span className="muted">Overlay hotkey</span>
              <span>
                <kbd>{hotkey}</kbd>{' '}
                <strong className={state.hotkey.registered ? 'ok' : 'bad'}>
                  {state.hotkey.registered ? 'ready' : 'taken'}
                </strong>
              </span>
            </div>
            <div className="pop-row">
              <span className="muted">Database</span>
              <span>
                {state.sqlite.driver}, v{state.sqlite.schemaVersion}
              </span>
            </div>
            <div className="pop-row">
              <span className="muted">Turns you started</span>
              <strong>{state.usage.userTurns}</strong>
            </div>
            {state.sqlite.error && (
              <p className="bad small">Crew’s notebook had a problem. Restart Crew to retry.</p>
            )}
          </section>
        )}
      </Presence>

      <Presence show={popover === 'music'}>
        {popover === 'music' && (
          <MusicCard
            onClose={() => {
              setPopover(null);
              document.querySelector<HTMLElement>('[data-testid="music-card-button"]')?.focus();
            }}
          />
        )}
      </Presence>

      <Presence show={popover === 'menu'}>
        {popover === 'menu' && (
          <section className="popover menu" role="menu" aria-label="More">
            <button
              type="button"
              role="menuitem"
              className="ghost narration-toggle"
              data-narration={narration ? 'on' : 'off'}
              onClick={() => setNarration(!narration)}
            >
              {narration ? 'Narration on' : 'Narration off'}
            </button>
            <button
              type="button"
              role="menuitem"
              className="ghost"
              data-testid="hud-send-feedback"
              onClick={() => {
                setPopover(null);
                void openFeedback(FEEDBACK_SETTLE_MS);
              }}
            >
              Send feedback
            </button>
          </section>
        )}
      </Presence>

      <Presence show={settings.open} panel>
        {settings.open && (
          <SettingsModal section={settings.section} onClose={() => closeSettingsPanel()} />
        )}
      </Presence>
    </div>
  );
}
