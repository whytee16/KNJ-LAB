import 'server-only';
import type { TaskPrompt } from '@knj/task-engine';
import { kitLab } from '@/features/labs/kit/registry';
import { renderMarkdown } from '@/lib/content/markdown';
import { createAdminClient } from '@/lib/supabase/admin';
import type { RenderedPrompt } from './types';

const md = async (s: string) => (await renderMarkdown(s)).html;
const plain = (s: string) =>
  s
    .replace(/\$+/g, '')
    .replace(/\\[a-z]+/gi, '')
    .trim();

/** The lab button is shown only for a published lab of the specification (ADR-0017). */
async function labHref(instanceId: string, prompt: TaskPrompt): Promise<string | undefined> {
  if (!prompt.lab || !kitLab(prompt.lab.code)) return undefined;
  const { data } = await createAdminClient()
    .from('labs')
    .select('id')
    .eq('code', prompt.lab.code)
    .eq('status', 'published')
    .maybeSingle();
  return data ? `/labs/${prompt.lab.code}?task=${instanceId}` : undefined;
}

/** Server-side rendering of a stored prompt (Markdown + KaTeX, sanitized). */
export async function renderPrompt(
  instanceId: string,
  prompt: TaskPrompt,
): Promise<RenderedPrompt> {
  return {
    instanceId,
    type: prompt.type,
    statementHtml: await md(prompt.statement),
    options: prompt.options
      ? await Promise.all(prompt.options.map(async (o) => ({ id: o.id, html: await md(o.text) })))
      : undefined,
    left: prompt.left
      ? await Promise.all(prompt.left.map(async (o) => ({ id: o.id, html: await md(o.text) })))
      : undefined,
    right: prompt.right
      ? await Promise.all(
          prompt.right.map(async (o) => ({
            id: o.id,
            html: await md(o.text),
            text: plain(o.text),
          })),
        )
      : undefined,
    unit: prompt.unit,
    decimals: prompt.decimals,
    variables: prompt.variables,
    hintsHtml: await Promise.all(prompt.hints.map(md)),
    figure: prompt.figure,
    labHref: await labHref(instanceId, prompt),
  };
}
