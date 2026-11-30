import { EMPTY_CALLS, type CallsState } from '@shared/calls';
import { useAppState } from './useAppState';

export function useCalls(): CallsState {
  return useAppState()?.calls ?? EMPTY_CALLS;
}
