// The numbers behind Crew Wrapped.

import { buildBundle } from '@shared/wrapped/build';
import type { WrappedRequest } from '@shared/wrapped/ipc';
import type { WrappedBundle, WrappedTurnRow } from '@shared/wrapped/types';
import type { Db } from '../storage';
import { readAchievementTimes, readBeansByDay } from '../storage/wrapped';

export interface WrappedServiceOptions {
  // The Run view's recorder: every finished turn folded to its numbers.
  runs: { wrappedRows(): { rows: WrappedTurnRow[]; historyFull: boolean } } | null;
  db: Db;
  roomLevels: () => Record<string, number>;
  now?: () => number;
  weekStartsOn?: number;
}

export class WrappedService {
  private readonly now: () => number;

  constructor(private readonly options: WrappedServiceOptions) {
    this.now = options.now ?? Date.now;
  }

  // This week, this month and all time, for every room or for one.
  bundle(request: WrappedRequest = { roomId: null }): WrappedBundle {
    const { rows, historyFull } = this.options.runs?.wrappedRows() ?? {
      rows: [],
      historyFull: false,
    };
    return buildBundle(
      {
        turns: rows,
        beansByDay: this.safe(() => readBeansByDay(this.options.db), {}),
        achievementTimes: this.safe(() => readAchievementTimes(this.options.db), []),
        roomLevels: this.safe(() => this.options.roomLevels(), {}),
        historyFull,
      },
      {
        now: this.now(),
        roomId: request.roomId,
        ...(this.options.weekStartsOn !== undefined
          ? { weekStartsOn: this.options.weekStartsOn }
          : {}),
      },
    );
  }

  // A table that cannot be read (the economy failed to start) leaves that stat off instead of
  // failing the card
  private safe<T>(read: () => T, fallback: T): T {
    try {
      return read();
    } catch {
      return fallback;
    }
  }
}
