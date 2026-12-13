/**
 * Automatic checks of a topic and its task templates (ADR-0018). Pure functions: the studio runs
 * them before a methodist approves a topic with one button and reads only what is flagged here.
 *
 * `error` flags block the approval, `warn` flags must be read. The checks only state what can be
 * computed; they never judge the meaning of a text.
 */
import { evalNumber } from './expr.ts';
import { type EngineLocale } from './format.ts';
import { generateTask, type GeneratedTask } from './generate.ts';
import { taskSpecSchema, taskTextsSchema, type TaskSpec, type TaskTexts } from './spec.ts';
import { validateTemplate } from './validate.ts';

export type AutocheckLevel = 'error' | 'warn';

export interface AutocheckFlag {
  level: AutocheckLevel;
  code: string;
  /** Template id (or key) the flag is about; absent for the topic text. */
  template?: string;
  locale?: EngineLocale;
  seed?: number;
  /** Human-readable context: the numbers that disagree, the line of the theory… */
  detail?: string;
}

export interface AutocheckReport {
  ok: boolean;
  flags: AutocheckFlag[];
  /** Variants generated per template and locale. */
  runs: number;
  templates: number;
}

export const AUTOCHECK_RUNS = 200;

/** Errors from validateTemplate that make the template unusable. */
const VALIDATION_ERRORS = new Set([
  'spec_invalid',
  'ru_missing',
  'texts_invalid',
  'unknown_placeholder',
  'too_few_options',
  'correct_out_of_range',
  'matching_length',
  'cloze_gap_missing',
  'cloze_no_answers',
  'duplicate_options',
  'generation_failed',
]);

// ---------------------------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------------------------

/**
 * Plain arithmetic view of a text with LaTeX: decimal commas become points, \cdot becomes *,
 * \frac{a}{b} becomes ((a)/(b)), markup and spacing commands disappear.
 */
export function plainMath(text: string): string {
  let s = text
    .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))')
    .replace(/(\d)\{,\}(\d)/g, '$1.$2')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\\(cdot|times)|[·×]/g, '*')
    .replace(/\\div|:(?=\s*\d)/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/\\approx/g, '≈')
    .replace(/\\%/g, '%')
    .replace(/\\(left|right|,|;|!|quad|qquad)/g, ' ')
    .replace(/\\text\s*\{([^{}]*)\}/g, ' $1 ')
    .replace(/\*\*/g, ' ')
    .replace(/\$/g, ' ');
  // Thousands written with spaces: "1 200" → "1200" (only groups of exactly three digits).
  s = s.replace(/(\d) (\d{3})(?!\d)/g, '$1$2');
  return s;
}

const NUMBER_AT_START = /^\s*(-?\d+(?:\.\d+)?)/;

function decimalsOf(token: string): number {
  const dot = token.indexOf('.');
  return dot < 0 ? 0 : token.length - dot - 1;
}

/** Half a unit of the last written digit: "72" → 0.5, "0.50" → 0.005. */
function halfUnit(token: string): number {
  return 0.5 * 10 ** -decimalsOf(token);
}

/**
 * A number written as the result at the very end of a solution: "… = 8,65 · 60 = 519 г" or
 * "… = **519 г**". A number after an equation ("$2x + 1 = 7$") is given data, not a result:
 * it counts only when bold or when the piece before it is pure arithmetic.
 */
export function finalNumber(solution: string): { value: number; token: string } | null {
  const raw = solution.trim();
  const s = plainMath(raw).trim();
  const at = Math.max(s.lastIndexOf('='), s.lastIndexOf('≈'));
  if (at < 0) return null;
  const rest = s.slice(at + 1);
  const m = rest.match(NUMBER_AT_START);
  if (!m) return null;
  const tail = rest.slice(m[0].length).trim();
  // Only a unit or punctuation may follow: anything with digits or operators is not a result.
  if (tail.length > 16 || /[\d=+*/^()\\]/.test(tail)) return null;
  const bold =
    /[=≈]|\\approx/.test(raw) && /(=|≈|\\approx)\s*\$?\s*\*\*\s*[−-]?\d[^=≈]*$/.test(raw);
  const before = s.slice(0, at).split(/[=≈]/).pop()!.trim();
  const arithmetic = /^[\d.\s+\-*/()%]+$/.test(before) && /\d\s*[+\-*/]\s*\(*\s*\d/.test(before);
  if (!bold && !arithmetic) return null;
  return { value: Number(m[1]), token: m[1]! };
}

/** A whole option that is just a number (with an optional unit), or null. */
function optionNumber(text: string): string | null {
  const s = plainMath(text).trim();
  const m = s.match(/^(-?\d+(?:\.\d+)?)\s*([^\d=+*/^()\\]{0,10})$/);
  // The number and what follows it (unit, direction): «6 Н вправо» ≠ «6 Н влево», «3» ≠ «3x».
  return m ? `${Number(m[1])} ${m[2]!.trim()}` : null;
}

function unescapedDollars(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      continue;
    }
    if (text[i] === '$') n++;
  }
  return n;
}

/** Math segments of a text ($…$ and $$…$$). */
function mathSegments(text: string): string[] {
  return [...text.matchAll(/\$\$([\s\S]+?)\$\$|\$([^$]+?)\$/g)].map((m) => m[1] ?? m[2] ?? '');
}

function bracesBalanced(math: string): boolean {
  let depth = 0;
  for (let i = 0; i < math.length; i++) {
    const ch = math[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '{') depth++;
    if (ch === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

/** Problems of one rendered text: unreplaced placeholders, broken math, decimal points in RU. */
function textProblems(text: string, locale: EngineLocale): string[] {
  const out: string[] = [];
  if (/\{\{/.test(text)) out.push('placeholder_left');
  if (unescapedDollars(text) % 2 !== 0) out.push('math_unbalanced');
  else if (!mathSegments(text).every(bracesBalanced)) out.push('math_unbalanced');
  // A decimal point instead of a comma, outside URLs and version-like tokens.
  if (locale && /(^|[^\d.\w/])\d+\.\d+(?![\d.])/.test(text)) out.push('decimal_point');
  return out;
}

// ---------------------------------------------------------------------------------------------
// Template checks
// ---------------------------------------------------------------------------------------------

function numberTolerance(expected: GeneratedTask['expected']): number {
  if (expected.type !== 'number') return 0;
  return Math.max(
    expected.tolerance.abs ?? 0,
    (expected.tolerance.rel ?? 0) * Math.abs(expected.value),
    expected.decimals !== undefined ? 0.5 * 10 ** -expected.decimals : 0,
  );
}

/**
 * Checks one template on `runs` seeds per locale. `id` is copied into every flag.
 */
export function autocheckTemplate(
  specInput: unknown,
  textsInput: Partial<Record<EngineLocale, unknown>>,
  id?: string,
  runs = AUTOCHECK_RUNS,
): AutocheckFlag[] {
  const tag = (f: Omit<AutocheckFlag, 'template'>): AutocheckFlag =>
    id === undefined ? f : { ...f, template: id };
  const report = validateTemplate(specInput, textsInput, runs);
  const flags: AutocheckFlag[] = report.problems.map((p) =>
    tag({
      level: VALIDATION_ERRORS.has(p.code) ? 'error' : 'warn',
      code: p.code,
      ...(p.locale ? { locale: p.locale } : {}),
      ...(p.seed !== undefined ? { seed: p.seed } : {}),
      ...(p.detail ? { detail: p.detail } : {}),
    }),
  );
  if (!report.ok) return flags;

  const spec = taskSpecSchema.parse(specInput);
  const locales = (Object.keys(textsInput) as EngineLocale[]).filter((l) => textsInput[l]);
  for (const locale of locales) {
    const texts = taskTextsSchema.parse(textsInput[locale]);
    flags.push(...checkLocale(spec, texts, locale, runs).map(tag));
  }
  return flags;
}

function checkLocale(
  spec: TaskSpec,
  texts: TaskTexts,
  locale: EngineLocale,
  runs: number,
): Omit<AutocheckFlag, 'template'>[] {
  const flags: Omit<AutocheckFlag, 'template'>[] = [];
  const seen = new Set<string>();
  const once = (f: Omit<AutocheckFlag, 'template'>) => {
    if (seen.has(f.code)) return;
    seen.add(f.code);
    flags.push({ ...f, locale });
  };

  if (!texts.solution.trim()) once({ level: 'warn', code: 'no_solution' });

  for (let seed = 1; seed <= runs; seed++) {
    const task = generateTask(spec, texts, seed, locale);
    const rendered = [
      task.prompt.statement,
      task.solution,
      ...task.prompt.hints,
      ...(task.prompt.options ?? []).map((o) => o.text),
      ...(task.prompt.left ?? []).map((o) => o.text),
      ...(task.prompt.right ?? []).map((o) => o.text),
    ];
    for (const text of rendered) {
      for (const code of textProblems(text, locale)) {
        once({
          level: code === 'decimal_point' ? 'warn' : 'error',
          code,
          seed,
          detail: text.slice(0, 160),
        });
      }
    }

    if (task.expected.type === 'number') {
      const value = task.expected.value;
      const tol = numberTolerance(task.expected);
      if (value !== 0 && tol >= Math.abs(value))
        once({
          level: 'warn',
          code: 'tolerance_too_wide',
          seed,
          detail: `ответ ${fmt(value)}, допуск ±${fmt(tol)}`,
        });
      const written = finalNumber(task.solution);
      if (written) {
        const allowed = Math.max(tol, halfUnit(written.token), Math.abs(value) * 0.005, 1e-9);
        if (Math.abs(written.value - value) > allowed + 1e-12)
          once({
            level: 'error',
            code: 'solution_answer_mismatch',
            seed,
            detail: `в решении ${fmt(written.value)}, ответ ключа ${fmt(value)}`,
          });
      }
    }

    if (task.prompt.options && (spec.type === 'single_choice' || spec.type === 'multi_choice')) {
      const nums = task.prompt.options.map((o) => optionNumber(o.text));
      for (let i = 0; i < nums.length; i++)
        for (let j = i + 1; j < nums.length; j++) {
          const a = nums[i];
          const b = nums[j];
          if (a == null || b == null) continue;
          if (a === b)
            once({
              level: 'error',
              code: 'options_equal_numbers',
              seed,
              detail: `${task.prompt.options[i]!.text} = ${task.prompt.options[j]!.text}`,
            });
        }
    }
  }
  return flags;
}

function fmt(v: number): string {
  return String(Math.round(v * 1e6) / 1e6).replace('.', ',');
}

// ---------------------------------------------------------------------------------------------
// Topic checks
// ---------------------------------------------------------------------------------------------

/** Arithmetic chains in a text: "8,65 · 60 = 519" is recomputed. */
export function arithmeticProblems(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const s = plainMath(line);
    const parts = s.split(/[=≈]/);
    for (let i = 0; i + 1 < parts.length; i++) {
      // The arithmetic tail of the left piece: digits, operators, brackets, a trailing %.
      // A tail glued to a letter, power or brace is part of a formula ("x^2 - 9"), not arithmetic.
      const tail = parts[i]!.match(/(^|[^\d.\s+\-*/()])([\d.\s+\-*/()]+?)\s*%?\s*$/);
      if (!tail || /[\p{L}^_\\}]$/u.test(tail[1] ?? '')) continue;
      const left = tail[2]!.trim();
      if (!/\d/.test(left) || !/\d\s*[+\-*/]\s*\(*\s*\d/.test(left)) continue;
      if (/^[+\-*/]|[+\-*/(]$/.test(left)) continue;
      const right = parts[i + 1]!.match(NUMBER_AT_START);
      if (!right) continue;
      let computed: number;
      try {
        computed = evalNumber(left, {});
      } catch {
        continue;
      }
      const written = Number(right[1]);
      const tol = Math.max(halfUnit(right[1]!), Math.abs(written) * 0.005, 1e-9);
      if (Math.abs(computed - written) > tol + 1e-12)
        out.push(`${left} = ${fmt(computed)}, а написано ${right[1]!.replace('.', ',')}`);
    }
  }
  return out;
}

export interface NumericTable {
  header: string[];
  /** Numeric columns only; null for a cell that is not a number. */
  columns: (number | null)[][];
}

/** Markdown tables of a text with their numeric columns. */
export function parseTables(text: string): NumericTable[] {
  const tables: NumericTable[] = [];
  const lines = text.split('\n');
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!/^\s*\|/.test(lines[i]!) || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1]!)) continue;
    const cells = (l: string) =>
      l
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim());
    const header = cells(lines[i]!);
    const rows: string[][] = [];
    let j = i + 2;
    for (; j < lines.length && /^\s*\|/.test(lines[j]!); j++) rows.push(cells(lines[j]!));
    const columns = header.map((_, c) =>
      rows.map((r) => {
        const m = plainMath(r[c] ?? '')
          .trim()
          .match(/^(-?\d+(?:\.\d+)?)$/);
        return m ? Number(m[1]) : null;
      }),
    );
    tables.push({ header, columns });
    i = j - 1;
  }
  return tables;
}

/** Arrays of literals indexed by a parameter: `[17.3, 12, 23][k]`. */
function indexedArrays(spec: TaskSpec): { name: string; index: string; values: number[] }[] {
  const out: { name: string; index: string; values: number[] }[] = [];
  const exprs = [...spec.derived.map((d) => ({ name: d.name, expr: d.expr }))];
  if (spec.type === 'number') exprs.push({ name: 'answer', expr: spec.answer });
  for (const { name, expr } of exprs) {
    // The index may be shifted: mathjs arrays start at 1, so `[…][k + 1]` is common.
    const m = expr.trim().match(/^\[([^[\]]+)\]\s*\[\s*([a-z][a-z0-9_]*(?:\s*[+-]\s*\d+)?)\s*\]$/);
    if (!m) continue;
    const values = m[1]!.split(',').map((v) => Number(v.trim()));
    const index = m[2]!.replace(/\s+/g, '');
    if (values.every((v) => Number.isFinite(v))) out.push({ name, index, values });
  }
  return out;
}

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));

/**
 * Pairs of values a template takes together (e.g. t and ρн) must sit on one row of a table of
 * the topic. A pair of arrays is compared with a pair of table columns only when most of its
 * pairs already match rows there: then the rest are typos. Arrays that merely share values with
 * a column (t1 with ρн at t2) never match most rows and are left alone.
 */
function tableMismatches(spec: TaskSpec, tables: NumericTable[]): string[] {
  const out: string[] = [];
  const arrays = indexedArrays(spec);
  const done = new Set<string>();
  for (const x of arrays)
    for (const y of arrays) {
      if (x === y || x.index !== y.index || x.values.length !== y.values.length) continue;
      if (x.values.length < 3 || done.has(`${y.name}|${x.name}`)) continue;
      for (const table of tables)
        for (let cx = 0; cx < table.columns.length; cx++)
          for (let cy = 0; cy < table.columns.length; cy++) {
            if (cx === cy) continue;
            const colX = table.columns[cx]!;
            const colY = table.columns[cy]!;
            if (!x.values.every((v) => colX.some((c) => c !== null && same(c, v)))) continue;
            const onRow = x.values.map((xv, i) =>
              colX.some((c, r) => c !== null && same(c, xv) && same(colY[r] ?? NaN, y.values[i]!)),
            );
            const matched = onRow.filter(Boolean).length;
            if (matched === onRow.length || matched * 2 <= onRow.length) continue;
            done.add(`${x.name}|${y.name}`);
            onRow.forEach((ok, i) => {
              if (ok) return;
              const xv = x.values[i]!;
              const row = colX.findIndex((c) => c !== null && same(c, xv));
              out.push(
                `${x.name} = ${fmt(xv)}: в задаче ${y.name} = ${fmt(y.values[i]!)}, в таблице темы ${fmt(colY[row] ?? NaN)}`,
              );
            });
          }
    }
  return [...new Set(out)];
}

export interface TopicInput {
  /** Theory (markdown) of the topic text; worked examples are part of it. */
  theory: string;
  locale?: EngineLocale;
}

export interface TemplateInput {
  id: string;
  spec: unknown;
  texts: Partial<Record<EngineLocale, unknown>>;
}

/** All checks of a topic and its templates. */
export function autocheckTopic(
  topic: TopicInput | null,
  templates: TemplateInput[],
  runs = AUTOCHECK_RUNS,
): AutocheckReport {
  const flags: AutocheckFlag[] = [];
  const locale = topic?.locale ?? 'ru';
  if (topic) {
    for (const code of textProblems(topic.theory, locale).filter((c) => c !== 'placeholder_left'))
      flags.push({
        level: code === 'decimal_point' ? 'warn' : 'error',
        code: `theory_${code}`,
        locale,
      });
    for (const detail of arithmeticProblems(topic.theory))
      flags.push({ level: 'error', code: 'theory_arithmetic', locale, detail });
  }
  const tables = topic ? parseTables(topic.theory) : [];

  // ru statement of a variant → answers and templates
  const statements = new Map<string, { value: number; template: string }>();
  const conflicts = new Set<string>();

  for (const t of templates) {
    const own = autocheckTemplate(t.spec, t.texts, t.id, runs);
    flags.push(...own);
    if (own.some((f) => f.level === 'error' && VALIDATION_ERRORS.has(f.code))) continue;
    const spec = taskSpecSchema.parse(t.spec);

    for (const detail of tableMismatches(spec, tables))
      flags.push({ level: 'error', code: 'table_mismatch', template: t.id, detail });

    if (spec.type === 'number' && t.texts.ru) {
      const texts = taskTextsSchema.parse(t.texts.ru);
      for (let seed = 1; seed <= Math.min(runs, 30); seed++) {
        const task = generateTask(spec, texts, seed, 'ru');
        if (task.expected.type !== 'number') break;
        const key = task.prompt.statement.trim();
        const prev = statements.get(key);
        const tol = Math.max(numberTolerance(task.expected), 1e-9);
        if (!prev) statements.set(key, { value: task.expected.value, template: t.id });
        else if (prev.template !== t.id && Math.abs(prev.value - task.expected.value) > tol) {
          const pair = [prev.template, t.id].sort().join('|');
          if (!conflicts.has(pair)) {
            conflicts.add(pair);
            flags.push({
              level: 'error',
              code: 'same_statement_other_answer',
              template: t.id,
              seed,
              detail: `то же условие, что в шаблоне ${prev.template}: ответ ${fmt(prev.value)}, здесь ${fmt(task.expected.value)}`,
            });
          }
        }
      }
    }
  }

  return {
    ok: !flags.some((f) => f.level === 'error'),
    flags,
    runs,
    templates: templates.length,
  };
}
