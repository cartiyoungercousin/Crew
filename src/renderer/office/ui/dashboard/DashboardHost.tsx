import { useEffect } from 'react';
import { timelineStore } from '../../../shared/timelineStore';
import { useOffice } from '../useOffice';
import { useTransitionPhase } from '../rooms/roomSwitch';
import { VIEW_UI } from '../nav/views';
import { startAgentClocks } from './agentClocks';
import { setMonitorView, useCoverShown, useMonitorView, useMonitorViewHotkey } from './monitorView';

interface Props {
  selectedId: string | null;
  onOpenChat: (agentId: string) => void;
  onFocusInOffice: (agentId: string) => void;
}

export function DashboardHost({ selectedId, onOpenChat, onFocusInOffice }: Props) {
  const office = useOffice();
  const [view] = useMonitorView();
  const cover = useCoverShown();
  const phase = useTransitionPhase();
  useMonitorViewHotkey();

  useEffect(() => {
    startAgentClocks();
    timelineStore.start();
  }, []);

  useEffect(() => {
    office.setDashboardShown(cover);
    return () => office.setDashboardShown(false);
  }, [office, cover]);

  useEffect(() => {
    if (cover && phase !== 'idle') setMonitorView('office');
  }, [cover, phase]);

  const Page = VIEW_UI[view].Page;
  if (!cover || Page === null) return null;
  return <Page selectedId={selectedId} onOpenChat={onOpenChat} onFocusInOffice={onFocusInOffice} />;
}
