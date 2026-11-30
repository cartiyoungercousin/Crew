import { useEffect, useMemo, useRef, useState } from 'react';
import { pinnedTexts } from '@shared/claudeMd';
import { corkboardTag } from '@shared/instructions';
import { FirstMessage } from '@shared/oneBox';
import { parseHelperKey } from '@shared/helperAgents';
import { stepRoomId } from '@shared/roomRow';
import { initialRoom, roomOfAgent, type CreateProjectResult } from '@shared/rooms';
import { agentStore } from '../../../shared/agentStore';
import {
  getCurrentRoomId,
  roomStore,
  setCurrentRoomId,
  useCurrentRoomId,
  useRoomAgents,
  useRooms,
} from '../../../shared/roomStores';
import { useAgents } from '../../../shared/useAgents';
import { useAppState } from '../../../shared/useAppState';
import { useCoverShown } from '../dashboard/monitorView';
import type { OfficeController } from '../../OfficeController';
import { showHireNotice } from '../hireNotice';
import { useOffice } from '../useOffice';
import { deliverFirstMessage } from '../onebox/firstMessage';
import { StartHost } from '../onebox/StartHost';
import { BuildingCard } from './BuildingCard';
import { NewProjectHost } from './NewProjectModal';
import { clearProjectIntro, getProjectIntro, setProjectIntro } from './projectIntro';
import { RoomTransition } from './RoomTransition';
import { transitionToRoom } from './roomSwitch';
import { useNotes } from './useNotes';

function useRoomsHotkey(office: OfficeController, canWalk: boolean): void {
  const walkRef = useRef(canWalk);
  useEffect(() => {
    walkRef.current = canWalk;
  }, [canWalk]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key !== '[' && e.key !== ']') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (!walkRef.current) return;
      const next = stepRoomId(
        roomStore.get(),
        getCurrentRoomId(),
        e.key === '[' ? 'left' : 'right',
      );
      if (next === null) return;
      e.preventDefault();
      void transitionToRoom(office, next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [office]);
}

function useDoorClicks(office: OfficeController): void {
  useEffect(() => {
    office.setDoorHandler((roomId) => void transitionToRoom(office, roomId));
    return () => office.setDoorHandler(null);
  }, [office]);
}

export function RoomsHost({ onSelectAgent }: { onSelectAgent: (agentId: string) => void }) {
  const office = useOffice();
  const rooms = useRooms();
  const agents = useAgents();
  const current = useCurrentRoomId();
  const [remembered, setRemembered] = useState<string | null>(null);
  // the doors are in the 3D office: not while the Dashboard (or the house) covers it
  const dashboard = useCoverShown();
  const viewMode = useAppState()?.viewMode ?? 'office';
  useRoomsHotkey(office, !dashboard && viewMode === 'office');
  useDoorClicks(office);

  // The remembered room comes from the settings; ask once, so the first pick never overwrites it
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

  // Pick the room to show, and a new one when the shown room was removed.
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

  // the office shows one room at a time.
  useEffect(() => {
    office.setRoomView(current, rooms);
  }, [office, current, rooms]);

  // the corkboard shows the room's pinned notes.
  const notes = useNotes(current);
  useEffect(() => {
    office.setPinnedNotes(current === null ? null : pinnedTexts(notes));
  }, [office, current, notes]);

  // A small tag on the corkboard when an agent here read CLAUDE.md in its latest turn (the CLI said
  // so)
  const here = useRoomAgents();
  const tag = useMemo(() => corkboardTag(here), [here]);
  useEffect(() => {
    office.setCorkTag(tag);
  }, [office, tag]);

  const created = (result: Extract<CreateProjectResult, { ok: true }>, sentence?: string) => {
    const ids = result.agentIds;
    const lead = ids[0] ?? null;
    if (result.notices.length > 0) showHireNotice(result.notices.join(' '));
    const first = sentence !== undefined && lead !== null ? new FirstMessage(lead, sentence) : null;
    setProjectIntro({
      phase: ids.length > 0 ? 'playing' : null,
      roomName: result.room.name,
      leadId: lead,
    });
    /** the crew is in (or the wait ran out): send the first message, or show the card */
    const settle = () => {
      if (first) {
        void deliverFirstMessage(first).then((outcome) => {
          if (outcome.kind === 'sent') {
            clearProjectIntro();
            onSelectAgent(outcome.agentId);
          } else if (outcome.kind === 'failed') {
            // it did not start (the lead is busy, Claude Code is not ready): the card has the
            // sentence ready to send
            showHireNotice(outcome.error);
            setProjectIntro({
              phase: 'ask',
              roomName: result.room.name,
              leadId: outcome.agentId,
              initialText: outcome.text,
            });
          }
        });
        return;
      }
      if (getProjectIntro().phase === 'playing') {
        setProjectIntro({ ...getProjectIntro(), phase: 'ask' });
      }
    };
    office.setIntroDoneHandler(() => {
      office.setIntroDoneHandler(null);
      if (getProjectIntro().phase === 'playing') settle();
    });
    void transitionToRoom(office, result.room.id, () => {
      if (ids.length > 0) office.beginRoomIntro(ids);
    });
    // If the welcome never finishes (a character that will not load), the message or the card still
    // comes
    window.setTimeout(
      () => {
        if (getProjectIntro().phase === 'playing') settle();
      },
      first ? 12_000 : 30_000,
    );
  };

  useEffect(() => () => clearProjectIntro(), []);

  return (
    <>
      <RoomTransition />
      <NewProjectHost onCreated={created} />
      <StartHost onCreated={created} onSelectAgent={onSelectAgent} />
      <BuildingCard onSent={(agentId) => onSelectAgent(agentId)} />
    </>
  );
}

export function otherRoomOf(agentId: string): string | null {
  const agent = agentStore.getAgent(parseHelperKey(agentId)?.leadId ?? agentId);
  if (!agent) return null;
  const room = roomOfAgent(agent, roomStore.get());
  return room !== null && room !== getCurrentRoomId() ? room : null;
}
