import {
  BookOpen,
  CreditCard,
  Scale,
  ClipboardCheck,
  Eye,
  FileText,
  FlaskConical,
  House,
  ListChecks,
  type LucideIcon,
  Map,
  MessageSquareWarning,
  Sigma,
  Target,
  UserRound,
  Users,
} from 'lucide-react';
import { REVIEW_ROLES, STUDIO_ROLES, type AppRole } from '@/server/redirects';

type StudioSection =
  | 'topics'
  | 'tasks'
  | 'tests'
  | 'labs'
  | 'reports'
  | 'formulas'
  | 'curriculum'
  | 'users'
  | 'signals'
  | 'billing'
  | 'legal';

export interface ShellNavItem {
  href: string;
  /** Message key from the root namespace. */
  label:
    | 'nav.learn'
    | 'nav.labs'
    | 'nav.reference'
    | 'shell.dashboard'
    | 'shell.practice'
    | 'shell.tests'
    | 'shell.account'
    | 'shell.billing'
    | `studio.nav.${StudioSection}`;
  icon: LucideIcon;
}

export interface ShellNavSection {
  /** `shell.*` key of the group heading. */
  key: 'main' | 'studio' | 'personal';
  items: ShellNavItem[];
}

const learning: ShellNavItem[] = [
  { href: '/learn', label: 'nav.learn', icon: BookOpen },
  { href: '/labs', label: 'nav.labs', icon: FlaskConical },
  { href: '/reference', label: 'nav.reference', icon: Sigma },
];

/** Sidebar sections for a signed-in role. Pages still check access on the server. */
export function shellNav(role: AppRole): ShellNavSection[] {
  const personal: ShellNavSection = {
    key: 'personal',
    items: [{ href: '/account', label: 'shell.account', icon: UserRound }],
  };
  if (role === 'student') {
    return [
      {
        key: 'main',
        items: [
          { href: '/app', label: 'shell.dashboard', icon: House },
          { href: '/app/practice', label: 'shell.practice', icon: Target },
          ...learning,
          { href: '/app/tests', label: 'shell.tests', icon: ClipboardCheck },
        ],
      },
      personal,
    ];
  }
  if (role === 'parent') {
    return [
      {
        key: 'main',
        items: [
          { href: '/parent', label: 'shell.dashboard', icon: House },
          { href: '/parent/billing', label: 'shell.billing', icon: CreditCard },
          ...learning,
        ],
      },
      personal,
    ];
  }
  if (STUDIO_ROLES.includes(role)) {
    return [
      {
        key: 'studio',
        items: [
          { href: '/studio', label: 'studio.nav.topics', icon: FileText },
          { href: '/studio/tasks', label: 'studio.nav.tasks', icon: ListChecks },
          { href: '/studio/tests', label: 'studio.nav.tests', icon: ClipboardCheck },
          { href: '/studio/labs', label: 'studio.nav.labs', icon: FlaskConical },
          { href: '/studio/reports', label: 'studio.nav.reports', icon: MessageSquareWarning },
          { href: '/studio/formulas', label: 'studio.nav.formulas', icon: Sigma },
          ...(REVIEW_ROLES.includes(role)
            ? [{ href: '/studio/curriculum', label: 'studio.nav.curriculum', icon: Map } as const]
            : []),
          ...(role === 'admin'
            ? [
                { href: '/studio/users', label: 'studio.nav.users', icon: Users } as const,
                { href: '/studio/signals', label: 'studio.nav.signals', icon: Eye } as const,
                { href: '/studio/billing', label: 'studio.nav.billing', icon: CreditCard } as const,
                { href: '/studio/legal', label: 'studio.nav.legal', icon: Scale } as const,
              ]
            : []),
        ],
      },
      { key: 'main', items: learning },
      personal,
    ];
  }
  return [{ key: 'main', items: learning }, personal];
}

/** The item whose href is the longest prefix of the current path (so /app/tests wins over /app). */
export function activeHref(pathname: string, sections: ShellNavSection[]): string | undefined {
  let best: string | undefined;
  for (const s of sections) {
    for (const { href } of s.items) {
      const hit = pathname === href || pathname.startsWith(`${href}/`);
      if (hit && (!best || href.length > best.length)) best = href;
    }
  }
  return best;
}
