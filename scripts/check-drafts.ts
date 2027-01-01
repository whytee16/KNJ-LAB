// Checks every task template draft in content/drafts without touching the database:
// structure, texts and a run over 200 random parameter sets (answers finite, constraints
// satisfiable, options consistent, figures buildable). Prints a summary; exits 1 on errors.
//   node --experimental-strip-types scripts/check-drafts.ts
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { validateTemplate } from '../packages/task-engine/src/validate.ts';
import { generateTask, type Expected } from '../packages/task-engine/src/generate.ts';
import { plainMath, shownProblems } from '../packages/task-engine/src/autocheck.ts';
import { taskSpecSchema, taskTextsSchema } from '../packages/task-engine/src/spec.ts';
import { checkAnswer } from '../packages/task-engine/src/check/index.ts';
import { expressionToTex, tryEvalReal } from '../packages/task-engine/src/expr.ts';
import { labExpected } from '../packages/lab-kit/src/task-check.ts';
import { PHYSICS_KIT_LABS } from '../packages/physics/src/kit/index.ts';
import { geometryLab } from '../packages/geometry/src/lab.ts';
import { planimetry } from '../packages/geometry/src/planimetry.ts';
import { triangleLab } from '../packages/geometry/src/trig-triangle.ts';
import { trig } from '../packages/algebra/src/trig.ts';
import { graphs } from '../packages/algebra/src/graphs.ts';
import { quadratic } from '../packages/algebra/src/quadratic.ts';
import { linear } from '../packages/algebra/src/linear.ts';
import { derivativeLab } from '../packages/algebra/src/derivative.ts';
import { wordLab } from '../packages/algebra/src/word.ts';

// Kit labs a task may link to (ADR-0017); the lab's answer must agree with the task's answer.
const KIT_LABS: Record<string, Parameters<typeof labExpected>[0]> = {
  ...PHYSICS_KIT_LABS,
  [geometryLab.code]: geometryLab as Parameters<typeof labExpected>[0],
  [planimetry.code]: planimetry as Parameters<typeof labExpected>[0],
  [triangleLab.code]: triangleLab as Parameters<typeof labExpected>[0],
  [trig.code]: trig as Parameters<typeof labExpected>[0],
  [graphs.code]: graphs as Parameters<typeof labExpected>[0],
  [quadratic.code]: quadratic as Parameters<typeof labExpected>[0],
  [linear.code]: linear as Parameters<typeof labExpected>[0],
  [wordLab.code]: wordLab as Parameters<typeof labExpected>[0],
  [derivativeLab.code]: derivativeLab as Parameters<typeof labExpected>[0],
};

/** Ways a student may write the key of a formula task; the checker must accept every one. */
function rejectedForm(expected: Expected): string | null {
  if (expected.type !== 'formula') return null;
  const key = expressionToTex(expected.expression);
  const capitals = key.replace(/\\[a-zA-Z]+|[a-z]/g, (m) =>
    expected.variables.includes(m) ? m.toUpperCase() : m,
  );
  const noDots = key.replace(/([a-z}])\\cdot(?=\s*[a-z\\])/g, '$1 ');
  const forms = [
    key,
    noDots,
    `h=${key}`,
    `f\\left(x\\right)=${key}`,
    `${key}=Q`,
    `F_{1}=${capitals}`,
  ];
  const bad = forms.find((f) => checkAnswer(expected, f).status !== 'correct');
  if (bad) return `correct formula «${bad}» is not accepted`;
  return checkAnswer(expected, `h=${key}+1`).status === 'correct'
    ? `wrong formula «h=${key}+1» is accepted`
    : null;
}

/**
 * A step of a worked solution that does not add up: in every formula the neighbours around `=`, `≈`
 * and `<` that are pure arithmetic ("10 + 4 \\cdot 3 = 10 + 12 = 22") are computed and compared.
 */
function wrongStep(solution: string): string | null {
  for (const [, math] of solution.matchAll(/\$([^$]+)\$/g)) {
    const s = plainMath(math!.replace(/\{,\}/g, '.'))
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)')
      .replace(/:/g, '/')
      // Units after a number.
      .replace(/°C?/g, '');
    const parts = s.split(/(=|≈|<)/);
    for (let i = 0; i + 2 < parts.length; i += 2) {
      const [l, sign, r] = [parts[i]!, parts[i + 1]!, parts[i + 2]!].map((x) => x.trim());
      if (!/^(sqrt|[\d.\s+\-*/()^])+$/.test(l!) || !/^(sqrt|[\d.\s+\-*/()^])+$/.test(r!)) continue;
      const a = tryEvalReal(l!, {});
      const b = tryEvalReal(r!, {});
      if (a === null || b === null) continue;
      const digits = Math.max(0, ...[...r!.matchAll(/\.(\d+)/g)].map((m) => m[1]!.length));
      const ok =
        sign === '<'
          ? a < b
          : sign === '='
            ? Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a))
            : Math.abs(a - b) <= Math.max(0.5 * 10 ** -digits, Math.abs(a) * 0.01) + 1e-9;
      if (!ok) return `${l} ${sign} ${r}`;
    }
  }
  return null;
}

const RUNS = Number(process.env.CHECK_RUNS ?? 200);
const root = join(import.meta.dirname, '..', 'content', 'drafts');

type Draft = {
  type: string;
  difficulty: string;
  spec: { figure?: unknown; lab?: unknown };
  texts: Record<string, unknown>;
};

// Bundles: content/drafts/<subject>/<name> and the task bank content/drafts/bank/<subject>/<name>.
const subdirs = (d: string) =>
  readdirSync(d)
    .map((x) => join(d, x))
    .filter((x) => statSync(x).isDirectory());
const bundles = subdirs(root)
  .flatMap((s) => (s.endsWith(`${sep}bank`) ? subdirs(s).flatMap(subdirs) : subdirs(s)))
  .filter((d) => existsSync(join(d, 'templates.json')))
  // CHECK_BUNDLES=bank/physics/ohms-law — check only these while writing.
  .filter((d) => {
    const only = process.env.CHECK_BUNDLES?.split(',').filter(Boolean);
    return !only?.length || only.includes(relative(root, d).replaceAll(sep, '/'));
  });
const LEVELS = ['easy', 'medium', 'sufficient', 'hard'];
const PER_LEVEL = 15;
const warnings: string[] = [];

let errors = 0;
let total = 0;
let figures = 0;
let labLinks = 0;
const byLevel: Record<string, number> = {};
const byType: Record<string, number> = {};
for (const bundle of bundles.sort()) {
  const file = join(bundle, 'templates.json');
  let list: Draft[];
  try {
    list = JSON.parse(readFileSync(file, 'utf8')) as Draft[];
  } catch (e) {
    console.error(`${relative(root, file)}: invalid JSON — ${(e as Error).message}`);
    errors++;
    continue;
  }
  // Task bank bundles must have 15 templates on every level.
  if (relative(root, bundle).startsWith(`bank${sep}`)) {
    const counts = LEVELS.map((l) => list.filter((t) => t.difficulty === l).length);
    if (counts.some((c) => c < PER_LEVEL))
      warnings.push(
        `${relative(root, bundle)}: levels ${LEVELS.map((l, i) => `${l} ${counts[i]}`).join(', ')}`,
      );
  }
  list.forEach((t, i) => {
    total++;
    byLevel[t.difficulty] = (byLevel[t.difficulty] ?? 0) + 1;
    byType[t.type] = (byType[t.type] ?? 0) + 1;
    if (t.spec?.figure) figures++;
    if (t.spec?.lab) labLinks++;
    const report = validateTemplate(t.spec, t.texts, RUNS);
    if (!report.ok) {
      errors++;
      console.error(
        `${relative(root, file)} #${i + 1}: ${JSON.stringify(report.problems.slice(0, 3))}`,
      );
      return;
    }
    // Numbers a student reads must be short: a derived value like 55,384615385 is a defect.
    const spec = taskSpecSchema.parse(t.spec);
    const texts = taskTextsSchema.parse(t.texts.ru);
    const rejected = rejectedForm(generateTask(spec, texts, 1, 'ru').expected);
    if (rejected) {
      errors++;
      console.error(`${relative(root, file)} #${i + 1}: ${rejected}`);
      return;
    }
    for (let seed = 1; seed <= 60; seed++) {
      const task = generateTask(spec, texts, seed, 'ru');
      const link = task.prompt.lab;
      if (link) {
        const lab = KIT_LABS[link.code];
        const exp = lab ? labExpected(lab, link) : null;
        const want = task.expected.type === 'number' ? task.expected.value : NaN;
        // The task's own lab tolerance (e.g. an answer rounded to 0,01) or 1 %.
        const tol = link.tolerance;
        const diff = exp?.ok ? Math.abs(exp.value - want) : Infinity;
        const agree =
          exp?.ok &&
          Number.isFinite(want) &&
          (diff <= 0.01 * Math.max(Math.abs(want), 1e-9) ||
            (tol?.abs !== undefined && diff <= tol.abs + 1e-12) ||
            (tol?.rel !== undefined && diff <= tol.rel * Math.abs(want) + 1e-12));
        if (!agree) {
          errors++;
          console.error(
            `${relative(root, file)} #${i + 1}: lab ${link.code} disagrees with the task (seed ${seed}): ${
              exp ? (exp.ok ? `lab ${exp.value}, task ${want}` : exp.reason) : 'unknown lab'
            }`,
          );
          break;
        }
      }
      const broken = shownProblems(task)[0];
      if (broken) {
        errors++;
        console.error(
          `${relative(root, file)} #${i + 1}: ${broken.code} — ${broken.detail} (seed ${seed})`,
        );
        break;
      }
      // Worked solutions: every computed step is recounted, numbers stay short.
      if (/\*\*Ответ:\*\*/.test(task.solution)) {
        const wrong =
          wrongStep(task.solution) ??
          task.solution.match(/\d+(?:\{,\}|,)\d{5,}|NaN|undefined/)?.[0];
        if (wrong) {
          errors++;
          console.error(`${relative(root, file)} #${i + 1}: solution — ${wrong} (seed ${seed})`);
          break;
        }
      }
      const shown = [task.prompt.statement, ...(task.prompt.options ?? []).map((o) => o.text)];
      const long = shown.join(' ').match(/\d+[,.{}]+\d{4,}/);
      if (long) {
        errors++;
        console.error(
          `${relative(root, file)} #${i + 1}: long number «${long[0]}» in the statement (seed ${seed})`,
        );
        break;
      }
    }
  });
}
console.log(
  `${bundles.length} bundles, ${total} templates, ${figures} with figures, ${labLinks} lab links, ${RUNS} runs each`,
);
console.log(`levels: ${JSON.stringify(byLevel)}`);
console.log(`types: ${JSON.stringify(byType)}`);
for (const w of warnings)
  console.warn(`warning: fewer than ${PER_LEVEL} templates on a level — ${w}`);
console.log(errors ? `${errors} template(s) with errors` : 'all templates passed');
process.exit(errors ? 1 : 0);
