import type { AgentEvent } from '@shared/events';
import type { Handoff } from '@shared/handoff';
import type { ReviewItem } from '@shared/review';
import type { WorkflowRunView } from '@shared/workflow';

export interface EconomyEvents {
  // Every normalized agent event (the EventBus feed), terminal sessions included.
  handleEvent(event: AgentEvent): void;
  ownerAnsweredApproval(agentId: string, requestId: string): void;
  reviewsChanged(list: readonly ReviewItem[]): void;
  handoffsChanged(list: readonly Handoff[]): void;
  workflowRunsChanged(list: readonly WorkflowRunView[]): void;
  agentsChanged(ownAgentIds: readonly string[]): void;
}

export class StatusWatcher<T> {
  private readonly last = new Map<string, string>();

  constructor(
    private readonly idOf: (item: T) => string,
    private readonly statusOf: (item: T) => string,
    private readonly onChange: (item: T, to: string, from: string | undefined) => void,
  ) {}

  prime(list: readonly T[]): void {
    for (const item of list) this.last.set(this.idOf(item), this.statusOf(item));
  }

  update(list: readonly T[]): void {
    for (const item of list) {
      const id = this.idOf(item);
      const to = this.statusOf(item);
      const from = this.last.get(id);
      if (from === to) continue;
      this.last.set(id, to);
      this.onChange(item, to, from);
    }
  }
}

export const reviewWatcher = (onAccepted: (r: ReviewItem) => void): StatusWatcher<ReviewItem> =>
  new StatusWatcher(
    (r) => r.id,
    (r) => r.status,
    (r, to) => {
      if (to === 'accepted') onAccepted(r);
    },
  );

export const handoffWatcher = (onStarted: (h: Handoff) => void): StatusWatcher<Handoff> =>
  new StatusWatcher(
    (h) => h.id,
    (h) => h.status,
    (h, to) => {
      // 'delivered' is the end of a FILE handoff (no user gesture): it never pays.
      if (to === 'started' && h.kind !== 'file') onStarted(h);
    },
  );

export const workflowWatcher = (
  onDone: (r: WorkflowRunView) => void,
): StatusWatcher<WorkflowRunView> =>
  new StatusWatcher(
    (r) => r.id,
    (r) => r.status,
    (r, to) => {
      if (to === 'done') onDone(r);
    },
  );
