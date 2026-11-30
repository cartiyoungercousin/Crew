import { useState } from 'react';
import { openNewAgent } from './newAgentState';
import { OneBoxInput } from './onebox/OneBoxInput';
import { openStart } from './onebox/oneBoxState';

export function EmptyOffice({ roomName = null }: { roomName?: string | null }) {
  const [idea, setIdea] = useState('');
  return (
    <div className="empty-office">
      <section className="empty-card" aria-label="The office is empty">
        <svg
          className="empty-art"
          viewBox="0 0 240 150"
          role="img"
          aria-label="An empty desk, a chair pulled out, and a sticky note that says hiring"
        >
          <ellipse className="ea-shadow" cx="120" cy="136" rx="104" ry="11" />
          {/* window */}
          <g className="ea-window">
            <rect x="150" y="12" width="64" height="54" rx="9" />
            <path d="M182 12v54M150 39h64" />
          </g>
          <path className="ea-curtain" d="M146 10c8 6 8 22 0 30M218 10c-8 6-8 22 0 30" />
          {/* plant */}
          <g className="ea-plant">
            <path className="ea-leaf-dark" d="M209 110c-14-4-18-20-12-30 8 6 14 16 12 30Z" />
            <path className="ea-leaf" d="M209 110c4-14 14-22 24-24-1 12-8 22-24 24Z" />
            <path className="ea-leaf" d="M209 110c-2-18 2-32 10-40 4 14 0 30-10 40Z" />
            <path className="ea-pot" d="M196 110h26l-4 24h-18Z" />
          </g>
          {/* desk */}
          <g className="ea-desk">
            <rect className="ea-leg" x="42" y="96" width="9" height="40" rx="3" />
            <rect className="ea-leg" x="141" y="96" width="9" height="40" rx="3" />
            <rect className="ea-top" x="30" y="84" width="132" height="14" rx="6" />
          </g>
          {/* a monitor that is asleep */}
          <g className="ea-monitor">
            <rect className="ea-frame" x="58" y="36" width="56" height="42" rx="7" />
            <rect className="ea-screen" x="65" y="43" width="42" height="28" rx="3" />
            <path className="ea-zz" d="M80 52h8l-8 8h8" />
            <path className="ea-zz ea-zz-small" d="M92 58h5l-5 5h5" />
            <rect className="ea-frame" x="78" y="78" width="16" height="6" rx="2" />
          </g>
          {/* sticky note */}
          <g className="ea-note">
            <rect className="ea-sticky" x="122" y="50" width="42" height="34" rx="4" />
            <text x="143" y="72" textAnchor="middle">
              Hiring!
            </text>
          </g>
          {/* mug */}
          <g className="ea-mug">
            <rect className="ea-cup" x="40" y="70" width="14" height="14" rx="4" />
            <path className="ea-handle" d="M54 74h3a3 3 0 0 1 0 7h-3" />
            <path className="ea-steam ea-steam-a" d="M44 66c-3-3 3-5 0-9" />
            <path className="ea-steam ea-steam-b" d="M50 66c-3-3 3-5 0-9" />
          </g>
          {/* chair, pulled out */}
          <g className="ea-chair">
            <path className="ea-chair-back" d="M96 98c-6 0-10 4-10 10v6h38v-6c0-6-4-10-10-10Z" />
            <rect className="ea-seat" x="82" y="114" width="46" height="11" rx="5.5" />
            <path className="ea-stem" d="M105 125v8M92 136h26" />
          </g>
          {/* a question hovering over the chair */}
          <g className="ea-ask">
            <path
              className="ea-bubble"
              d="M10 32a16 12 0 0 1 32 0 16 12 0 0 1-16 12h-3l-6 6 1-7a16 12 0 0 1-8-11Z"
            />
            <text x="26" y="37" textAnchor="middle">
              ?
            </text>
          </g>
        </svg>
        <h2>{roomName ? `${roomName} is empty` : 'It’s quiet in here'}</h2>
        <p className="muted">Start with an idea, or hire an agent to give it a desk.</p>
        <div className="empty-onebox">
          <OneBoxInput
            value={idea}
            onChange={setIdea}
            onSubmit={(sentence) => openStart({ sentence, phase: 'sheet' })}
          />
        </div>
        <span className="empty-or">or</span>
        <div className="empty-pair">
          <button type="button" className="secondary" onClick={openNewAgent}>
            Hire an agent
          </button>
          <button type="button" className="ghost" onClick={() => openStart()}>
            More ways to start
          </button>
        </div>
      </section>
    </div>
  );
}
