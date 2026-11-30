// Which Lucide icon each kind of node and each status gets, and the words for a status.

import {
  Ban,
  BookOpen,
  Check,
  CircleAlert,
  CircleDashed,
  Flag,
  FileText,
  Gauge,
  GitBranch,
  Globe,
  Hand,
  Layers,
  ListChecks,
  Loader,
  MessageCircle,
  MessageSquareText,
  Minimize2,
  Pencil,
  Search,
  ShieldAlert,
  SquareTerminal,
  StickyNote,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { FlowIcon, FlowStatus } from '@shared/runGraph';
import type { RunOutcome } from '@shared/runRecord';

export const NODE_ICON: Readonly<Record<FlowIcon, LucideIcon>> = {
  prompt: MessageSquareText,
  read: FileText,
  edit: Pencil,
  command: SquareTerminal,
  web: Globe,
  search: Search,
  helper: GitBranch,
  plan: ListChecks,
  other: Wrench,
  ask: Hand,
  message: MessageCircle,
  error: CircleAlert,
  compaction: Minimize2,
  limit: Gauge,
  note: StickyNote,
  instructions: BookOpen,
  group: Layers,
  end: Flag,
};

/** The small mark at the end of a node. Neutral nodes have none. */
export const STATUS_ICON: Readonly<Record<FlowStatus, LucideIcon | null>> = {
  ok: Check,
  failed: X,
  running: Loader,
  waiting: Hand,
  cut: CircleDashed,
  denied: Ban,
  blocked: ShieldAlert,
  neutral: null,
};

export const STATUS_WORDS: Readonly<Record<FlowStatus, string>> = {
  ok: 'Done',
  failed: 'Failed',
  running: 'Running',
  waiting: 'Waiting for you',
  cut: 'Never finished',
  denied: 'You said no',
  blocked: 'Stopped by a guard rule',
  neutral: '',
};

export const OUTCOME_ICON: Readonly<Record<RunOutcome, LucideIcon>> = {
  done: Check,
  error: X,
  denied: Ban,
  stopped: CircleDashed,
  interrupted: CircleDashed,
  running: Loader,
};
