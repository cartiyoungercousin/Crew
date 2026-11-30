import type { ComponentType } from 'react';
import { FileStack, LayoutDashboard, SquareKanban, Warehouse, type LucideIcon } from 'lucide-react';
import type { ViewId } from '@shared/views';
import { Dashboard } from '../dashboard/Dashboard';
import { DeliverablesBadge, DeliverablesPage } from '../deliverables';
import { RoomBoardPage } from '../workboard/RoomBoardPage';
import { CHATS_HOTKEY, registerChatsView } from '../chats/registerChatsView';

export interface ViewPageProps {
  selectedId: string | null;
  onOpenChat: (agentId: string) => void;
  onFocusInOffice?: ((agentId: string) => void) | undefined;
}

export interface ViewUi {
  icon: LucideIcon;
  Page: ComponentType<ViewPageProps> | null;
  /** A small count drawn on the view's entry in the switcher (the Deliverables' unread count) */
  Badge?: ComponentType;
}

export const VIEW_UI: Readonly<Record<ViewId, ViewUi>> = {
  office: { icon: Warehouse, Page: null },
  board: { icon: SquareKanban, Page: RoomBoardPage },
  // Chats registers itself: one call hands over its icon and page (ui/chats/registerChatsView.ts)
  chats: registerChatsView(),
  deliverables: { icon: FileStack, Page: DeliverablesPage, Badge: DeliverablesBadge },
  dashboard: { icon: LayoutDashboard, Page: Dashboard },
};

export const VIEW_HOTKEYS: Readonly<Partial<Record<ViewId, string>>> = {
  board: 'CommandOrControl+Shift+B',
  chats: CHATS_HOTKEY,
  dashboard: 'CommandOrControl+Shift+D',
};
