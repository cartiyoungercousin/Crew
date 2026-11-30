import { useCallback, useEffect, useRef, useState } from 'react';
import { installTooltips } from '../shared/theme/TooltipHost';
import { agentStore } from '../shared/agentStore';
import { useAgents } from '../shared/useAgents';
import { useCurrentRoom, useRoomAgents } from '../shared/roomStores';
import { useFocusMode } from '../shared/useFocusMode';
import { useAppState } from '../shared/useAppState';
import { reviewStore } from '../shared/utilityStores';
import { newlyMerged } from './scene/backdrop/celebrations';
import { OfficeController } from './OfficeController';
import { RoomsHost, otherRoomOf } from './ui/rooms/RoomsHost';
import { transitionToRoom } from './ui/rooms/roomSwitch';
import { startAudio, type AudioHandle } from './audio';
import { BroadcastPanel } from './ui/BroadcastPanel';
import { toggleBroadcastAgent } from './ui/broadcastState';
import { AboutHost } from './ui/AboutModal';
import { FeedbackHost } from './ui/FeedbackModal';
import { AchievementToasts } from './ui/beans/AchievementToasts';
import { RankMoments } from './ui/beans/RankMoments';
import { AudioOnboarding } from './ui/audio/AudioOnboarding';
import { CallsHost } from './ui/calls/CallsHost';
import { DashboardHost } from './ui/dashboard/DashboardHost';
import { setMonitorView, useCoverShown } from './ui/dashboard/monitorView';
import { CrewPalette } from './ui/nav/CrewPalette';
import { NavHost } from './ui/nav/NavHost';
import { AudioUiProvider, type PlayUi } from './ui/audio/AudioUiContext';
import { useUiSounds } from './ui/audio/useUiSounds';
import { FeedbackFxHost } from './ui/feedback/FeedbackFxHost';
import { AgentContextMenu, type ContextMenuTarget } from './ui/AgentContextMenu';
import { ChatPanel } from './ui/ChatPanel';
import { CastRefreshHost } from './ui/CastRefreshCard';
import { AttachExistingHost } from './ui/rooms/AttachExistingHost';
import { SessionsHost } from './ui/sessions/SessionsHost';
import { EmptyOffice } from './ui/EmptyOffice';
import { startNarrationPlayer } from './voice/narrationPlayer';
import { HandoffModal } from './ui/HandoffModal';
import { HandoffStatusList } from './ui/HandoffStatusList';
import { installHandoffDrop } from './ui/handoffDnd';
import { Hud } from './ui/Hud';
import { HouseHost } from './ui/HouseHost';
import { HintBar, useHintThisSession } from './ui/HintBar';
import { NewAgentHost } from './ui/NewAgentModal';
import { OnboardingHost } from './ui/Onboarding';
import { useOnboardingOpen } from './ui/onboardingState';
import { useSetting } from '../shared/useSettings';
import { Presence } from './ui/Presence';
import { openScreen } from './ui/screens/screenState';
import { ScreensHost } from './ui/screens/ScreensHost';
import { RunViewHost } from './ui/runview';
import { DeliverableToasts } from './ui/deliverables';
import { RequestToasts } from './ui/deliverableRequests';
import { WrappedHost } from './ui/wrapped/WrappedHost';
import { HistoryExportHost } from './ui/historyExport/HistoryExportHost';
import { installTaskDrop } from './ui/screens/taskDnd';
import { StatePreviewPanel } from './ui/StatePreviewPanel';
import { WorkflowBoardHost } from './ui/WorkflowBoard';
import { openBoard } from './ui/workflowBoardState';
import { onArmedStart, onRunEnd, startWorkflowEffects } from './ui/workflowEffects';
import { WorkflowPanel } from './ui/WorkflowPanel';
import { OfficeContext } from './ui/useOffice';
import { HelperPanelHost, useHelperPanel } from './ui/helpers/HelperPanelHost';
import { isHelperKey } from '@shared/helperAgents';
import './ui/rooms/crewRoster';
import { registerReloadProbe, takeReloadAgent } from './ui/reloadState';
import { ProOfferHost } from './ui/ProOffer';
import { ShortcutsHost } from './ui/ShortcutsSheet';
import { WhatsNewHost } from './ui/WhatsNewCard';
import { RecapHost } from './ui/recap/RecapCard';

function isDevFlagSet(): boolean {
  try {
    return localStorage.getItem('crew.dev') === '1';
  } catch {
    return false;
  }
}

// Installs the delegated UI sounds (press, hover tick, switch click) once the audio context exists.
function UiSounds() {
  useUiSounds();
  return null;
}

export function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const [office, setOffice] = useState<OfficeController | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // (the chat that was open before a switch between the two interfaces reloaded the page comes
  // back)
  const [selectedId, setSelectedId] = useState<string | null>(() => takeReloadAgent());
  const selectedRef = useRef<string | null>(null);
  useEffect(() => {
    selectedRef.current = selectedId;
  }, [selectedId]);
  useEffect(
    () =>
      registerReloadProbe(() => ({
        agentId: selectedRef.current,
        draft: document.querySelector<HTMLTextAreaElement>('aside.chat textarea')?.value ?? '',
      })),
    [],
  );
  useEffect(() => {
    office?.setSelected(selectedId);
  }, [office, selectedId]);
  const agents = useAgents();
  const roomAgents = useRoomAgents(); // who stands in the room being shown
  const currentRoom = useCurrentRoom();
  const focusMode = useFocusMode();
  useEffect(() => {
    office?.setFocusMode(focusMode);
  }, [office, focusMode]);
  const [menu, setMenu] = useState<ContextMenuTarget | null>(null);
  const hintThisSession = useHintThisSession();

  // One themed tooltip for every [data-tip] in the window.
  useEffect(() => installTooltips(), []);
  const viewMode = useAppState()?.viewMode ?? 'office';
  const [viewSeen, setViewSeen] = useState(viewMode);
  if (viewSeen !== viewMode) {
    setViewSeen(viewMode);
    if (viewMode === 'house') setSelectedId(null);
  }
  // A page of its own (the Board, the Dashboard
  const dashboard = useCoverShown();
  const dashboardRef = useRef(false);
  useEffect(() => {
    dashboardRef.current = dashboard;
  }, [dashboard]);

  useEffect(() => {
    const host = hostRef.current;
    const labels = labelsRef.current;
    if (!host || !labels) return;
    let controller: OfficeController | null = null;
    try {
      controller = new OfficeController(host, labels);
      controller.onSelectAgent = setSelectedId;
      // shift-click picks agents for a broadcast (terminal sessions cannot receive one)
      controller.onShiftSelectAgent = (id) => {
        // (a terminal session cannot receive a broadcast)
        if (
          !isHelperKey(id) &&
          agentStore.getAgent(id)?.config.adapter !== 'external'
        )
          toggleBroadcastAgent(id);
      };
      controller.onContextMenuAgent = (agentId, x, y) => setMenu({ agentId, x, y });
      // The review desk and the inbox table in the room open their screens.
      controller.onUtilityClick = (id) => {
        if (id === 'review') openScreen('reviews');
        else if (id === 'inbox') openScreen('inbox');
        else if (id === 'corkboard') openScreen('notes');
        // The jar of Beans on the coffee counter: the wallet
        else if (id === 'bean-jar') openScreen('wallet');
        // The whiteboard on the wall: the workflow board grows out of it
        else if (id === 'whiteboard') {
          openBoard({
            view: { kind: 'overview' },
            from: controller?.whiteboardFx.screenRect() ?? null,
          });
        }
      };
      controller.start();
      // Dev-only debugging handle (hour override, perf probe): the dev server, or localStorage
      // crew.dev = 1
      if (import.meta.env.DEV || isDevFlagSet()) Object.assign(window, { __office: controller });
      setOffice(controller);
    } catch (error) {
      console.error('[crew] could not start the 3D office', error);
      setFailure(error instanceof Error ? error.message : String(error));
    }
    return () => {
      controller?.dispose();
      setOffice(null);
    };
  }, []);

  // The start-up marks the smoothness script reads (scripts/e2e/smoothness.mjs)
  useEffect(() => {
    if (!office) return;
    const id = requestAnimationFrame(() => performance.mark('crew:interactive'));
    return () => cancelAnimationFrame(id);
  }, [office]);

  // the adaptive audio engine
  const audioRef = useRef<AudioHandle | null>(null);
  const [welcomeDone] = useSetting('onboarding.completed');
  const welcomeOpen = useOnboardingOpen();
  const playUi = useCallback<PlayUi>((name) => audioRef.current?.playUi(name), []);
  useEffect(() => {
    if (!office) return;
    const audio = startAudio({
      getScreenX: (agentId) => office.screenX(agentId),
      isDeskMode: () => office.isDeskMode(),
      isWalking: (agentId) => office.isWalking(agentId),
      isWindowHidden: () => office.isWindowHidden(),
      isWindowClosed: () => office.isWindowClosed(),
    });
    audioRef.current = audio;
    // the office's lifecycle moments (a box unpacked, a welcome pluck) play through the same
    // effects, softly
    office.setMomentSound((event, gain) => audio.playScene(event, gain));
    return () => {
      office.setMomentSound(null);
      audioRef.current = null;
      audio.stop();
    };
  }, [office]);

  useEffect(() => {
    if (!office) return;
    const stopWatching = startWorkflowEffects();
    const stopStart = onArmedStart(({ run, agentId }) => {
      office.whiteboardFx.ring(run.workflowId);
      office.unpinErrand(agentId);
      audioRef.current?.playUi('alarmRing');
    });
    const stopEnd = onRunEnd((run, ending) => {
      office.whiteboardFx.celebrate(run.workflowId, ending);
      if (ending === 'done') office.scene.backdrop.celebrate();
    });
    return () => {
      stopWatching();
      stopStart();
      stopEnd();
    };
  }, [office]);

  // A review merged into the base branch is a good moment too
  useEffect(() => {
    if (!office) return;
    const seen = new Set<string>();
    let primed = false;
    reviewStore.start();
    const look = () => {
      const result = newlyMerged(seen, reviewStore.getSnapshot(), primed);
      primed = result.primed;
      if (result.count > 0) office.scene.backdrop.celebrate();
    };
    look();
    return reviewStore.subscribe(look);
  }, [office]);

  // spoken narration: this (office) window is the only one that speaks, so a line is never said
  // twice
  useEffect(() => startNarrationPlayer(), []);

  // dragging a chat message (or a file from Explorer) over a character rings it; dropping opens the
  // confirmation.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !office) return;
    return installHandoffDrop(stage, office, () => selectedRef.current);
  }, [office]);

  // Dragging a task card over a character rings it; dropping opens the assign confirm (nothing
  // starts before it)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !office) return;
    return installTaskDrop(stage, office);
  }, [office]);

  // Opening an agent that is in another room goes to that room first (the "needs you" strip lists
  // every room)
  const selectAgent = useCallback(
    (agentId: string) => {
      const room = otherRoomOf(agentId);
      // (behind the Dashboard there is no door to walk through
      if (room && office && !dashboardRef.current) void transitionToRoom(office, room);
      setSelectedId(agentId);
    },
    [office],
  );
  const selectAgentOrClose = useCallback(
    (agentId: string | null) => (agentId === null ? setSelectedId(null) : selectAgent(agentId)),
    [selectAgent],
  );

  // The Dashboard's "Focus in office"
  const focusInOffice = useCallback(
    (agentId: string) => {
      setMonitorView('office');
      setSelectedId(agentId);
      const room = otherRoomOf(agentId);
      if (room && office)
        void transitionToRoom(office, room).then(() => office.focusAgent(agentId));
      else office?.focusAgent(agentId);
    },
    [office],
  );

  // "Open in monitoring mode" from the house, or Answer on a call
  useEffect(() => window.crew.onSelectAgent(selectAgent), [selectAgent]);

  const selected = selectedId ? (agents.find((a) => a.config.id === selectedId) ?? null) : null;
  const showEmpty =
    !dashboard && roomAgents.length === 0;
  // A helper (a session's subagent) opens its own read-only panel; every "open chat" path accepts
  // its key.
  const selectedHelper = useHelperPanel(selectedId, agents, selectAgentOrClose);

  return (
    <AudioUiProvider value={playUi}>
      <UiSounds />
      <FeedbackFxHost />
      <div className="app" data-view={viewMode} data-monitor={dashboard ? 'dashboard' : 'office'}>
        <div className="stage" ref={stageRef}>
          <div className="canvas-host" ref={hostRef} />
          <div className="label-layer" ref={labelsRef} />
          {failure && (
            <div className="fatal" role="alert">
              <p>The 3D office couldn’t start.</p>
              <p className="muted small">Restart Crew. Your agents and chats are safe.</p>
            </div>
          )}
          <HouseHost viewMode={viewMode} />
          <AchievementToasts />
          {office && (
            <OfficeContext.Provider value={office}>
              <DashboardHost
                selectedId={selectedId}
                onOpenChat={setSelectedId}
                onFocusInOffice={focusInOffice}
              />
              <NavHost />
              <CrewPalette onOpenChat={selectAgent} />
              <Hud onSelectAgent={selectAgent} />
              <StatePreviewPanel />
              <HandoffStatusList />
              <CallsHost onOpenChat={selectAgent} />
              <HandoffModal />
              <WorkflowPanel />
              <WorkflowBoardHost />
              <DeliverableToasts />
              <RequestToasts />
              <RunViewHost onOpenChat={selectAgent} />
              <ScreensHost />
              <BroadcastPanel />
              <NewAgentHost onCreated={setSelectedId} />
              <RoomsHost onSelectAgent={setSelectedId} />
              <OnboardingHost onOpenRoom={(roomId) => void transitionToRoom(office, roomId)} />
              <AboutHost />
              <WrappedHost />
              <HistoryExportHost />
              <FeedbackHost />
              <CastRefreshHost />
              <AttachExistingHost
                hintHidden={dashboard || selected?.config.adapter === 'external'}
              />
              <SessionsHost onSelectAgent={selectAgent} />
              <ProOfferHost />
              <WhatsNewHost />
              <RecapHost onOpenChat={selectAgent} />
              <ShortcutsHost />
              <RankMoments />
              <Presence show={showEmpty}>
                {showEmpty && <EmptyOffice roomName={currentRoom?.name ?? null} />}
              </Presence>
              <Presence show={hintThisSession && roomAgents.length > 0 && !selected && !dashboard}>
                {hintThisSession && roomAgents.length > 0 && !selected && !dashboard && <HintBar />}
              </Presence>
            </OfficeContext.Provider>
          )}
        </div>
        {office && (
          <OfficeContext.Provider value={office}>
            <Presence show={selected !== null} exit="--dur-base" panel>
              {selected && (
                <ChatPanel
                  key={selected.config.id}
                  agent={selected}
                  onClose={() => setSelectedId(null)}
                />
              )}
            </Presence>
            <Presence show={selectedHelper !== null} exit="--dur-base" panel>
              <HelperPanelHost
                shown={selectedHelper}
                onClose={() => setSelectedId(null)}
                onOpen={selectAgent}
              />
            </Presence>
          </OfficeContext.Provider>
        )}
        {menu && (
          <AgentContextMenu
            target={menu}
            onOpenChat={setSelectedId}
            onClose={() => setMenu(null)}
          />
        )}
        {/* The sound question waits until the first-run welcome is finished or skipped. */}
        {welcomeDone && !welcomeOpen && <AudioOnboarding />}
      </div>
    </AudioUiProvider>
  );
}
