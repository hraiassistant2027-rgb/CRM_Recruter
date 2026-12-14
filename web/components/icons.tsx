import {
  Archive,
  GraduationCap,
  Sprout,
  HeartHandshake,
  Snowflake,
  Star,
  Blocks,
  Briefcase,
  Calendar,
  ChartColumn,
  Circle,
  FileText,
  LayoutDashboard,
  ListTodo,
  Mail,
  Settings,
  SquareKanban,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

// Назви іконок зберігаються в БД (menu_items.icon) — тут їхня відповідність компонентам
const ICONS: Record<string, LucideIcon> = {
  'layout-dashboard': LayoutDashboard,
  sprout: Sprout,
  users: Users,
  briefcase: Briefcase,
  kanban: SquareKanban,
  calendar: Calendar,
  'list-todo': ListTodo,
  mail: Mail,
  'user-check': UserCheck,
  'bar-chart-3': ChartColumn,
  'file-text': FileText,
  settings: Settings,
  blocks: Blocks,
  archive: Archive,
  star: Star,
  snowflake: Snowflake,
  'heart-handshake': HeartHandshake,
  'graduation-cap': GraduationCap,
  wallet: Wallet,
};

export function MenuIcon({ name, className }: { name: string | null; className?: string }) {
  const Icon = (name && ICONS[name]) || Circle;
  return <Icon className={className} aria-hidden="true" />;
}
