import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgent } from '../../../shared/useAgents';
import { Presence } from '../Presence';
import { isTopModal, pushModal } from '../modalStack';
import { closeScreen, useScreen } from './screenState';
import { testOutputModel } from './testOutputModel';

const AGO_REFRESH_MS = 15_000;

export function TestOutputPanel() {
  const screen = useScreen();
  const open = screen.open === 'testOutput';
  return (
    <Presence show={open} exit="--dur-base" panel>
      {open && <PanelBody key={screen.openCount} agentId={screen.agentId} />}
    </Presence>
  );
}

function PanelBody({ agentId }: { agentId: string | null }) {
  const agent = useAgent(agentId);
  const [now, setNow] = useState(() => Date.now());
  const outputRef = useRef<HTMLPreElement | null>(null);
  const model = agent ? testOutputModel(agent, now) : null;
  const output = model?.output ?? null;

  useEffect(() => {
    // a dialog opened over the panel (Settings from the palette) is the newer layer: its Escape
    // closes only it
    const layer = Symbol('test-output');
    const leave = pushModal(layer);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && isTopModal(layer)) closeScreen();
    };
    window.addEventListener('keydown', onKey);
    const timer = window.setInterval(() => setNow(Date.now()), AGO_REFRESH_MS);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearInterval(timer);
      leave();
    };
  }, []);

  // The end of a run is what matters: keep the output scrolled to its last line when it changes
  useEffect(() => {
    const el = outputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [output]);

  return (
    <aside className="to-panel" aria-label="Test output">
      <header className="to-head">
        {model && (
          <span className="dot to-dot" style={{ background: model.color }} aria-hidden="true" />
        )}
        <strong className="to-title">{model ? model.name : 'Test output'}</strong>
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={closeScreen}
          aria-label="Close test output"
          {...tip('Close')}
        >
          <Icon icon={X} />
        </button>
      </header>

      {!model && <p className="to-quiet">This agent is not in the office any more.</p>}

      {model && (
        <>
          <div className="to-meta" aria-live="polite">
            <span className="to-result" data-result={model.result}>
              {model.resultText}
            </span>
            {model.ago && <span className="to-ago">{model.ago}</span>}
          </div>
          {model.command && (
            <code className="to-command" title={model.command}>
              {model.command}
            </code>
          )}
          {model.output !== null ? (
            <pre className="to-output" ref={outputRef} tabIndex={0} aria-label="Captured output">
              {model.output}
            </pre>
          ) : (
            model.result !== 'none' && <p className="to-quiet">No output was captured.</p>
          )}
        </>
      )}
    </aside>
  );
}
