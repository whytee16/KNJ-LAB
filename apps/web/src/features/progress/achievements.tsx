import type { Locale } from '@knj/i18n';
import { cn } from '@knj/ui';
import {
  Award,
  CalendarCheck,
  CalendarDays,
  CircleCheckBig,
  Flag,
  ListChecks,
  type LucideIcon,
  Medal,
  Sigma,
  Atom,
  Shapes,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AchievementCode, StudentProgress } from './schema';

const icons: Record<AchievementCode, LucideIcon> = {
  tasks_10: Flag,
  tasks_100: ListChecks,
  tasks_500: Medal,
  streak_7: CalendarDays,
  streak_30: CalendarCheck,
  perfect_test: CircleCheckBig,
  first_mastery: Award,
  master_algebra: Sigma,
  master_geometry: Shapes,
  master_physics: Atom,
};

/** All achievements: earned ones with the date, the rest with the condition. */
export function Achievements({
  items,
  locale,
}: {
  items: StudentProgress['achievements'];
  locale: Locale;
}) {
  const t = useTranslations('progress.achievements');
  const fmt = new Intl.DateTimeFormat(locale === 'kk' ? 'kk-KZ' : 'ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Almaty',
  });
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {items.map(({ code, earnedAt }) => {
        const Icon = icons[code];
        return (
          <li
            key={code}
            data-testid={`achievement-${code}`}
            data-earned={earnedAt ? 'true' : 'false'}
            className={cn(
              'flex items-start gap-3 rounded-lg border p-4 lg:flex-col',
              earnedAt ? 'border-border/70 bg-surface shadow-card' : 'border-dashed border-border',
            )}
          >
            <span
              className={cn(
                'grid size-10 shrink-0 place-items-center rounded-full',
                earnedAt ? 'bg-accent/10 text-accent' : 'bg-surface-muted text-text-muted',
              )}
            >
              <Icon aria-hidden="true" size={20} strokeWidth={1.75} />
            </span>
            <span className="flex flex-col gap-0.5">
              <span className={cn('text-sm font-semibold', !earnedAt && 'text-text-muted')}>
                {t(`${code}.title`)}
              </span>
              <span className="text-xs text-text-muted">
                {earnedAt
                  ? t('earned', { date: fmt.format(new Date(earnedAt)) })
                  : t(`${code}.rule`)}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
