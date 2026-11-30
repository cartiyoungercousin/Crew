const ROWS = [
  { bar: 'var(--accent-sky)', state: 'working', width: 50 },
  { bar: 'var(--accent-coral)', state: 'waiting', width: 38 },
  { bar: 'var(--accent-mint)', state: 'done', width: 44 },
  { bar: 'var(--accent-butter)', state: 'idle', width: 30 },
  { bar: 'var(--accent-periwinkle)', state: 'working', width: 56 },
] as const;

/** The operations console in miniature */
export function ProPreview({ className }: { className?: string }) {
  return (
    <svg
      className={`mp-svg mp-pro${className ? ` ${className}` : ''}`}
      data-pro-preview=""
      viewBox="0 0 280 160"
      role="img"
      aria-label="Preview of Professional mode: a command bar, a table of agents with their status, and a side panel"
    >
      <rect className="pp-bg" x="0" y="0" width="280" height="160" />
      {/* command bar */}
      <rect className="pp-panel" x="0" y="0" width="280" height="17" />
      <rect className="pp-rule" x="0" y="17" width="280" height="1" />
      <rect className="pp-text" x="7" y="6" width="22" height="5" />
      {[44, 76, 104, 128].map((x) => (
        <rect key={x} className="pp-text2" x={x} y="7" width={x === 44 ? 24 : 18} height="3" />
      ))}
      <rect className="pp-signal" x="246" y="5" width="26" height="7" />
      {/* indicator strip */}
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <rect className="pp-text3" x={8 + i * 36} y="24" width="18" height="2.5" />
          <rect
            className={i === 1 ? 'pp-signal' : 'pp-text'}
            x={8 + i * 36}
            y="30"
            width={i === 1 ? 10 : 14}
            height="8"
          />
          {i > 0 && <rect className="pp-rule" x={i * 36 + 2} y="22" width="1" height="19" />}
        </g>
      ))}
      <rect className="pp-rule" x="0" y="44" width="190" height="1" />
      {/* table head */}
      <rect className="pp-sunken" x="0" y="45" width="190" height="9" />
      {[8, 50, 94, 128, 168].map((x) => (
        <rect key={x} className="pp-text3" x={x} y="48.5" width="16" height="2.4" />
      ))}
      {/* rows */}
      {ROWS.map((row, i) => {
        const y = 55 + i * 19;
        return (
          <g key={i}>
            <rect x="0" y={y} width="3" height="18" style={{ fill: row.bar }} />
            <rect className="pp-raised" x="8" y={y + 4} width="10" height="10" />
            <rect className="pp-text" x="23" y={y + 5} width={row.width * 0.55} height="3.5" />
            <rect className="pp-text3" x="23" y={y + 11} width="20" height="2.2" />
            <rect className={`pp-state pp-${row.state}`} x="50" y={y + 6} width="6" height="6" />
            <rect className="pp-text2" x="60" y={y + 7} width="26" height="3" />
            <rect className="pp-text2" x="94" y={y + 7} width={row.width * 0.55} height="3" />
            <rect className="pp-text3" x="168" y={y + 7} width="14" height="3" />
            <rect className="pp-rule" x="0" y={y + 18} width="190" height="1" />
          </g>
        );
      })}
      {/* side panel: a chat */}
      <rect className="pp-rule" x="190" y="18" width="1" height="142" />
      <rect className="pp-panel" x="191" y="18" width="89" height="142" />
      <rect className="pp-text" x="198" y="25" width="30" height="4" />
      <rect className="pp-text3" x="198" y="32" width="42" height="2.4" />
      <rect className="pp-rule" x="191" y="40" width="89" height="1" />
      <rect className="pp-raised" x="198" y="47" width="70" height="16" />
      <rect className="pp-text2" x="202" y="52" width="55" height="2.4" />
      <rect className="pp-text2" x="202" y="57" width="38" height="2.4" />
      <rect className="pp-signal-line" x="198" y="70" width="70" height="26" />
      <rect className="pp-text" x="202" y="75" width="40" height="3" />
      <rect className="pp-allow" x="202" y="84" width="24" height="8" />
      <rect className="pp-deny" x="230" y="84" width="24" height="8" />
      <rect className="pp-sunken pp-input" x="198" y="144" width="76" height="10" />
    </svg>
  );
}

// The illustrated office in miniature: a wall, a window, a floor, a few desks and round little
// characters.
export function CrewPreview({ className }: { className?: string }) {
  return (
    <svg
      className={`mp-svg mp-crew${className ? ` ${className}` : ''}`}
      data-crew-preview=""
      viewBox="0 0 280 160"
      role="img"
      aria-label="Preview of Crew mode: an illustrated office with agents at their desks"
    >
      <rect x="0" y="0" width="280" height="160" fill="var(--env-wall)" />
      <rect x="0" y="86" width="280" height="74" fill="var(--env-floor)" />
      <rect x="196" y="16" width="62" height="44" rx="4" fill="var(--env-paper)" />
      <rect x="199" y="19" width="56" height="38" rx="3" fill="var(--accent-sky)" opacity="0.55" />
      <rect x="40" y="108" width="88" height="14" rx="5" fill="var(--env-rug)" />
      {[
        { x: 28, c: 'var(--accent-coral)' },
        { x: 98, c: 'var(--accent-mint)' },
        { x: 168, c: 'var(--accent-periwinkle)' },
      ].map(({ x, c }) => (
        <g key={x}>
          <rect x={x} y="84" width="58" height="9" rx="3" fill="var(--env-wood)" />
          <rect x={x + 3} y="93" width="4" height="22" fill="var(--env-wood-dark)" />
          <rect x={x + 51} y="93" width="4" height="22" fill="var(--env-wood-dark)" />
          <rect x={x + 18} y="70" width="22" height="14" rx="2" fill="var(--env-chair)" />
          <circle cx={x + 29} cy="58" r="11" fill={c} />
          <rect x={x + 21} y="66" width="16" height="12" rx="6" fill={c} />
          <circle cx={x + 25.5} cy="56" r="1.6" fill="var(--c-ink)" />
          <circle cx={x + 32.5} cy="56" r="1.6" fill="var(--c-ink)" />
        </g>
      ))}
      <circle cx="244" cy="124" r="9" fill="var(--env-pot)" />
      <ellipse cx="244" cy="110" rx="12" ry="14" fill="var(--env-leaf)" />
    </svg>
  );
}
