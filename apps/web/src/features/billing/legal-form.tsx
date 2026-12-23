'use client';

import { CheckboxField, SelectField, TextField } from '@knj/ui';
import { useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { FormAlert } from '@/features/forms/form-alert';
import { idle } from '@/features/forms/form-state';
import { SubmitButton } from '@/features/forms/submit-button';
import { publishLegal } from './studio-actions';
import { TextAreaField } from './text-area-field';

const TYPES = ['offer', 'pd_processing', 'child_pd_processing', 'terms'] as const;

export function LegalForm() {
  const t = useTranslations('studio.legal');
  const [state, action] = useActionState(publishLegal, idle);
  const v = state.values ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      <SelectField
        // React resets an uncontrolled select after an action; the key restores the choice.
        key={v.type ?? 'type'}
        name="type"
        label={t('type')}
        defaultValue={v.type}
        options={TYPES.map((x) => ({ value: x, label: t(`types.${x}`) }))}
      />
      <TextField
        name="version"
        label={t('version')}
        hint={t('versionHint')}
        defaultValue={v.version}
      />
      <TextField name="ruTitle" label={t('ruTitle')} defaultValue={v.ruTitle} />
      <TextAreaField
        name="ruBody"
        label={t('ruBody')}
        hint={t('bodyHint')}
        rows={12}
        defaultValue={v.ruBody}
      />
      <TextField name="kkTitle" label={t('kkTitle')} defaultValue={v.kkTitle} />
      <TextAreaField name="kkBody" label={t('kkBody')} rows={6} defaultValue={v.kkBody} />
      <CheckboxField name="approved" label={t('approved')} />
      <FormAlert state={state} />
      <SubmitButton className="self-start">{t('publish')}</SubmitButton>
    </form>
  );
}
