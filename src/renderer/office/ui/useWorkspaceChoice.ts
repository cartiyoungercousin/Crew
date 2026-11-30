import { useEffect, useState } from 'react';
import type { AdapterKind } from '@shared/agent';
import { isEngine } from '@shared/engines';
import type { ProjectInfo } from '@shared/git';
import { errorMessage } from './format';
import { ownBranchRow } from './worktreeText';

export function useWorkspaceChoice(adapter: AdapterKind, name: string) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [practiceFolder, setPracticeFolder] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (adapter !== 'mock') return;
    let cancelled = false;
    window.crew
      .defaultWorkspace(adapter, name)
      .then((path) => {
        if (!cancelled) setPracticeFolder(path);
      })
      .catch(() => {
        if (!cancelled) setPracticeFolder('');
      });
    return () => {
      cancelled = true;
    };
  }, [adapter, name]);

  const pick = async () => {
    setError(null);
    try {
      const picked = await window.crew.pickWorkspaceFolder();
      if (picked) setChosen(picked);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  // What to show: the picked folder, else the practice placeholder (a Claude Code agent has none).
  const shown = chosen ?? (isEngine(adapter) ? '' : practiceFolder);
  return { chosen, shown, pick, useDefault: () => setChosen(null), error };
}

export function useOwnBranchChoice(real: boolean, chosenWorkspace: string | null, name: string) {
  const [inspected, setInspected] = useState<{ path: string; info: ProjectInfo } | null>(null);
  const [choice, setChoice] = useState<boolean | null>(null);
  useEffect(() => {
    if (!real || chosenWorkspace === null) return;
    let stale = false;
    const timer = window.setTimeout(() => {
      window.crew
        .inspectProject(chosenWorkspace, name.trim() === '' ? undefined : name.trim())
        .then((info) => {
          if (!stale) setInspected({ path: chosenWorkspace, info });
        })
        .catch(() => {
          if (!stale) setInspected(null);
        });
    }, 300);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [real, chosenWorkspace, name]);
  const row = ownBranchRow(
    real,
    inspected !== null && inspected.path === chosenWorkspace ? inspected.info : null,
  );
  // On by default for a repository (main also isolates by default); a repository with no commits
  // cannot
  const on = row.disabledReason !== null ? false : (choice ?? true);
  const isolate = row.show ? on : undefined;
  return { row, on, setOn: setChoice, isolate };
}
