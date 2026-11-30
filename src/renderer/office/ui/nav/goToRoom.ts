import { setCurrentRoomId } from '../../../shared/roomStores';
import type { OfficeController } from '../../OfficeController';
import { getView } from '../dashboard/monitorView';
import { transitionToRoom } from '../rooms/roomSwitch';
import { isCoverView } from '@shared/views';

export function goToRoom(office: OfficeController | null, roomId: string): void {
  if (office === null || isCoverView(getView())) setCurrentRoomId(roomId);
  else void transitionToRoom(office, roomId);
}
