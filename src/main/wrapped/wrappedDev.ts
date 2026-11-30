import { bumpDaily } from '../storage/home';
import { upsertRun } from '../storage/runs';
import { archiveWrappedRows } from '../storage/wrappedArchive';
import { foldTurn } from '@shared/wrapped/fold';
import type { Db } from '../storage';
import {
  DEV_TURN_PREFIX,
  devBeans,
  devHistory,
  type DevAgent,
  type DevHistoryKind,
} from './devHistory';

export interface WrappedDevEnv {
  savePath(): string | null | undefined;
  copyPath(): string | undefined;
  linksPath(): string | undefined;
  /** undefined = the real count */
  allTokens(): number | undefined;
  allFeats(): boolean;
}

export function wrappedDevEnv(
  packaged: boolean,
  env: Readonly<Record<string, string | undefined>> = process.env,
): WrappedDevEnv | null {
  if (packaged || env['CREW_WRAPPED_DEV'] !== '1') return null;
  const clean = (v: string | undefined): string | undefined =>
    v === undefined || v.trim() === '' ? undefined : v.trim();
  return {
    savePath: () => {
      const v = clean(env['CREW_WRAPPED_DEV_SAVE']);
      return v === undefined ? undefined : v.toLowerCase() === 'cancel' ? null : v;
    },
    copyPath: () => clean(env['CREW_WRAPPED_DEV_COPY']),
    linksPath: () => clean(env['CREW_WRAPPED_DEV_LINKS']),
    allFeats: () => clean(env['CREW_WRAPPED_DEV_FEATS']) === '1',
    allTokens: () => {
      const n = Number(clean(env['CREW_WRAPPED_DEV_TOKENS']));
      return Number.isFinite(n) && n >= 0 ? n : undefined;
    },
  };
}

export function seedWrappedHistory(
  db: Db,
  kind: DevHistoryKind,
  agents: readonly DevAgent[],
  now: number,
): number {
  const turns = devHistory(kind, agents, now);
  db.transaction(() => {
    db.run('DELETE FROM run_turns WHERE turn_id LIKE ?', [`${DEV_TURN_PREFIX}%`]);
    db.run('DELETE FROM wrapped_turns WHERE turn_id LIKE ?', [`${DEV_TURN_PREFIX}%`]);
    for (const turn of turns) upsertRun(db, turn, now);
    // the lifetime archive gets the same turns, as RunRecorder would have kept them
    archiveWrappedRows(
      db,
      turns.map((turn) => ({ turnId: turn.turnId, row: foldTurn(turn) })),
    );
    for (const [day, earned] of Object.entries(devBeans(turns))) {
      db.run('DELETE FROM home_daily WHERE day = ?', [day]);
      bumpDaily(db, day, { earned });
    }
  });
  return turns.length;
}
