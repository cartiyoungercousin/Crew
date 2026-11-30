export type EmptySpotKind = 'board' | 'dashboard' | 'chats';

export function EmptySpot({ kind }: { kind: EmptySpotKind }) {
  return (
    <svg
      className="empty-spot"
      data-kind={kind}
      viewBox="0 0 132 76"
      aria-hidden="true"
      focusable="false"
    >
      <ellipse className="es-shadow" cx="66" cy="70" rx="58" ry="5" />
      {kind === 'board' && <BoardSpot />}
      {kind === 'dashboard' && <DashboardSpot />}
      {kind === 'chats' && <ChatsSpot />}
    </svg>
  );
}

/** A corkboard waiting for its first cards: two empty places, one sticky note pinned up ready */
function BoardSpot() {
  return (
    <g>
      <rect className="es-frame" x="18" y="6" width="96" height="60" rx="7" />
      <rect className="es-cork" x="24" y="12" width="84" height="48" rx="4" />
      <rect className="es-slot" x="30" y="18" width="22" height="16" rx="3" />
      <rect className="es-slot" x="30" y="38" width="22" height="16" rx="3" />
      <rect className="es-slot" x="56" y="18" width="22" height="16" rx="3" />
      <g className="es-note">
        <rect className="es-sticky" x="80" y="22" width="22" height="22" rx="3" />
        <path className="es-line" d="M85 31h12M85 36h8" />
        <circle className="es-pin" cx="91" cy="23" r="3" />
      </g>
    </g>
  );
}

/** A chart that has not started yet: a baseline, three short bars and a sprout coming up beside them */
function DashboardSpot() {
  return (
    <g>
      <rect className="es-paper" x="16" y="8" width="100" height="58" rx="7" />
      <path className="es-axis" d="M28 56h76" />
      <rect className="es-bar es-bar-a" x="34" y="48" width="12" height="8" rx="2" />
      <rect className="es-bar es-bar-b" x="52" y="44" width="12" height="12" rx="2" />
      <rect className="es-bar es-bar-c" x="70" y="50" width="12" height="6" rx="2" />
      <g className="es-sprout">
        <path className="es-stem" d="M95 56c0-8 0-14 1-20" />
        <path className="es-leaf" d="M96 42c-7-1-11-6-11-12 7 1 11 5 11 12Z" />
        <path className="es-leaf es-leaf-dark" d="M96 38c1-7 6-11 12-11-1 7-5 11-12 11Z" />
      </g>
      <path className="es-line es-faint" d="M28 18h28M28 25h18" />
    </g>
  );
}

function ChatsSpot() {
  return (
    <g>
      <path
        className="es-bubble-back"
        d="M70 10h36a8 8 0 0 1 8 8v14a8 8 0 0 1-8 8h-4l2 8-10-8H70a8 8 0 0 1-8-8V18a8 8 0 0 1 8-8Z"
      />
      <path className="es-line" d="M72 21h28M72 29h18" />
      <path
        className="es-bubble"
        d="M26 26h40a8 8 0 0 1 8 8v16a8 8 0 0 1-8 8H40l-12 9 2-9h-4a8 8 0 0 1-8-8V34a8 8 0 0 1 8-8Z"
      />
      <circle className="es-dot es-dot-a" cx="35" cy="42" r="3" />
      <circle className="es-dot es-dot-b" cx="46" cy="42" r="3" />
      <circle className="es-dot es-dot-c" cx="57" cy="42" r="3" />
    </g>
  );
}
