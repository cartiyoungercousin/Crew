import { useEffect } from 'react';
import { transitionToRoom } from '../rooms/roomSwitch';
import { useMaybeOffice } from '../useOffice';
import { setRoomMover, startNavigation } from './navStore';

export function NavHost() {
  const office = useMaybeOffice();
  useEffect(() => startNavigation(), []);
  useEffect(() => {
    setRoomMover((roomId) => transitionToRoom(office, roomId));
    return () => setRoomMover(null);
  }, [office]);
  return null;
}
