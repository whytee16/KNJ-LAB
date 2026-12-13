'use client';

import { cn } from '@knj/ui';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import type { AppRole } from '@/server/redirects';
import { activeHref, shellNav } from './nav-items';

/** Vertical navigation of the signed-in area: icon + label, the current page on a dark pill. */
export function SidebarNav({ role, className }: { role: AppRole; className?: string }) {
  const t = useTranslations();
  const pathname = usePathname();
  const sections = shellNav(role);
  const current = activeHref(pathname, sections);
  return (
    <nav aria-label={t('shell.sidebar')} className={cn('flex flex-col gap-6', className)}>
      {sections.map((section) => (
        <div key={section.key}>
          <p className="px-4 pb-2 text-xs font-medium text-text-muted">
            {t(`shell.${section.key}`)}
          </p>
          <ul className="flex flex-col gap-1">
            {section.items.map(({ href, label, icon: Icon }) => {
              const active = href === current;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center gap-3 rounded-full px-4 text-sm font-medium transition-colors duration-150',
                      active
                        ? 'bg-ink text-ink-text shadow-card'
                        : 'text-text-muted hover:bg-surface hover:text-text',
                    )}
                  >
                    <Icon aria-hidden="true" size={18} strokeWidth={1.75} className="shrink-0" />
                    <span className="truncate">{t(label)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
