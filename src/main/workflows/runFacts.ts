// Facts about a finished turn for the run context (A3): the diff and its stat, and the branch a
// folder is on

import type { ReviewItem, ReviewDiffResult } from '@shared/review';
import type { RunFactsProvider } from './WorkflowRunner';

export interface RunFactsDeps {
  reviews: { list(): ReviewItem[]; getDiff(reviewId: string): Promise<ReviewDiffResult> };
  // The branch checked out in a folder, or null.
  branchOf: (workspace: string) => Promise<string | null>;
  sleep?: (ms: number) => Promise<void>;
}

const TRIES = 6;
const GAP_MS = 300;

export function makeFactsProvider(deps: RunFactsDeps): RunFactsProvider {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  return {
    async diff(agentId, turnId) {
      for (let i = 0; i < TRIES; i++) {
        const item = deps.reviews.list().find((r) => r.agentId === agentId && r.turnId === turnId);
        if (item) {
          const result = await deps.reviews.getDiff(item.id);
          if (!result.ok) return null;
          const added = result.files.reduce((n, f) => n + (f.additions ?? 0), 0);
          const removed = result.files.reduce((n, f) => n + (f.deletions ?? 0), 0);
          return { diff: result.text, files: result.files.length, added, removed };
        }
        await sleep(GAP_MS);
      }
      return null;
    },
    branch: (workspace) => deps.branchOf(workspace),
  };
}
