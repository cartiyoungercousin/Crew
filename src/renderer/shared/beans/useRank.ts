import { rankProgress, type RankProgress } from '@shared/home/ranks';
import { useBeans } from './beansStore';

export function useRank(): RankProgress | null {
  const state = useBeans();
  return state.ready ? rankProgress(state.lifetime) : null;
}
