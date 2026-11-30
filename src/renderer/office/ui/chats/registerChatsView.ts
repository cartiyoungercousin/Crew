// THE registration of the Chats view

import { MessagesSquare } from 'lucide-react';
import type { ViewUi } from '../nav/views';
import { ChatsPage } from './ChatsPage';

export const CHATS_HOTKEY = 'CommandOrControl+Shift+A';

export function registerChatsView(): ViewUi {
  return { icon: MessagesSquare, Page: ChatsPage };
}
