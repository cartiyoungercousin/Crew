import { useCallback, useEffect, useMemo, useState } from 'react';
import { describeAlwaysAllowKey } from '@shared/approvalText';
import { tip } from '../../shared/theme/TooltipHost';
import { useOwnAgents } from '../../shared/useAgents';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { groupByWorkspace, type WorkspaceGroup } from './permissionGroups';
import { PathText } from './PathText';
import './settingsSections.css';

type Rules = Record<string, string[]>;

export function PermissionsSettings() {
  const agents = useOwnAgents();
  const groups = useMemo(
    () =>
      groupByWorkspace(
        agents.map((a) => ({
          id: a.config.id,
          name: a.config.name,
          workspacePath: a.config.workspacePath,
        })),
      ),
    [agents],
  );
  const groupsKey = groups.map((g) => `${g.key}|${g.agentId}`).join('\n');
  const [rules, setRules] = useState<Rules | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      groups.map((g) =>
        window.crew.listAlwaysAllow(g.agentId).then(
          (keys) => [g.key, keys] as const,
          () => [g.key, [] as string[]] as const,
        ),
      ),
    ).then((entries) => {
      if (!cancelled) setRules(Object.fromEntries(entries));
    });
    return () => {
      cancelled = true;
    };
    // groupsKey stands for `groups`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupsKey, tick]);

  const revoke = useCallback(async (group: WorkspaceGroup, key: string) => {
    setError(null);
    try {
      const result = await window.crew.revokeAlwaysAllow(group.agentId, key);
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
    setTick((n) => n + 1);
  }, []);

  const withRules = groups.filter((g) => (rules?.[g.key] ?? []).length > 0);

  return (
    <section className="setting-block" data-testid="permissions-section">
      <h3 className="setting-title">Permissions</h3>
      <p className="setting-help">
        Deletes, git push, installs, network use and anything outside the project folder always ask.
      </p>
      {rules === null ? null : withRules.length === 0 ? (
        <p className="faint small" data-testid="permissions-empty">
          Nothing is always allowed yet.
        </p>
      ) : (
        withRules.map((group) => (
          <div key={group.key} className="perm-group" data-testid="permissions-group">
            <div
              className="perm-folder"
              {...tip(`Used by ${group.agentNames.join(', ')}`, { side: 'left' })}
            >
              <PathText path={group.workspace} mode="short" />
            </div>
            <ul className="always-list">
              {(rules[group.key] ?? []).map((key) => (
                <li key={key}>
                  <span {...tip(key)}>{describeAlwaysAllowKey(key)}</span>
                  <button
                    type="button"
                    className="secondary compact"
                    onClick={() => void revoke(group, key)}
                  >
                    Take back
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {error && <ErrorNote error={error} />}
    </section>
  );
}
