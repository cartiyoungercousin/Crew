// one icon per kind of requested file (Lucide, like every icon in Crew).

import {
  Clapperboard,
  File as FileIcon,
  FileText,
  Image as ImageIcon,
  Presentation,
  ScrollText,
  Shapes,
  Table2,
  type LucideIcon,
} from 'lucide-react';
import type { RequestType } from '@shared/deliverableRequests/types';

export const TYPE_ICON: Readonly<Record<RequestType, LucideIcon>> = {
  report: ScrollText,
  document: FileText,
  table: Table2,
  picture: ImageIcon,
  pdf: FileIcon,
  page: Presentation,
  video: Clapperboard,
  other: Shapes,
};
