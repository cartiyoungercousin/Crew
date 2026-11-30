import { useMemo } from 'react';
import { rt } from '../../../shared/uiModeBoot';
import { History } from 'lucide-react';
import { recentEvents, type DashRow } from '@shared/dashboard';
import { agoText } from '@shared/timeline';
import { bucketDetail, bucketText, type TokenWindow } from '@shared/tokenStats';
import { clockText, durationText, turnLine } from '@shared/updateBoard';
import { shortModel } from '@shared/sessionMonitor';
import { useTimeline } from '../../../shared/timelineStore';
import { Icon } from '../../../shared/theme/Icon';
import { PathText } from '../PathText';
import { openRunHistory, openRunView } from '../runview';
import { turnOfRef } from '../runview/chatJump';
import { branchText } from './dashboardText';
import { useTick } from './Elapsed';
import { useUpdateTurns } from './updates/updatesData';

/** How many files each list shows before "+N more" */
const MAX_FILES = 10;

function FileList({ title, files }: { title: string; files: readonly string[] }) {
  if (files.length === 0) return null;
  const shown = files.slice(0, MAX_FILES);
  return (
    <div className="dash-files">
      <h4>{`${title} (${files.length})`}</h4>
      <ul>
        {shown.map((file) => (
          <li key={file}>
            <code>{file}</code>
          </li>
        ))}
        {files.length > shown.length && (
          <li className="dash-more">+{files.length - shown.length} more</li>
        )}
      </ul>
    </div>
  );
}

export function AgentDetail({
  row,
  id,
  tokens,
}: {
  row: DashRow;
  id: string;
  tokens: TokenWindow | undefined;
}) {
  const timeline = useTimeline();
  const { turns } = useUpdateTurns();
  const recent = useMemo(
    () =>
      turns
        .filter((t) => t.agentId === row.agentId)
        .slice(0, 3)
        .map((t) => turnLine(t, { name: row.name, color: row.color, groupId: row.roomId ?? '' })),
    [turns, row.agentId, row.name, row.color, row.roomId],
  );
  const now = useTick();
  const events = useMemo(() => recentEvents(timeline, row.agentId, 10), [timeline, row.agentId]);

  return (
    <div className="dash-detail" id={id} role="region" aria-label={`${row.name}: details`}>
      <section className="dash-events" aria-label="Recent activity">
        <h3>Recent activity</h3>
        {events.length === 0 ? (
          <p className="dash-quiet">Nothing yet in this session.</p>
        ) : (
          <ol>
            {events.map((e) => (
              <li key={e.id} data-tone={e.tone}>
                <span className="dash-event-text">{e.text}</span>
                <time dateTime={new Date(e.ts).toISOString()}>{agoText(e.ts, now)}</time>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="dash-runs" aria-label="Recent turns">
        <h3>Recent turns</h3>
        {recent.length === 0 ? (
          <p className="dash-quiet">No recorded turns yet.</p>
        ) : (
          <ul className="dash-turns">
            {recent.map((line) => (
              <li key={line.key} data-tone={line.kind === 'failed' ? 'bad' : undefined}>
                <button
                  type="button"
                  className="dash-turn-link"
                  onClick={() =>
                    openRunView({
                      agentId: row.agentId,
                      turnId: turnOfRef(line.key, row.agentId) ?? undefined,
                    })
                  }
                  aria-label={`Show run: ${line.text}`}
                >
                  <span className="dash-turn-title">{line.text}</span>
                  <span
                    className="dash-turn-outcome"
                    data-tone={line.kind === 'failed' ? 'bad' : undefined}
                  >
                    {line.durationMs !== null ? `${durationText(line.durationMs)} · ` : ''}
                    {clockText(line.at, now)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="ghost compact"
          onClick={() => openRunHistory({ agentId: row.agentId })}
        >
          <Icon icon={History} />
          All runs of {row.name}
        </button>
      </section>

      <section className="dash-touched" aria-label="Files touched">
        <h3>Files this turn</h3>
        {row.filesChanged.length === 0 && row.filesRead.length === 0 ? (
          <p className="dash-quiet">No files touched.</p>
        ) : (
          <>
            <FileList title="Changed" files={row.filesChanged} />
            <FileList title="Read" files={row.filesRead} />
          </>
        )}
      </section>

      <section className="dash-facts" aria-label="Details">
        <h3>Details</h3>
        <dl>
          <dt>{rt('Room')}</dt>
          <dd>{row.roomName}</dd>
          <dt>Folder</dt>
          <dd>
            <PathText path={row.folder} mode="short" />
          </dd>
          {row.isolated && (
            <>
              <dt>Branch</dt>
              <dd>{branchText(row.isolated)}</dd>
            </>
          )}
          <dt>Engine</dt>
          <dd data-testid="dash-engine">{row.engine}</dd>
          {row.model && (
            <>
              <dt>Model</dt>
              <dd>{shortModel(row.model)}</dd>
            </>
          )}
          {row.context && (
            <>
              <dt>Context</dt>
              <dd>{row.context.label}</dd>
            </>
          )}
          {row.usage && (
            <>
              <dt>Last turn</dt>
              <dd>{row.usage}</dd>
            </>
          )}
          {tokens && tokens.week.measured > 0 && (
            <>
              <dt>Tokens today</dt>
              <dd>{`${bucketText(tokens.today)} · ${bucketDetail(tokens.today)}`}</dd>
              <dt>Tokens, 7 days</dt>
              <dd>{`${bucketText(tokens.week)} · ${bucketDetail(tokens.week)}`}</dd>
            </>
          )}
        </dl>
      </section>
    </div>
  );
}
