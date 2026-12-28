import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { mailConfigured, sendNotice, type MailKind } from './mailer';
import { applyEvent } from './payments/apply';
import { reconcile, type OpenOrder } from './payments/process';
import { configuredProvider } from './payments/registry';

export interface DailyResult {
  reports: number;
  reportMails: number;
  reminderMails: number;
  mailErrors: number;
  reconciled: number;
  reconcileErrors: number;
}

/** Parents of a student: address and language. E-mails live in auth.users only. */
async function parentsOf(studentId: string) {
  const admin = createAdminClient();
  const { data: links, error } = await admin
    .from('parent_student_links')
    .select('parent_id')
    .eq('student_id', studentId)
    .eq('status', 'active');
  if (error) throw new Error(`parents query failed: ${error.message}`);
  const parents = [];
  for (const { parent_id } of links ?? []) {
    const [{ data: auth }, { data: profile }] = await Promise.all([
      admin.auth.admin.getUserById(parent_id),
      admin.from('profiles').select('locale').eq('id', parent_id).single(),
    ]);
    if (auth.user?.email && profile)
      parents.push({ email: auth.user.email, locale: profile.locale });
  }
  return parents;
}

/**
 * Everything that happens by the calendar. Safe to run at any time and more than once: reports are
 * unique per period, a notice is marked only after it was sent, payment events apply once.
 * Access itself does not depend on this job: it is checked by date on every request.
 */
export async function runDaily(): Promise<DailyResult> {
  const admin = createAdminClient();
  const result: DailyResult = {
    reports: 0,
    reportMails: 0,
    reminderMails: 0,
    mailErrors: 0,
    reconciled: 0,
    reconcileErrors: 0,
  };

  const { data: created, error } = await admin.rpc('generate_parent_reports');
  if (error) throw new Error(`report generation failed: ${error.message}`);
  const { error: purgeError } = await admin.rpc('purge_rate_limits');
  if (purgeError) console.error(`rate limit cleanup failed: ${purgeError.message}`);
  const { error: signalsError } = await admin.rpc('purge_answer_signals');
  if (signalsError) console.error(`answer signals cleanup failed: ${signalsError.message}`);
  result.reports = created ?? 0;

  if (mailConfigured()) {
    /** True when every parent got the letter; otherwise the next run tries again. */
    const notify = async (studentId: string, kind: MailKind, path: string) => {
      try {
        for (const p of await parentsOf(studentId)) await sendNotice(p.email, kind, p.locale, path);
        return true;
      } catch (e) {
        // The message may contain an address: only the kind goes to the log.
        console.error(`mail "${kind}" failed: ${e instanceof Error ? e.name : 'unknown error'}`);
        result.mailErrors += 1;
        return false;
      }
    };
    const { data: reports } = await admin
      .from('parent_reports')
      .select('id, student_id')
      .is('notified_at', null)
      .order('created_at')
      .limit(500);
    for (const r of reports ?? []) {
      if (!(await notify(r.student_id, 'report', `/parent/reports/${r.id}`))) continue;
      await admin
        .from('parent_reports')
        .update({ notified_at: new Date().toISOString() })
        .eq('id', r.id);
      result.reportMails += 1;
    }
    const { data: due } = await admin.rpc('due_pass_reminders');
    for (const d of due ?? []) {
      const kind = d.kind === 'soon' ? 'passSoon' : 'passLastDay';
      if (!(await notify(d.student_id, kind, '/parent/billing'))) continue;
      await admin
        .from('entitlement_reminders')
        .insert({ entitlement_id: d.entitlement_id, kind: d.kind });
      result.reminderMails += 1;
    }
  }

  const provider = configuredProvider();
  if (provider) {
    const { data: open } = await admin
      .from('orders')
      .select('id, provider_payment_id')
      .eq('method', provider.code)
      .eq('status', 'pending')
      .not('provider_payment_id', 'is', null)
      .limit(500);
    const r = await reconcile(provider, (open ?? []) as OpenOrder[], applyEvent);
    result.reconciled = r.applied;
    result.reconcileErrors = r.failed;
  }
  return result;
}
