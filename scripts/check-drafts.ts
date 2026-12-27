// Checks every task template draft in content/drafts without touching the database:
// structure, texts and a run over 200 random parameter sets (answers finite, constraints
// satisfiable, options consistent, figures buildable). Prints a summary; exits 1 on errors.
//   node --experimental-strip-types scripts/check-drafts.ts
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { validateTemplate } from '../packages/task-engine/src/validate.ts';
import { generateTask, type GeneratedTask } from '../packages/task-engine/src/generate.ts';
import { taskSpecSchema, taskTextsSchema } from '../packages/task-engine/src/spec.ts';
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

/** Defects a student would hit although the template itself is valid; null when fine. */
function studentProblem({ prompt, expected }: GeneratedTask): string | null {
  // KaTeX cannot draw a blank: `$x + ___$` shows raw red code instead of the formula.
  if (prompt.statement.split('$').some((part, i) => i % 2 === 1 && part.includes('___')))
    return 'a blank ___ inside a formula';
  // A lone sign is read by Markdown as an empty list item; write it as `$+$`.
  const sign = prompt.options?.find((o) => /^[-+*]$/.test(o.text.trim()));
  if (sign) return `option «${sign.text}» would be shown as an empty list item`;
  // Without `decimals` or a tolerance an endless fraction can never be typed exactly.
  if (expected.type === 'number' && expected.decimals === undefined) {
    const { abs, rel } = expected.tolerance;
    const scaled = expected.value * 1e4;
    if (!abs && !rel && Math.abs(scaled - Math.round(scaled)) > 1e-6)
      return `answer ${expected.value} has no rounding rule`;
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
  .filter((d) => existsSync(join(d, 'templates.json')));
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
      const broken = studentProblem(task);
      if (broken) {
        errors++;
        console.error(`${relative(root, file)} #${i + 1}: ${broken}`);
        break;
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
