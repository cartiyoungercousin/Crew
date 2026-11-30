import { useCurrentRoom } from '../../../shared/roomStores';

export function RoomTransition() {
  const name = useCurrentRoom()?.name ?? null;
  return (
    <p className="rm-live" role="status" aria-live="polite">
      {name === null ? '' : `In ${name}`}
    </p>
  );
}
