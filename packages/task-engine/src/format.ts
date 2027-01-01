import { evalNumber } from './expr.ts';

export type EngineLocale = 'ru' | 'kk';

/** Formats a number for display: decimal comma for ru/kk, no float noise. */
export function formatNumber(value: number, _locale: EngineLocale = 'ru'): string {
  const rounded = Math.round(value * 1e9) / 1e9;
  const s = String(rounded);
  return s.replace('-', '−').replace('.', ',');
}

/** Same, but safe inside LaTeX math: `{,}` keeps KaTeX from adding a space after the comma. */
export function formatNumberLatex(value: number): string {
  const rounded = Math.round(value * 1e9) / 1e9;
  return String(rounded).replace('.', '{,}');
}

/**
 * Replaces `{{name}}` with parameter values. Inside `$…$` / `$$…$$` math the LaTeX-safe format
 * is used, outside the plain one.
 */
export function substitute(
  text: string,
  params: Record<string, number>,
  locale: EngineLocale,
): string {
  let out = '';
  let inMath = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\\' && text[i + 1] === '$') {
      out += '\\$';
      i++;
      continue;
    }
    if (ch === '$') {
      inMath = !inMath;
      if (text[i + 1] === '$') {
        out += '$$';
        i++;
        continue;
      }
      out += '$';
      continue;
    }
    if (ch === '{' && text[i + 1] === '{') {
      const end = text.indexOf('}}', i + 2);
      if (end > 0) {
        const key = text.slice(i + 2, end).trim();
        if (key in params) {
          const v = params[key]!;
          out = inMath ? withMathValue(out, v, text[end + 2]) : out + formatNumber(v, locale);
          i = end + 1;
          continue;
        }
      }
    }
    out += ch;
  }
  return out;
}

/**
 * Appends a value inside math so that the expression reads naturally:
 * `x + {{b}}` with b = −3 gives `x - 3`, `x - {{b}}` gives `x + 3`, `2 \\cdot {{b}}` gives
 * `2 \\cdot (-3)`, and a coefficient ±1 before a letter or a bracket is written as `x` / `-x`.
 */
function withMathValue(out: string, v: number, next: string | undefined): string {
  let s = formatNumberLatex(v);
  const trimmed = out.trimEnd();
  const gap = out.slice(trimmed.length);
  if (v < 0 && /\\(cdot|times)$/.test(trimmed)) return `${out}(${s})`;
  if (Math.abs(v) === 1 && next !== undefined && /[a-zA-Z(]/.test(next)) s = v < 0 ? '-' : '';
  if (v < 0) {
    const last = trimmed[trimmed.length - 1];
    const head = trimmed.slice(0, -1).trimEnd();
    const prev = head[head.length - 1];
    if ((last === '+' || last === '-') && prev !== '+' && prev !== '-') {
      // A unary minus (at the start, after `=`, an opening bracket…) simply cancels.
      if (last === '-' && (prev === undefined || /[=(\[{,;:<>$]/.test(prev)))
        return head + (head.length < trimmed.length - 1 ? ' ' : '') + s.slice(1);
      return `${trimmed.slice(0, -1)}${last === '+' ? '-' : '+'}${gap}${s.slice(1)}`;
    }
  }
  return out + s;
}

/** The key of a number task inside its solution: `{{ans}}`, and in expressions the exact value. */
export interface SolutionAnswer {
  exact: number;
  decimals?: number;
}

const BRACKETED = /\{\{\s*\(([^{}|]+)\)\s*\}\}/g;
const COMPUTED = /\{\{\s*([=~])\s*([^{}|]+?)\s*(?:\|\s*(\d)\s*)?\}\}/g;

/**
 * Text of a solution: besides `{{name}}` it may hold steps computed from the parameters, so that the
 * worked numbers always belong to the variant the student got:
 * - `{{= n - 1}}` — the value (rounded with `{{= x | 2}}`);
 * - `{{~ u / r | 2}}` — inside math, the value with its sign: `= 2` when exact, `\\approx 1{,}33`
 *   when rounded (2 decimals unless given);
 * - `{{(a)}}` — the value, in brackets when it is negative: `8 - {{(a)}}` gives `8 - 3`, `8 - (-3)`;
 * - `{{ans}}` and `{{~ ans}}` — the answer key, rounded as the task asks.
 */
export function substituteSolution(
  text: string,
  params: Record<string, number>,
  locale: EngineLocale,
  answer?: SolutionAnswer,
): string {
  const scope: Record<string, number> = { ...params };
  if (answer) scope.ans = answer.exact;
  const values: Record<string, number> = { ...params };
  if (answer) values.ans = roundTo(answer.exact, answer.decimals ?? 9);
  let n = 0;
  const bracketed = text.replace(BRACKETED, (_, expr: string) => {
    const name = `computed_${n++}`;
    values[name] = evalNumber(expr, scope);
    return values[name] < 0 ? `({{${name}}})` : `{{${name}}}`;
  });
  const prepared = bracketed.replace(COMPUTED, (_, kind: string, expr: string, digits?: string) => {
    const exact = evalNumber(expr, scope);
    const places =
      digits !== undefined
        ? Number(digits)
        : expr === 'ans' && answer
          ? (answer.decimals ?? 9)
          : kind === '~'
            ? 2
            : 9;
    const shown = roundTo(exact, places);
    const name = `computed_${n++}`;
    values[name] = shown;
    if (kind === '=') return `{{${name}}}`;
    const same = Math.abs(shown - exact) <= 1e-9 * Math.max(1, Math.abs(exact));
    return `${same ? '=' : '\\approx'} {{${name}}}`;
  });
  return substitute(prepared, values, locale);
}

function roundTo(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** Names used as `{{name}}` in a text (for validation). */
export function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g)].map((m) => m[1]!);
}
