import 'server-only';
import type { PromptLab, TaskPrompt } from '@knj/task-engine';
import { renderMarkdown } from '@/lib/content/markdown';
import { createAdminClient } from '@/lib/supabase/admin';

export interface LabTask {
  instanceId: string;
  statementHtml: string;
  link: PromptLab;
  /** The student has answered this task in the trainer: the lab may show the asked value. */
  answered: boolean;
}

/**
 * The task a lab was opened from (`?task=`). The numbers come from the stored task instance, never
 * from the URL; only the student who owns the instance gets it, and only for its own lab.
 */
export async function loadLabTask(
  instanceId: string,
  studentId: string,
  code: string,
): Promise<LabTask | null> {
  if (!/^[0-9a-f-]{36}$/i.test(instanceId)) return null;
  const { data } = await createAdminClient()
    .from('task_instances')
    .select('id, student_id, prompt, attempt_answers(id)')
    .eq('id', instanceId)
    .maybeSingle();
  if (!data || data.student_id !== studentId) return null;
  const prompt = data.prompt as unknown as TaskPrompt;
  if (!prompt.lab || prompt.lab.code !== code) return null;
  return {
    instanceId: data.id,
    statementHtml: (await renderMarkdown(prompt.statement)).html,
    link: prompt.lab,
    answered: Boolean(data.attempt_answers),
  };
}
