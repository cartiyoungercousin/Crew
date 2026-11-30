// What index.ts builds once and ipc.ts hands to the windows

import { isOpenableGithubUrl, type GithubResult } from '@shared/github';
import type { GithubIntake } from './GithubIntake';
import type { PullRequestService } from './PullRequestService';
import type { GithubStore } from './store';

export interface GithubServices {
  intake: GithubIntake;
  pullRequests: PullRequestService;
  store: GithubStore;
  openExternal: (url: string) => Promise<void>;
}

/** Open an issue or pull request page (or the gh download page) */
export async function openGithubPage(
  services: Pick<GithubServices, 'openExternal'>,
  url: unknown,
): Promise<GithubResult> {
  if (!isOpenableGithubUrl(url))
    return { ok: false, error: 'Crew only opens GitHub issue and pull request pages.' };
  try {
    await services.openExternal(url);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not open the page.' };
  }
}
