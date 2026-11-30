import type { QuickReply } from './quickChat';

export const QS_IPC = {
  mode: 'quickstart:chat-mode',
  reply: 'quickstart:chat-reply',
  open: 'quickstart:chat-open',
  close: 'quickstart:chat-close',
  /** quick-chat window -> main: the list has this many rows; resize the window to fit */
  resize: 'quickstart:chat-resize',
  expect: 'quickstart:chat-expect',
  cancel: 'quickstart:chat-cancel',
  shown: 'quickstart:chat-shown',
  // any window -> main (invoke): the open latencies measured so far (numbers only).
  stats: 'quickstart:chat-stats',
  ensureScratch: 'quickstart:scratch',
  defaultParent: 'quickstart:default-parent',
} as const;

export type QuickChatMode = 'bar' | 'reply' | 'hidden';

export interface QuickChatModeMessage {
  mode: QuickChatMode;
  // Set for mode 'reply'.
  reply?: QuickReply;
  openedAt: number;
  seq: number;
}

export interface QuickChatStats {
  // Milliseconds from the hotkey to the painted bar, newest last (at most 50).
  opens: number[];
}

export type ScratchResult =
  | {
      ok: true;
      roomId: string;
      agentId: string;
      // The room or the agent was made by this call.
      created: boolean;
      busy: boolean;
    }
  | { ok: false; error: string };

export interface QuickStartApi {
  chat: {
    open(): Promise<void>;
    close(): void;
    resize(rows: number): void;
    expect(agentId: string): void;
    cancel(agentId: string): void;
    shown(openedAt: number, shownAt: number): void;
    stats(): Promise<QuickChatStats>;
    onMode(listener: (message: QuickChatModeMessage) => void): () => void;
    onReply(listener: (reply: QuickReply) => void): () => void;
  };
  ensureScratch(fresh: boolean): Promise<ScratchResult>;
  // The folder a new project is offered in: the last one used when it is still there, else
  // Documents
  defaultProjectParent(): Promise<string>;
}

export const SCRATCH_ROOM_NAME = 'Scratch';
export const SCRATCH_AGENT_NAME = 'Scratch';
export const SCRATCH_AGENT_ROLE = 'Quick questions';
export const SCRATCH_TEMPLATE = 'scratch';
