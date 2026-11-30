// The utility back end's lists as renderer stores (one per list), plus the hooks that read them.

import { useEffect, useSyncExternalStore } from 'react';
import type { CollisionState } from '@shared/collisions';
import type { GuardRule } from '@shared/guard';
import type { ReviewItem } from '@shared/review';
import type { Task } from '@shared/tasks';
import { ListStore } from './listStore';

export const reviewStore = new ListStore<readonly ReviewItem[]>(
  () => ({
    list: () => window.crew.listReviews(),
    onChanged: (l) => window.crew.onReviewsChanged(l),
  }),
  [],
  'listReviews',
);

export const taskStore = new ListStore<readonly Task[]>(
  () => ({
    list: () => window.crew.listTasks(),
    onChanged: (l) => window.crew.onTasksChanged(l),
  }),
  [],
  'listTasks',
);

export const guardRuleStore = new ListStore<readonly GuardRule[]>(
  () => ({
    list: () => window.crew.listGuardRules(),
    onChanged: (l) => window.crew.onGuardRulesChanged(l),
  }),
  [],
  'listGuardRules',
);

const NO_COLLISIONS: CollisionState = { collisions: [], choices: [] };
export const collisionStore = new ListStore<CollisionState>(
  () => ({
    list: () => window.crew.listCollisions(),
    onChanged: (l) => window.crew.onCollisionsChanged(l),
  }),
  NO_COLLISIONS,
  'listCollisions',
);

function useStore<T>(store: ListStore<T>): T {
  useEffect(() => {
    store.start();
  }, [store]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export const useReviews = (): readonly ReviewItem[] => useStore(reviewStore);
// Only the reviews still waiting for the user.
export function usePendingReviews(): readonly ReviewItem[] {
  const all = useReviews();
  return all.filter((r) => r.status === 'pending');
}
export const useTasks = (): readonly Task[] => useStore(taskStore);
export const useGuardRules = (): readonly GuardRule[] => useStore(guardRuleStore);
export const useCollisions = (): CollisionState => useStore(collisionStore);
