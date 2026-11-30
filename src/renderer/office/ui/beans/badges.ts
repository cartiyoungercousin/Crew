import {
  Award,
  CheckCheck,
  Coffee,
  FlaskConical,
  Heart,
  House,
  ListChecks,
  Moon,
  ArrowRightLeft,
  ClipboardCheck,
  Trophy,
  UserPlus,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

export const BADGES: Readonly<Record<string, LucideIcon>> = {
  hire: UserPlus,
  handoff: ArrowRightLeft,
  workflow: Workflow,
  review: ClipboardCheck,
  tasks10: ListChecks,
  tasks100: CheckCheck,
  tasks1000: Trophy,
  owl: Moon,
  heart: Heart,
  house: House,
  green: FlaskConical,
  coffee: Coffee,
  trophy: Trophy,
};

export function badgeIcon(id: string): LucideIcon {
  return BADGES[id] ?? Award;
}
