import {
  Bell,
  Bot,
  CircleCheck,
  Copy,
  DoorOpen,
  GitBranch,
  GitCommitHorizontal,
  Hand,
  Hourglass,
  Repeat,
  type LucideIcon,
} from 'lucide-react';
import type { StepKind } from '@shared/workflow';

export const KIND_ICON: Record<StepKind, LucideIcon> = {
  agent: Bot,
  check: CircleCheck,
  gate: Hand,
  condition: GitBranch,
  fanout: Copy,
  loop: Repeat,
  wait: Hourglass,
  notify: Bell,
  handoff: DoorOpen,
  stage: GitCommitHorizontal,
};

/** The key that adds a kind while an "add step" row is focused */
export const ADD_KEY: Record<StepKind, string> = {
  agent: 'a',
  check: 'c',
  gate: 'g',
  condition: 'i',
  fanout: 'f',
  loop: 'l',
  wait: 'w',
  notify: 'n',
  handoff: 'h',
  stage: 's',
};

export const KIND_FOR_KEY: Record<string, StepKind> = Object.fromEntries(
  Object.entries(ADD_KEY).map(([kind, key]) => [key, kind as StepKind]),
);
