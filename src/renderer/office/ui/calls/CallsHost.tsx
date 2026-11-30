import { useEffect } from 'react';
import { isExternalAgent } from '@shared/agent';
import { useAgents } from '../../../shared/useAgents';
import { useCalls } from '../../../shared/useCalls';
import { useSetting } from '../../../shared/useSettings';
import { usePlayUi } from '../audio/AudioUiContext';
import { useMaybeOffice } from '../useOffice';
import { CallPanel } from './CallPanel';
import { hangUp, startCall, useCallAgent } from './callPanelState';
import { IncomingCallCard } from './IncomingCallCard';
import { chirpTimes } from './ringSchedule';

export function CallsHost({ onOpenChat }: { onOpenChat: (agentId: string) => void }) {
  const office = useMaybeOffice();
  const agents = useAgents();
  const playUi = usePlayUi();
  const { ringing, queue } = useCalls();
  const callAgentId = useCallAgent();
  const [ringSound] = useSetting('calls.sound');
  // Only the user's own agents can be on a call: never a terminal session.
  const callAgent = callAgentId
    ? (agents.find(
        (a) => a.config.id === callAgentId && !isExternalAgent(a),
      ) ?? null)
    : null;
  const ringingId = ringing?.id ?? null;
  const ringingAgentId = ringing?.agentId ?? null;
  const callAgentExists = callAgent !== null;
  const onCallId = callAgent?.config.id ?? null;

  // The head label glyph and the phone at the ear.
  useEffect(() => {
    office?.setCalls(ringingAgentId, onCallId);
  }, [office, ringingAgentId, onCallId]);

  // the ring: a few chirps from the moment this call started ringing, then quiet.
  useEffect(() => {
    if (ringingId === null || !ringSound) return;
    const timers = chirpTimes().map((ms) => window.setTimeout(() => playUi('ring'), ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [ringingId, ringSound, playUi]);

  // "Call" from the desk-mode card (main brings this window forward and tells us who)
  useEffect(() => window.crew.onCallOpen(startCall), []);

  // The agent left (removed, or a terminal session ended): the call is over
  useEffect(() => {
    if (callAgentId !== null && !callAgentExists && agents.length > 0) hangUp();
  }, [callAgentId, callAgentExists, agents.length]);

  return (
    <>
      {ringing && <IncomingCallCard call={ringing} waiting={queue.length} />}
      {callAgent && (
        <CallPanel key={callAgent.config.id} agent={callAgent} onOpenChat={onOpenChat} />
      )}
    </>
  );
}
