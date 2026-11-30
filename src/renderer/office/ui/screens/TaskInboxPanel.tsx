import { useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { MAX_TASK_BODY, MAX_TASK_TITLE } from '@shared/tasks';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgents } from '../../../shared/useAgents';
import { useTasks } from '../../../shared/utilityStores';
import { errorMessage } from '../format';
import { Modal } from '../Modal';
import { Presence } from '../Presence';
import { RoomScopeNote, useRoomScope } from '../rooms/useRoomScope';
import { ActionNote } from './ActionNote';
import { GithubAssignNote } from './GithubCardParts';
import { GithubSlot } from './GithubInbox';
import { TaskCard } from './TaskCard';
import { closeTaskAssign, getTaskAssignDraft, useTaskAssignDraft } from './taskAssignDraft';
import {
  assignCostLine,
  assignQuestion,
  canAddCard,
  dropCheck,
  groupTasks,
  refusalText,
} from './taskLogic';
import { closeScreen, useScreen } from './screenState';
import { BackLink } from '../nav/BackLink';

export function TaskInboxPanel() {
  const screen = useScreen();
  const open = screen.open === 'inbox';
  return (
    <>
      <Presence show={open} exit="--dur-base" panel>
        {open && <PanelBody key={screen.openCount} />}
      </Presence>
      <TaskAssignHost />
    </>
  );
}

function PanelBody() {
  const tasks = useTasks();
  const agents = useAgents();
  const [showDone, setShowDone] = useState(false);
  const scope = useRoomScope();
  // Cards in the inbox are for the whole office; a card that was handed to an agent belongs to that
  // agent's room.
  const groups = groupTasks(tasks.filter((t) => t.status === 'inbox' || scope.includes(t.agentId)));
  const agentOf = (id: string | null) => agents.find((a) => a.config.id === id) ?? null;
  // Open issue cards (from GitHub) have their own slot; the inbox below is the user's own cards
  const ownInbox = groups.inbox.filter((t) => !t.github);
  const issueCards = groups.inbox.filter((t) => t.github);

  // Escape closes the panel, unless a card (editing, a delete question) or the assign dialog
  // claimed it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && getTaskAssignDraft() === null) closeScreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <aside className="ib-panel" aria-label="Task inbox">
      <header className="ib-head">
        <BackLink panel />
        <strong className="ib-title">Task inbox</strong>
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={closeScreen}
          aria-label="Close task inbox"
          {...tip('Close')}
        >
          <Icon icon={X} />
        </button>
      </header>

      <div className="ib-body">
        <AddCard />
        <RoomScopeNote scope={scope} />

        {tasks.length === 0 && <p className="ib-empty">No cards yet.</p>}

        <GithubSlot cards={issueCards} />

        {ownInbox.length > 0 && (
          <section className="ib-group" aria-label="Inbox">
            <h3 className="ib-group-head">
              <span>Inbox</span>
              <span className="ib-count">{ownInbox.length}</span>
            </h3>
            <p className="ib-hint">Drag a card onto an agent.</p>
            <ul className="ib-list">
              {ownInbox.map((task) => (
                <TaskCard key={task.id} task={task} agent={null} />
              ))}
            </ul>
          </section>
        )}

        {groups.assigned.length > 0 && (
          <section className="ib-group" aria-label="On it">
            <h3 className="ib-group-head">
              <span>On it</span>
              <span className="ib-count">{groups.assigned.length}</span>
            </h3>
            <ul className="ib-list">
              {groups.assigned.map((task) => (
                <TaskCard key={task.id} task={task} agent={agentOf(task.agentId)} />
              ))}
            </ul>
          </section>
        )}

        {groups.done.length > 0 && (
          <section className="ib-group" aria-label="Done">
            <button
              type="button"
              className="ib-group-toggle"
              aria-expanded={showDone}
              onClick={() => setShowDone((v) => !v)}
            >
              <Icon icon={showDone ? ChevronDown : ChevronRight} />
              <span>Done</span>
              <span className="ib-count">{groups.done.length}</span>
            </button>
            {showDone && (
              <ul className="ib-list">
                {groups.done.map((task) => (
                  <TaskCard key={task.id} task={task} agent={null} />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </aside>
  );
}

function AddCard() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = canAddCard(title);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.createTask({
        title: title.trim(),
        ...(body.trim() !== '' ? { body: body.trim() } : {}),
      });
      if (result.ok) {
        setTitle('');
        setBody('');
        setDetails(false);
      } else {
        setError(result.error);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="ib-add" onSubmit={(e) => void add(e)}>
      <div className="ib-add-row">
        <input
          type="text"
          value={title}
          maxLength={MAX_TASK_TITLE}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a card"
          aria-label="Card title"
        />
        <button
          type="button"
          className="ghost compact"
          aria-expanded={details}
          onClick={() => setDetails((v) => !v)}
        >
          Details
        </button>
        {ready && (
          <button type="submit" className="compact" disabled={busy}>
            Add card
          </button>
        )}
      </div>
      {details && (
        <textarea
          value={body}
          rows={3}
          maxLength={MAX_TASK_BODY}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Details (optional)"
          aria-label="Card details"
        />
      )}
      {error && <ActionNote text={error} />}
    </form>
  );
}

function TaskAssignHost() {
  const draft = useTaskAssignDraft();
  return (
    <Presence show={draft !== null} panel>
      {draft && (
        <AssignConfirm
          key={`${draft.taskId}>${draft.agentId}`}
          taskId={draft.taskId}
          agentId={draft.agentId}
        />
      )}
    </Presence>
  );
}

function AssignConfirm({ taskId, agentId }: { taskId: string; agentId: string }) {
  const tasks = useTasks();
  const agents = useAgents();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const task = tasks.find((t) => t.id === taskId) ?? null;
  const agent = agents.find((a) => a.config.id === agentId) ?? null;

  // The card or the agent vanished while the dialog was open: there is nothing left to confirm.
  const gone = task === null || agent === null;
  useEffect(() => {
    if (gone) closeTaskAssign();
  }, [gone]);
  if (!task || !agent) return null;

  const name = agent.config.name;
  const check = dropCheck(agent);
  const problem = !check.ok
    ? refusalText(check.reason, name)
    : task.status !== 'inbox'
      ? 'That card is not in the inbox any more.'
      : null;

  const confirmAssign = async () => {
    if (busy || problem) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.assignTask(task.id, agent.config.id);
      if (result.ok) closeTaskAssign();
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Assign card"
      onClose={closeTaskAssign}
      busy={busy}
      footer={
        <>
          <button type="button" className="secondary" onClick={closeTaskAssign} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirmAssign()}
            disabled={busy || problem !== null}
          >
            {busy ? 'Assigning…' : 'Assign'}
          </button>
        </>
      }
    >
      <p className="ib-assign-question">{assignQuestion(task.title, name)}</p>
      <p className="muted small">{assignCostLine(name)}</p>
      <GithubAssignNote task={task} name={name} />
      {problem && <ActionNote text={problem} />}
      {error && <ActionNote text={error} />}
    </Modal>
  );
}
