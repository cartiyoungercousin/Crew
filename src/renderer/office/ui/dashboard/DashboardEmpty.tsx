import { isProMode } from '../../../shared/uiModeBoot';
import { EmptySpot } from '../EmptySpot';
import { openNewAgent } from '../newAgentState';
import { openNewProject } from '../rooms/newProjectState';

export function DashboardEmpty({
  board = false,
  where = null,
}: {
  board?: boolean;
  /** The project that has no agent (when others may have some): "No agents in Atlas site yet" */
  where?: string | null;
}) {
  const crew = !isProMode();
  return (
    <section className="dash-empty" aria-label="No agents yet">
      {crew && <EmptySpot kind={board ? 'board' : 'dashboard'} />}
      <h2>{where ? `No agents in ${where} yet` : 'No agents yet'}</h2>
      <p>
        {board
          ? 'Hire an agent, or start a project with a small crew. Their work shows up here as cards as soon as they have something to do.'
          : crew
            ? 'Hire an agent, or start a project with a small crew. They show up here as soon as they have a desk.'
            : 'Hire an agent, or start a project with a small crew. Agents are listed here as soon as they are created.'}
      </p>
      <div className="dash-empty-actions">
        <button type="button" onClick={openNewAgent}>
          Hire an agent
        </button>
        <button type="button" className="ghost" onClick={() => openNewProject()}>
          Start a new project
        </button>
      </div>
    </section>
  );
}
