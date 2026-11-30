import { useEffect, useState } from 'react';
import { FirstMessage } from '@shared/oneBox';
import { initialRoom, roomOfAgent, type CreateProjectResult } from '@shared/rooms';
import { agentStore } from '../../shared/agentStore';
import {
  getCurrentRoomId,
  roomStore,
  setCurrentRoomId,
  useCurrentRoomId,
  useRooms,
} from '../../shared/roomStores';
import { useAgents } from '../../shared/useAgents';
import { showHireNotice } from '../ui/hireNotice';
import { deliverFirstMessage } from '../ui/onebox/firstMessage';
import { StartHost } from '../ui/onebox/StartHost';
import { BuildingCard } from '../ui/rooms/BuildingCard';
import { NewProjectHost } from '../ui/rooms/NewProjectModal';
import { clearProjectIntro, setProjectIntro } from '../ui/rooms/projectIntro';

export function ProProjectsHost({ onSelectAgent }: { onSelectAgent: (agentId: string) => void }) {
  const rooms = useRooms();
  const agents = useAgents();
  const current = useCurrentRoomId();
  const [remembered, setRemembered] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.crew
      .getSettings()
      .then((s) => !cancelled && setRemembered(s['rooms.current']))
      .catch(() => !cancelled && setRemembered(''));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (remembered === null) return;
    const latest = roomStore.get();
    const here = getCurrentRoomId();
    if (latest.length === 0) {
      if (here !== null) setCurrentRoomId(null);
      return;
    }
    if (here !== null && latest.some((r) => r.id === here)) return;
    const counts = new Map<string, number>();
    for (const agent of agentStore.getAll()) {
      const id = roomOfAgent(agent, latest);
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    setCurrentRoomId(initialRoom(latest, counts, remembered));
  }, [rooms, agents, current, remembered]);

  useEffect(() => () => clearProjectIntro(), []);

  const created = (result: Extract<CreateProjectResult, { ok: true }>, sentence?: string) => {
    const lead = result.agentIds[0] ?? null;
    if (result.notices.length > 0) showHireNotice(result.notices.join(' '));
    setCurrentRoomId(result.room.id);
    if (lead === null) return;
    if (sentence === undefined) {
      setProjectIntro({ phase: 'ask', roomName: result.room.name, leadId: lead });
      return;
    }
    void deliverFirstMessage(new FirstMessage(lead, sentence)).then((outcome) => {
      if (outcome.kind === 'sent') {
        onSelectAgent(outcome.agentId);
      } else if (outcome.kind === 'failed') {
        // it did not start (the lead is busy, the engine is not ready): the card has the sentence
        // ready to send
        showHireNotice(outcome.error);
        setProjectIntro({
          phase: 'ask',
          roomName: result.room.name,
          leadId: outcome.agentId,
          initialText: outcome.text,
        });
      }
    });
  };

  return (
    <>
      <NewProjectHost onCreated={created} />
      <StartHost onCreated={created} onSelectAgent={onSelectAgent} />
      <BuildingCard onSent={onSelectAgent} />
    </>
  );
}
