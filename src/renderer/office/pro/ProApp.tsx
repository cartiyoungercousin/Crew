import { useCallback, useEffect, useRef, useState } from 'react';
import { installTooltips } from '../../shared/theme/TooltipHost';
import { useAgents } from '../../shared/useAgents';
import { setCurrentRoomId } from '../../shared/roomStores';
import { timelineStore } from '../../shared/timelineStore';
import { reviewStore } from '../../shared/utilityStores';
import { startNarrationPlayer } from '../voice/narrationPlayer';
import { AboutHost } from '../ui/AboutModal';
import { AudioUiProvider } from '../ui/audio/AudioUiContext';
import { useUiSounds } from '../ui/audio/useUiSounds';
import { BroadcastPanel } from '../ui/BroadcastPanel';
import { CallsHost } from '../ui/calls/CallsHost';
import { ChatPanel } from '../ui/ChatPanel';
import { HelperPanelHost, useHelperPanel } from '../ui/helpers/HelperPanelHost';
import { startAgentClocks } from '../ui/dashboard/agentClocks';
import { useMonitorView, useMonitorViewHotkey } from '../ui/dashboard/monitorView';
import { CommandPaletteHost } from '../ui/nav/CommandPalette';
import { NavHost } from '../ui/nav/NavHost';
import { ProjectBar } from '../ui/nav/ProjectBar';
import { closeSettingsPanel, openSettingsPanel, useSettingsPanel } from '../ui/nav/settingsPanel';
import { VIEW_UI } from '../ui/nav/views';
import { FeedbackHost } from '../ui/FeedbackModal';
import { ShortcutsHost } from '../ui/ShortcutsSheet';
import { WhatsNewHost } from '../ui/WhatsNewCard';
import { RecapHost } from '../ui/recap/RecapCard';
import { HandoffModal } from '../ui/HandoffModal';
import { HandoffStatusList } from '../ui/HandoffStatusList';
import { HistoryExportHost } from '../ui/historyExport/HistoryExportHost';
import { NewAgentHost } from '../ui/NewAgentModal';
import { AttachExistingHost } from '../ui/rooms/AttachExistingHost';
import { SessionsHost } from '../ui/sessions/SessionsHost';
import { NotesPanel } from '../ui/rooms/NotesPanel';
import { RoomsPanel } from '../ui/rooms/RoomsPanel';
import { registerReloadProbe, takeReloadAgent } from '../ui/reloadState';
import { RunViewHost } from '../ui/runview';
import { DeliverableToasts } from '../ui/deliverables';
import { RequestToasts } from '../ui/deliverableRequests';
import { CollisionCards } from '../ui/screens/CollisionCards';
import { ReviewDeskPanel } from '../ui/screens/ReviewDeskPanel';
import { TaskInboxPanel } from '../ui/screens/TaskInboxPanel';
import { TestOutputPanel } from '../ui/screens/TestOutputPanel';
import { WorkflowBoardHost } from '../ui/WorkflowBoard';
import { WorkflowPanel } from '../ui/WorkflowPanel';
import { ProBar } from './ProBar';
import { ProOnboardingHost } from './ProOnboarding';
import { ProProjectsHost } from './ProProjectsHost';
import { ProSettings } from './ProSettings';
import { ProStatusLine } from './ProStatus';
import { proPlayUi, startProAlerts } from './proSounds';

function UiSounds() {
  useUiSounds();
  return null;
}

export function ProApp() {
  const [selectedId, setSelectedId] = useState<string | null>(() => takeReloadAgent());
  const selectedRef = useRef<string | null>(selectedId);
  const settings = useSettingsPanel();
  const [view] = useMonitorView();
  useMonitorViewHotkey();
  const agents = useAgents();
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

  // One themed tooltip for every [data-tip] in the window.
  useEffect(() => installTooltips(), []);
  useEffect(() => {
    startAgentClocks();
    timelineStore.start();
    reviewStore.start();
  }, []);
  useEffect(() => startNarrationPlayer(), []);
  useEffect(() => startProAlerts(), []);

  const selectAgent = useCallback((agentId: string) => setSelectedId(agentId), []);
  // The status strip, a call, "Answer": main brings this window forward and asks it to select that
  // agent
  useEffect(() => window.crew.onSelectAgent(selectAgent), [selectAgent]);
  const openSettings = useCallback(() => openSettingsPanel(), []);

  // The console has no office
  const Page = VIEW_UI[view].Page ?? VIEW_UI.dashboard.Page;
  const selected = selectedId ? (agents.find((a) => a.config.id === selectedId) ?? null) : null;
  // a helper (a session's subagent) opens its own read-only panel
  const selectedHelper = useHelperPanel(selectedId, agents, setSelectedId);

  return (
    <AudioUiProvider value={proPlayUi}>
      <UiSounds />
      <div className="app pro-app" data-view="office" data-monitor="dashboard">
        <NavHost />
        <ProBar onOpenSettings={openSettings} onOpenNeedsYou={selectAgent} />
        <ProjectBar onSelectRoom={setCurrentRoomId} />
        <div className="pro-body">
          <div className="stage">
            {Page && <Page selectedId={selectedId} onOpenChat={selectAgent} />}

            <HandoffStatusList />
            <CallsHost onOpenChat={selectAgent} />
            <HandoffModal />
            <WorkflowPanel />
            <WorkflowBoardHost />
            <DeliverableToasts />
            <RequestToasts />
            <RunViewHost onOpenChat={selectAgent} />
            <ReviewDeskPanel />
            <TaskInboxPanel />
            <TestOutputPanel />
            <RoomsPanel />
            <NotesPanel />
            <CollisionCards />
            <BroadcastPanel />
            <NewAgentHost onCreated={selectAgent} />
            <ProProjectsHost onSelectAgent={selectAgent} />
            <ProOnboardingHost onOpenRoom={setCurrentRoomId} />
            <AboutHost />
            <WhatsNewHost />
            <RecapHost onOpenChat={selectAgent} />
            <ShortcutsHost />
            <HistoryExportHost />
            <FeedbackHost />
            <AttachExistingHost hintHidden={selected?.config.adapter === 'external'} />
            <SessionsHost onSelectAgent={selectAgent} />
            <CommandPaletteHost onOpenChat={selectAgent} onSelectRoom={setCurrentRoomId} />
            {settings.open && (
              <ProSettings section={settings.section} onClose={() => closeSettingsPanel()} />
            )}
          </div>
          {selected && (
            <ChatPanel
              key={selected.config.id}
              agent={selected}
              onClose={() => setSelectedId(null)}
            />
          )}
          <HelperPanelHost
            shown={selectedHelper}
            onClose={() => setSelectedId(null)}
            onOpen={selectAgent}
          />
        </div>
        <ProStatusLine />
      </div>
    </AudioUiProvider>
  );
}
