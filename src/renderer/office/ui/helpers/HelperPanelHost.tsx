import { useEffect } from 'react';
import type { AgentState } from '@shared/agent';
import { helperViewByKey, isHelperKey, parseHelperKey } from '@shared/helperAgents';
import { HelperPanel } from './HelperPanel';
import { setHelperOpener } from './helperNav';

export function useHelperPanel(
  selectedId: string | null,
  agents: readonly AgentState[],
  select: (id: string | null) => void,
): { lead: AgentState; view: NonNullable<ReturnType<typeof helperViewByKey>> } | null {
  useEffect(() => {
    setHelperOpener(select);
    return () => setHelperOpener(null);
  }, [select]);
  if (!isHelperKey(selectedId)) return null;
  const parsed = parseHelperKey(selectedId);
  const lead = parsed ? agents.find((a) => a.config.id === parsed.leadId) : undefined;
  const view = lead ? helperViewByKey([lead], selectedId) : null;
  return lead && view ? { lead, view } : null;
}

export function HelperPanelHost({
  shown,
  onClose,
  onOpen,
}: {
  shown: ReturnType<typeof useHelperPanel>;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  if (!shown) return null;
  return (
    <HelperPanel
      key={shown.view.key}
      lead={shown.lead}
      view={shown.view}
      onClose={onClose}
      onOpen={onOpen}
    />
  );
}
