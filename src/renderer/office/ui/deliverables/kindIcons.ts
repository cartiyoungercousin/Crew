// One icon per kind of deliverable (Lucide, like every icon in Crew)

import {
  ChartNoAxesColumn,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Presentation,
  ScrollText,
  Table2,
  type LucideIcon,
} from 'lucide-react';
import type { DeliverableItem, DeliverableKind } from '@shared/deliverables/types';

export const KIND_ICON: Readonly<Record<DeliverableKind, LucideIcon>> = {
  report: ScrollText,
  document: FileText,
  image: ImageIcon,
  video: Film,
  audio: Music,
  data: Table2,
};

export function iconOf(item: Pick<DeliverableItem, 'kind' | 'ext'>): LucideIcon {
  if (item.ext === 'pptx') return Presentation;
  if (item.ext === 'xlsx') return ChartNoAxesColumn;
  return KIND_ICON[item.kind];
}
