import { useEffect, useSyncExternalStore } from 'react';
import type { WorkflowNotice } from '@shared/ipc';
import type { Workflow, WorkflowRunView } from '@shared/workflow';
import type { AutomationStatus } from '@shared/workflowArming';
import { workflowStore } from './workflowStore';

export function useWorkflows(): readonly Workflow[] {
  useEffect(() => {
    workflowStore.start();
  }, []);
  return useSyncExternalStore(workflowStore.subscribe, workflowStore.getWorkflows);
}

export function useWorkflowRuns(): readonly WorkflowRunView[] {
  useEffect(() => {
    workflowStore.start();
  }, []);
  return useSyncExternalStore(workflowStore.subscribe, workflowStore.getRuns);
}

/** The arming overview: "Automated turns (armed workflows)" counter, grants, recent drops */
export function useAutomation(): AutomationStatus {
  useEffect(() => {
    workflowStore.start();
  }, []);
  return useSyncExternalStore(workflowStore.subscribe, workflowStore.getAutomation);
}

// The latest workflow Notify steps (buddy flag, call, sound).
export function useWorkflowNotices(): readonly WorkflowNotice[] {
  useEffect(() => {
    workflowStore.start();
  }, []);
  return useSyncExternalStore(workflowStore.subscribe, workflowStore.getNotices);
}
