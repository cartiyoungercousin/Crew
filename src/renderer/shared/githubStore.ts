import { useEffect, useSyncExternalStore } from 'react';
import type { GithubState } from '@shared/github';
import { ListStore } from './listStore';

const CHECKING: GithubState = {
  gh: { state: 'checking' },
  projects: [],
  fake: false,
  syncing: false,
};

export const githubStore = new ListStore<GithubState>(
  () => ({
    list: () => window.crew.getGithub(),
    onChanged: (l) => window.crew.onGithubChanged(l),
  }),
  CHECKING,
  'getGithub',
);

export function useGithub(): GithubState {
  useEffect(() => {
    githubStore.start();
  }, []);
  return useSyncExternalStore(githubStore.subscribe, githubStore.getSnapshot);
}
