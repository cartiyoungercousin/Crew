import { useMemo } from 'react';
import { isExternalAgent } from '@shared/agent';
import type { PaletteEntry } from '@shared/palette';
import { countSplitText } from '@shared/helperAgents';
import { VIEW_DEFS, viewsFor } from '@shared/views';
import { formatAccelerator } from '../../../shared/copy';
import { useCurrentRoom, useCurrentRoomId, useRoomSummaries } from '../../../shared/roomStores';
import { rt, setUiMode, isProMode } from '../../../shared/uiModeBoot';
import { useAgents } from '../../../shared/useAgents';
import { openAbout } from '../aboutState';
import { copyStatus } from '../dashboard/updates/copyStatus';
import { openShortcuts } from '../ShortcutsSheet';
import { openBroadcast } from '../broadcastState';
import { useMonitorView, setMonitorView } from '../dashboard/monitorView';
import { FEEDBACK_SETTLE_MS, openFeedback } from '../feedbackState';
import { openHistoryExport } from '../historyExport/exportState';
import { openNewAgent } from '../newAgentState';
import { openStart } from '../onebox/oneBoxState';
import { openRunHistory } from '../runview';
import { openScreen } from '../screens/screenState';
import { refreshChats } from '../rooms/refreshChats';
import { openSessions } from '../sessions/sessionsState';
import { openBoard } from '../workflowBoardState';
import { openWorkflowPanel } from '../workflowPanelState';
import { navBack, navForward, useBackInfo, getForwardLabel } from './navStore';
import { setScopeAll } from './projectScope';
import { openSettingsPanel } from './settingsPanel';
import { SETTINGS_TOPICS } from './settingsTopics';
import { VIEW_HOTKEYS } from './views';

export interface PaletteCommand extends PaletteEntry {
  run: () => void;
}

export interface PaletteContext {
  onOpenChat: (agentId: string) => void;
  // go to a project.
  onSelectRoom: (roomId: string) => void;
}

const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
const key = (accelerator: string): string => formatAccelerator(accelerator, isMac());

/** Every entry both interfaces share, in the order an empty query shows them */
export function usePaletteCommands(
  ctx: PaletteContext,
  extra: readonly PaletteCommand[] = [],
): PaletteCommand[] {
  const agents = useAgents();
  const summaries = useRoomSummaries();
  const currentRoom = useCurrentRoom();
  const currentRoomId = useCurrentRoomId();
  const [view] = useMonitorView();
  const back = useBackInfo();
  const pro = isProMode();
  const { onOpenChat, onSelectRoom } = ctx;

  return useMemo(() => {
    const out: PaletteCommand[] = [];
    const add = (c: PaletteCommand): void => void out.push(c);

    // ---- Go to: the views, and back
    for (const def of viewsFor(pro ? 'pro' : 'crew')) {
      const hotkey = VIEW_HOTKEYS[def.id];
      add({
        id: `view:${def.id}`,
        group: 'Go to',
        label: def.label,
        hint: def.hint,
        keywords: def.keywords.join(' '),
        ...(hotkey ? { kbd: key(hotkey) } : {}),
        current: view === def.id,
        run: () => setMonitorView(def.id),
      });
    }
    if (back) {
      add({
        id: 'nav:back',
        group: 'Go to',
        label: back.text,
        hint: 'Where you were before',
        keywords: 'back previous return undo',
        kbd: isMac() ? 'Option+Left' : 'Alt+Left',
        run: () => void navBack(),
      });
    }
    const ahead = getForwardLabel();
    if (ahead) {
      add({
        id: 'nav:forward',
        group: 'Go to',
        label: `Forward to ${ahead}`,
        keywords: 'forward next redo',
        kbd: isMac() ? 'Option+Right' : 'Alt+Right',
        run: () => void navForward(),
      });
    }

    // ---- Projects
    if (VIEW_DEFS[view].scope && summaries.length >= 2) {
      add({
        id: 'project:all',
        group: 'Projects',
        label: rt('All rooms'),
        hint: `Show every ${rt('room')} in the ${VIEW_DEFS[view].label}`,
        keywords: 'everything every all',
        run: () => setScopeAll(view, true),
      });
    }
    for (const s of summaries) {
      add({
        id: `project:${s.room.id}`,
        group: 'Projects',
        label: s.room.name,
        hint: `${countSplitText(s.leads, s.helpers)}${s.needsYou > 0 ? `, ${s.needsYou} need you` : ''}`,
        keywords: `${rt('room')} project switch open`,
        current: s.room.id === currentRoomId,
        run: () => {
          setScopeAll(view, false);
          onSelectRoom(s.room.id);
        },
      });
    }
    add({
      id: 'project:browse',
      group: 'Projects',
      label: `Browse ${rt('rooms')}`,
      hint: `Switch, open or remove a ${rt('room')}`,
      keywords: 'lobby map list manage remove',
      run: () => openScreen('rooms'),
    });
    add({
      id: 'project:new',
      group: 'Projects',
      label: `New ${rt('room')}`,
      hint: 'Start from an idea',
      kbd: key('CommandOrControl+N'),
      keywords: 'create start project folder',
      run: () => openStart(),
    });

    // ---- Agents
    for (const a of agents) {
      add({
        id: `agent:${a.config.id}`,
        group: 'Agents',
        label: `Chat with ${a.config.name}`,
        hint: isExternalAgent(a) ? 'Terminal session' : a.config.role,
        keywords: `open talk message ${a.config.role}`,
        run: () => onOpenChat(a.config.id),
      });
    }

    // ---- Panels
    add({
      id: 'panel:workflows',
      group: 'Panels',
      label: 'Workflows',
      hint: 'Agents passing work along',
      keywords: 'automation pipeline steps run',
      run: () => openWorkflowPanel(),
    });
    add({
      id: 'panel:wfboard',
      group: 'Panels',
      label: 'Workflow board',
      hint: 'Build a workflow from cards',
      keywords: 'whiteboard editor canvas',
      run: () => openBoard(),
    });
    add({
      id: 'panel:reviews',
      group: 'Panels',
      label: 'Reviews',
      hint: 'Finished work to check',
      keywords: 'diff changes accept merge',
      run: () => openScreen('reviews'),
    });
    add({
      id: 'panel:inbox',
      group: 'Panels',
      label: 'Inbox',
      hint: 'Tasks to hand out',
      keywords: 'tasks cards issues assign',
      run: () => openScreen('inbox'),
    });
    add({
      id: 'panel:runs',
      group: 'Panels',
      label: 'Run history',
      hint: 'What agents did, step by step',
      keywords: 'turns log flow replay yesterday report',
      run: () => openRunHistory(),
    });
    add({
      id: 'panel:broadcast',
      group: 'Panels',
      label: 'Broadcast',
      hint: 'One message to several agents',
      keywords: 'send everyone team',
      run: () => openBroadcast(),
    });
    add({
      id: 'panel:notes',
      group: 'Panels',
      label: 'Notes',
      hint: `Pinned notes for the ${rt('room')}`,
      keywords: 'corkboard pins claude.md instructions',
      run: () => openScreen('notes'),
    });
    if (currentRoom) {
      add({
        id: 'panel:sessions',
        group: 'Panels',
        label: 'Sessions',
        hint: `Past sessions in ${currentRoom.name}`,
        keywords: 'continue resume terminal history',
        run: () => openSessions({ folder: currentRoom.folder, name: currentRoom.name }),
      });
    }

    // ---- Actions
    add({
      id: 'action:new-agent',
      group: 'Actions',
      label: 'New agent',
      hint: 'Hire another agent',
      keywords: 'hire add create',
      run: openNewAgent,
    });
    add({
      id: 'action:export',
      group: 'Actions',
      label: 'Export report',
      hint: 'A flowchart or report of recent work',
      keywords: 'save png pdf share summary',
      run: () => openHistoryExport({ scope: 'project', roomId: currentRoomId }),
    });
    add({
      id: 'action:refresh-chats',
      group: 'Actions',
      label: 'Look for new chats',
      hint: 'Check this computer for chats that just started',
      keywords: 'refresh scan connect find new chats sessions reload update',
      run: () => void refreshChats(),
    });
    add({
      id: 'action:feedback',
      group: 'Actions',
      label: 'Send feedback',
      keywords: 'bug report idea',
      run: () => void openFeedback(FEEDBACK_SETTLE_MS),
    });
    add({
      id: 'action:copy-status',
      group: 'Actions',
      label: 'Copy status',
      hint: 'Every agent and what it is doing, as plain text',
      keywords: 'clipboard standup report summary paste agents',
      run: () => void copyStatus(),
    });
    add({
      id: 'action:shortcuts',
      group: 'Actions',
      label: 'Keyboard shortcuts',
      hint: 'Every key Crew answers to',
      keywords: 'keys hotkeys help cheat sheet',
      run: openShortcuts,
    });
    add({
      id: 'action:about',
      group: 'Actions',
      label: 'About Crew',
      keywords: 'version',
      run: openAbout,
    });

    // ---- Settings
    add({
      id: 'settings',
      group: 'Settings',
      label: 'Settings',
      hint: 'Everything that can be changed',
      keywords: 'preferences options configure',
      run: () => openSettingsPanel(),
    });
    for (const topic of SETTINGS_TOPICS) {
      if (pro && topic.crewOnly) continue;
      add({
        id: `settings:${topic.title}`,
        group: 'Settings',
        label: `Settings: ${topic.title}`,
        keywords: topic.keywords,
        run: () => openSettingsPanel(topic.title),
      });
    }

    // ---- Interface
    add({
      id: 'interface:switch',
      group: 'Interface',
      label: pro
        ? 'Switch to Crew (illustrated office)'
        : 'Switch to Professional (operations console)',
      hint: 'Reloads this window; nothing is lost',
      keywords: 'mode interface look theme',
      run: () => void setUiMode(pro ? 'crew' : 'pro'),
    });

    return [...out, ...extra];
  }, [
    agents,
    summaries,
    currentRoom,
    currentRoomId,
    view,
    back,
    pro,
    onOpenChat,
    onSelectRoom,
    extra,
  ]);
}
