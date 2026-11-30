import { NotesPanel } from '../rooms/NotesPanel';
import { RoomsPanel } from '../rooms/RoomsPanel';
import { WalletPanel } from '../beans/WalletPanel';
import { RoomStylePanel } from '../roomStyle/RoomStylePanel';
import { CollisionCards } from './CollisionCards';
import { ReviewDeskPanel } from './ReviewDeskPanel';
import { TaskInboxPanel } from './TaskInboxPanel';
import { TestOutputPanel } from './TestOutputPanel';

export function ScreensHost() {
  return (
    <>
      <ReviewDeskPanel />
      <TaskInboxPanel />
      <TestOutputPanel />
      <RoomsPanel />
      <NotesPanel />
      <WalletPanel />
      <RoomStylePanel />
      <CollisionCards />
    </>
  );
}
