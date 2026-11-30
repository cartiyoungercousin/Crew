import { useCallback, useEffect, useRef, useState } from 'react';
import type { TurnSummary, RunTurn } from '@shared/runRecord';
import type { RunQuery } from '@shared/runSearch';
import { agentStore } from '../../../shared/agentStore';

const REFRESH_MS = 450;

export interface RunTurnData {
  turn: RunTurn | null;
  loading: boolean;
  // The turn this view settled on (the latest one when none was asked for).
  turnId: string | null;
  now: number;
}

export function useRunTurn(agentId: string, turnId: string | null): RunTurnData {
  const [turn, setTurn] = useState<RunTurn | null>(null);
  const [loading, setLoading] = useState(true);
  const [resolved, setResolved] = useState<string | null>(turnId);
  const [now, setNow] = useState(() => Date.now());
  const timer = useRef<number | null>(null);

  // Which turn: the one asked for, or the agent's newest
  useEffect(() => {
    if (turnId !== null) return;
    let cancelled = false;
    window.crew
      .listRuns({ agentId, limit: 1 })
      .then((rows) => {
        if (cancelled) return;
        const latest = rows[0];
        if (latest) setResolved(latest.turnId);
        else setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [agentId, turnId]);

  const load = useCallback(
    (which: string): void => {
      window.crew
        .getRun(agentId, which)
        .then((record) => {
          setTurn(record);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    },
    [agentId],
  );

  useEffect(() => {
    if (resolved !== null) load(resolved);
  }, [resolved, load]);

  const running = turn?.outcome === 'running';

  // new events of this agent while the turn runs: fetch the record again, at most once per burst.
  useEffect(() => {
    if (resolved === null) return;
    return agentStore.subscribeEvents((agent, event) => {
      if (agent.config.id !== agentId || event === null || event.turnId !== resolved) return;
      if (timer.current !== null) return;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        load(resolved);
      }, REFRESH_MS);
    });
  }, [agentId, resolved, load]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );

  // The running clock
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  return { turn, loading, turnId: resolved, now: running ? now : (turn?.endedAt ?? now) };
}

export interface RunListData {
  rows: readonly TurnSummary[];
  loading: boolean;
  refresh: () => void;
}

export function useRunList(query: RunQuery, debounceMs = 180): RunListData {
  const [rows, setRows] = useState<readonly TurnSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const key = JSON.stringify(query);

  useEffect(() => {
    let cancelled = false;
    const id = window.setTimeout(() => {
      window.crew
        .listRuns(JSON.parse(key) as RunQuery)
        .then((list) => {
          if (cancelled) return;
          setRows(list);
          setLoading(false);
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
    }, debounceMs);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [key, tick, debounceMs]);

  const refreshSoon = useRef<number | null>(null);
  const refresh = useCallback(() => {
    if (refreshSoon.current !== null) return;
    refreshSoon.current = window.setTimeout(() => {
      refreshSoon.current = null;
      setTick((n) => n + 1);
    }, REFRESH_MS);
  }, []);

  useEffect(
    () =>
      agentStore.subscribeEvents((_agent, event) => {
        if (event?.type === 'turn_start' || event?.type === 'turn_end') refresh();
      }),
    [refresh],
  );

  const anyRunning = rows.some((r) => r.outcome === 'running');
  useEffect(() => {
    if (!anyRunning) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 4000);
    return () => window.clearInterval(id);
  }, [anyRunning]);

  useEffect(
    () => () => {
      if (refreshSoon.current !== null) window.clearTimeout(refreshSoon.current);
    },
    [],
  );

  return { rows, loading, refresh };
}
