// Renderer-side copy of the workflows, the workflow runs and the automation status (arming).

import type { WorkflowNotice } from '@shared/ipc';
import type { Workflow, WorkflowRunView } from '@shared/workflow';
import { EMPTY_AUTOMATION_STATUS, type AutomationStatus } from '@shared/workflowArming';

const MAX_NOTICES = 5;

export class WorkflowStore {
  private workflows: readonly Workflow[] = [];
  private runs: readonly WorkflowRunView[] = [];
  private automation: AutomationStatus = EMPTY_AUTOMATION_STATUS;
  private notices: readonly WorkflowNotice[] = [];
  private readonly listeners = new Set<() => void>();
  private started = false;
  private gotWorkflows = false;
  private gotRuns = false;
  private gotAutomation = false;

  /** Start listening (idempotent). Subscribes first, then fetches, so nothing is lost in between. */
  start(): void {
    if (this.started) return;
    this.started = true;
    window.crew.onWorkflowsChanged((list) => {
      this.gotWorkflows = true;
      this.workflows = list;
      this.notify();
    });
    window.crew.onWorkflowRunsChanged((list) => {
      this.gotRuns = true;
      this.runs = list;
      this.notify();
    });
    window.crew.onAutomationChanged((status) => {
      this.gotAutomation = true;
      this.automation = status;
      this.notify();
    });
    window.crew.onWorkflowNotice((notice) => {
      this.notices = [notice, ...this.notices].slice(0, MAX_NOTICES);
      this.notify();
    });
    void window.crew
      .listWorkflows()
      .then((list) => {
        if (this.gotWorkflows) return;
        this.workflows = list;
        this.notify();
      })
      .catch((error) => console.error('[crew] listWorkflows failed', error));
    void window.crew
      .listWorkflowRuns()
      .then((list) => {
        if (this.gotRuns) return;
        this.runs = list;
        this.notify();
      })
      .catch((error) => console.error('[crew] listWorkflowRuns failed', error));
    void window.crew
      .getAutomationStatus()
      .then((status) => {
        if (this.gotAutomation) return;
        this.automation = status;
        this.notify();
      })
      .catch((error) => console.error('[crew] getAutomationStatus failed', error));
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  getWorkflows = (): readonly Workflow[] => this.workflows;
  getRuns = (): readonly WorkflowRunView[] => this.runs;
  getAutomation = (): AutomationStatus => this.automation;
  getNotices = (): readonly WorkflowNotice[] => this.notices;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

export const workflowStore = new WorkflowStore();
