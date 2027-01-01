import { ComputeEngine } from '@cortex-js/compute-engine';
import { tryEvalReal } from '../expr.ts';
import { mulberry32 } from '../prng.ts';
import { correct, invalid, wrong, type CheckResult } from './types.ts';

const ce = new ComputeEngine();
const POINTS = 20;
const MIN_POINTS = 8;

/**
 * The engine guesses what a letter means (e is Euler's number, i the imaginary unit, `m(a+b)` a
 * call of a function m) and remembers the guess for every later answer. So student letters never
 * reach it: each variable gets a letter declared here as a number, all other letters get FOREIGN.
 */
const SLOTS = ['a', 'b', 'c'] as const;
const FOREIGN = 'z';
for (const s of [...SLOTS, FOREIGN]) ce.declare(s, 'real');

/** Operator names that MathLive writes as `\operatorname{…}`, and their LaTeX commands. */
const FUNCTIONS: Record<string, string> = {
  tg: 'tan',
  ctg: 'cot',
  cotg: 'cot',
  arctg: 'arctan',
  arcctg: 'arccot',
  ...Object.fromEntries(
    ['sin', 'cos', 'tan', 'cot', 'arcsin', 'arccos', 'arctan', 'ln', 'lg', 'log', 'exp'].map(
      (n) => [n, n],
    ),
  ),
};
const WRAPPER =
  /\\(?:operatorname\*?|mathrm|mathit|mathbf|mathsf|mathnormal|mathcal|text)\s*\{([^{}]*)\}/g;
/** MathLive turns "dx", "ee" and "ii" into these; here they are plain letters. */
const LETTER_COMMANDS: Record<string, string> = {
  differentialD: 'd',
  exponentialE: 'e',
  imaginaryI: 'i',
  imaginaryJ: 'j',
};
const GREEK =
  'alpha|beta|gamma|delta|(?:var)?epsilon|zeta|eta|(?:var)?theta|iota|kappa|lambda|mu|nu|xi|' +
  '(?:var)?rho|(?:var)?sigma|tau|upsilon|(?:var)?phi|chi|psi|omega|' +
  'Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega';
const SUB = String.raw`_\s*(?:\{[^{}]*\}|[\p{L}\d])`;
const TOKEN = new RegExp(
  String.raw`(\\(?:${GREEK})(?![a-zA-Z])|\\[a-zA-Z]+|\p{L})(\s*${SUB})?`,
  'gu',
);

/** Student LaTeX from MathLive: decimal comma → point, font wrappers and placeholders removed. */
export function normalizeLatex(latex: string): string {
  let s = latex
    .replace(/(\d)\{,\}(\d)/g, '$1.$2')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\\placeholder\{\}/g, '')
    .replace(/[−–]/g, '-')
    .replace(/[·×]/g, '\\cdot ')
    .replace(/π/g, '\\pi ')
    .replace(/:/g, '\\div ');
  for (let prev = ''; prev !== s;) {
    prev = s;
    s = s.replace(WRAPPER, (_, inner: string) => {
      const name = inner.trim();
      return FUNCTIONS[name] ? `\\${FUNCTIONS[name]} ` : ` ${inner} `;
    });
  }
  return s
    .trim()
    .replace(/[.;,]$/, '')
    .trim();
}

/** Renames the letters of one expression to SLOTS / FOREIGN. */
function renameLetters(latex: string, variables: string[]): string {
  const letters = new Set(latex.replace(/\\[a-zA-Z]+/g, ' '));
  return latex.replace(TOKEN, (all: string, head: string, sub: string | undefined) => {
    let letter = head;
    if (head.startsWith('\\')) {
      const name = head.slice(1);
      if (LETTER_COMMANDS[name]) letter = LETTER_COMMANDS[name];
      else if (new RegExp(`^(?:${GREEK})$`).test(name)) return ` ${FOREIGN} `;
      else return all.replace(sub ?? '', (s) => renameLetters(s, variables));
    }
    if (sub) return ` ${FOREIGN} `;
    let slot = variables.indexOf(letter);
    // "F = BIl" for b, i, l: a capital is the same letter unless the answer uses both.
    const lower = letter.toLowerCase();
    if (slot < 0 && lower !== letter && !letters.has(lower)) slot = variables.indexOf(lower);
    if (slot >= 0) return ` ${SLOTS[slot]} `;
    return letter === 'e' ? '\\exponentialE ' : ` ${FOREIGN} `;
  });
}

/** Splits at "=" outside brackets: "h = v^2/(2g)" → ["h", "v^2/(2g)"]. */
function splitEquation(latex: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const ch of latex) {
    if ('({['.includes(ch)) depth++;
    else if (')}]'.includes(ch)) depth--;
    if (ch === '=' && depth === 0) parts.push('');
    else parts[parts.length - 1] += ch;
  }
  return parts.map((p) => p.trim());
}

/** A name of the sought quantity: h, F_{тр}, y(x), f'(x), \Delta t, \cos A, AB. */
const NAME = new RegExp(
  String.raw`^(?:\\(?:sin|cos|tan|cot|vec|bar|overline)\s*)?\{?\s*(?:\\Delta\s*)?` +
    String.raw`(?:\\(?:${GREEK}|differentialD|exponentialE|imaginaryI)|[A-Z]{1,3}|\p{L})\s*\}?` +
    String.raw`(?:\s*(?:${SUB}|'|\^\s*\{?\s*(?:\\prime\s*)+\}?|\^\s*\{\s*-1\s*\}))*` +
    String.raw`\s*(?:(?:\\left)?\(\s*\p{L}\s*(?:\\right)?\))?$`,
  'u',
);

type Parsed = NonNullable<ReturnType<typeof ce.parse>>;

function realAt(expr: Parsed, scope: Record<string, number>): number | null {
  const subs: Record<string, ReturnType<typeof ce.number>> = {};
  for (const [k, v] of Object.entries(scope)) subs[k] = ce.number(v);
  const n = expr.subs(subs).N();
  const re = n.re;
  const im = n.im;
  if (
    typeof re !== 'number' ||
    !Number.isFinite(re) ||
    (typeof im === 'number' && Math.abs(im) > 1e-12)
  )
    return null;
  return re;
}

interface FormulaKey {
  expression: string;
  variables: string[];
  range: [number, number];
}

/**
 * Equivalence by sampling: both expressions are evaluated at random points of the range;
 * points where either side is undefined (outside the domain) are skipped.
 */
function checkExpression(latex: string, expected: FormulaKey, seed: number): CheckResult {
  const parsed = ce.parse(renameLetters(latex, expected.variables));
  if (!parsed || !parsed.isValid) return invalid('unparseable');
  if (parsed.unknowns.includes(FOREIGN)) return wrong();

  const rand = mulberry32(seed);
  const [lo, hi] = expected.range;
  let compared = 0;
  for (let i = 0; i < POINTS * 5 && compared < POINTS; i++) {
    const scope: Record<string, number> = {};
    const slots: Record<string, number> = {};
    expected.variables.forEach((v, k) => {
      scope[v] = slots[SLOTS[k]!] = Math.round((lo + rand() * (hi - lo)) * 1000) / 1000;
    });
    const want = tryEvalReal(expected.expression, scope);
    if (want === null) continue;
    const got = realAt(parsed, slots);
    if (got === null) continue;
    compared++;
    if (Math.abs(got - want) > 1e-6 * Math.max(1, Math.abs(want))) return wrong();
  }
  return compared >= MIN_POINTS ? correct : invalid('cannot_verify');
}

/**
 * Checks the student's formula. The name of the quantity may be written or left out:
 * "v^2/(2g)", "h = v^2/(2g)" and "v^2/(2g) = h" are the same answer. In a chain
 * "N = Fv = mgv" the last expression is the answer.
 */
export function checkFormula(latex: string, expected: FormulaKey, seed = 12345): CheckResult {
  let source = normalizeLatex(latex);
  if (!source) return invalid('empty');
  // Keys for angles are in degrees unless they use trigonometry or pi: 180° − 2b is 180 − 2b.
  if (!/\b(?:sin|cos|tan|cot|a(?:sin|cos|tan)|pi)\b/.test(expected.expression))
    source = source.replace(
      /\^\s*(?:\{\s*\\circ\s*\}|\\circ(?![a-zA-Z]))|°|\\degree(?![a-zA-Z])/g,
      ' ',
    );

  const parts = splitEquation(source);
  const check = (s: string) => checkExpression(s, expected, seed);
  if (parts.length === 1) return check(source);

  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  if (!last) return invalid('unparseable');
  const result = check(last);
  if (result.status === 'correct') {
    // The other side is not a name ("2h = …"): do not guess, let the student rewrite it.
    return !first || NAME.test(first) || check(first).status === 'correct'
      ? correct
      : invalid('cannot_verify');
  }
  if (parts.length === 2 && NAME.test(last) && check(first).status === 'correct') return correct;
  return result;
}
