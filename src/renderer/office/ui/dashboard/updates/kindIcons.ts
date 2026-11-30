import { ArrowUpRight, Check, Hand, Play, Square, X, type LucideIcon } from 'lucide-react';
import type { UpdateKind } from '@shared/updateBoard';

export const KIND_ICON: Record<UpdateKind, LucideIcon> = {
  needs: Hand,
  started: Play,
  done: Check,
  failed: X,
  stopped: Square,
  review: ArrowUpRight,
};
