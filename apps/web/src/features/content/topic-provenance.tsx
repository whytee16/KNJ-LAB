import { getFormatter, getTranslations } from 'next-intl/server';

/**
 * Source and review status of a published topic (pipeline step «Публикация», ADR-0016):
 * where the material comes from and whether a teacher has checked this exact text, by hand or
 * by approving the topic after the automatic check (ADR-0018).
 */
export async function TopicProvenance({
  source,
  checkedAt,
  checkedMethod = null,
}: {
  source: string | null;
  checkedAt: string | null;
  checkedMethod?: string | null;
}) {
  const t = await getTranslations('topic.provenance');
  const format = await getFormatter();
  return (
    <dl
      className="mt-8 flex max-w-3xl flex-wrap gap-x-6 gap-y-1 border-t border-border pt-4 text-sm text-text-muted"
      data-testid="topic-provenance"
    >
      <div className="flex gap-1.5">
        <dt>{t('source')}:</dt>
        <dd className="text-text">{source ?? t('sourceMissing')}</dd>
      </div>
      <div className="flex gap-1.5">
        <dt>{t('review')}:</dt>
        <dd className={checkedAt ? 'text-success' : undefined}>
          {checkedAt
            ? t(checkedMethod === 'bundle' ? 'checkedBundle' : 'checked', {
                date: format.dateTime(new Date(checkedAt), {
                  dateStyle: 'long',
                  timeZone: 'Asia/Almaty',
                }),
              })
            : t('notChecked')}
        </dd>
      </div>
    </dl>
  );
}
