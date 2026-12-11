/**
 * What the lab tells the student about the scene (ADR-0017):
 * - `impossible` — «так быть не может»: the run is blocked and the reason is shown;
 * - `accident` — shown on the scene (a lamp burns out, a thread breaks); the broken element
 *   stays broken and the model recomputes without it;
 * - `note` — a yellow note that the textbook formula is inexact here.
 * The text is the i18n key `labs.kit.issue.<key>` with `vars` substituted.
 */
export type IssueKind = 'impossible' | 'accident' | 'note';

export interface Issue {
  kind: IssueKind;
  key: string;
  vars?: Record<string, number | string>;
  /** Id of the element the issue is about (to highlight it). */
  at?: string;
}

export const isBlocked = (issues: readonly Issue[]) => issues.some((i) => i.kind === 'impossible');

export const issue = (kind: IssueKind, key: string, vars?: Issue['vars'], at?: string): Issue => ({
  kind,
  key,
  ...(vars ? { vars } : {}),
  ...(at ? { at } : {}),
});
