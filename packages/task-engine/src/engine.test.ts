import { describe, expect, it } from 'vitest';
import {
  checkAnswer,
  expressionToTex,
  formatNumber,
  generateTask,
  parseNumberInput,
  substitute,
  taskSpecSchema,
  taskTextsSchema,
  validateTemplate,
  type Expected,
} from './index.ts';
import { mulberry32 } from './prng.ts';

const linear = taskSpecSchema.parse({
  type: 'number',
  params: [
    { name: 'a', kind: 'int', min: -9, max: 9 },
    { name: 'b', kind: 'int', min: -20, max: 20 },
  ],
  constraints: ['a != 0'],
  answer: '-b / a',
  decimals: 2,
});
const linearTexts = taskTextsSchema.parse({
  statement: 'Решите уравнение $ {{a}}x + {{b}} = 0 $.',
  solution: '$x = -b/a$',
});

describe('generation', () => {
  it('is deterministic for a seed and varies across seeds', () => {
    const a = generateTask(linear, linearTexts, 42, 'ru');
    const b = generateTask(linear, linearTexts, 42, 'ru');
    expect(a).toEqual(b);
    const statements = new Set(
      Array.from(
        { length: 20 },
        (_, i) => generateTask(linear, linearTexts, i + 1, 'ru').prompt.statement,
      ),
    );
    expect(statements.size).toBeGreaterThan(10);
  });

  it('respects constraints and never divides by zero', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const t = generateTask(linear, linearTexts, seed, 'ru');
      expect(t.params.a).not.toBe(0);
      expect(Number.isFinite((t.expected as { value: number }).value)).toBe(true);
    }
  });

  it('reports unsatisfiable constraints', () => {
    const bad = taskSpecSchema.parse({ ...linear, constraints: ['a > 100'] });
    expect(() => generateTask(bad, linearTexts, 1, 'ru')).toThrow(/constraints/);
  });

  it('never puts the answer into the prompt', () => {
    const choice = taskSpecSchema.parse({ type: 'single_choice', correct: 2 });
    const texts = taskTextsSchema.parse({
      statement: 'Сколько?',
      options: ['один', 'два', 'три', 'четыре'],
    });
    const t = generateTask(choice, texts, 7, 'ru');
    expect(JSON.stringify(t.prompt)).not.toContain('correct');
    const shownTexts = t.prompt.options!.map((o) => o.text);
    expect(shownTexts.sort()).toEqual(['два', 'один', 'три', 'четыре']);
    const right = t.prompt.options!.find(
      (o) => o.id === (t.expected as { correct: string }).correct,
    );
    expect(right?.text).toBe('три');
  });

  it('tells the student how to round a number answer', () => {
    const third = { type: 'number', params: [], answer: '1 / 3' };
    const texts = taskTextsSchema.parse({ statement: '1 : 3' });
    const rounded = generateTask(taskSpecSchema.parse({ ...third, decimals: 2 }), texts, 1, 'ru');
    expect(rounded.prompt.decimals).toBe(2);
    expect(checkAnswer(rounded.expected, '0,33').status).toBe('correct');
    const exact = generateTask(taskSpecSchema.parse(third), texts, 1, 'ru');
    expect(exact.prompt).not.toHaveProperty('decimals');
  });

  it('shows equal matching items once, so either pair is right', () => {
    const texts = taskTextsSchema.parse({
      statement: 'Период',
      options: ['Длина ×4', 'Масса ×4', 'Амплитуда ×2'],
      matches: ['×2', 'не изменится', 'не изменится'],
    });
    for (let seed = 1; seed <= 20; seed++) {
      const t = generateTask(taskSpecSchema.parse({ type: 'matching' }), texts, seed, 'ru');
      expect(t.prompt.right!.map((r) => r.text).sort()).toEqual(['×2', 'не изменится']);
      const id = (text: string) => t.prompt.right!.find((r) => r.text === text)!.id;
      const answer = { l1: id('×2'), l2: id('не изменится'), l3: id('не изменится') };
      expect(checkAnswer(t.expected, answer).status).toBe('correct');
    }
  });

  it('passes the task numbers to its lab, without the answer', () => {
    const speed = taskSpecSchema.parse({
      type: 'number',
      params: [
        { name: 's', kind: 'int', min: 10, max: 90 },
        { name: 't', kind: 'int', min: 2, max: 9 },
      ],
      answer: 's / t',
      tolerance: { rel: 0.02 },
      lab: {
        code: 'average-speed',
        values: { s1: 's', t1: 't', half: 's / 2' },
        options: { mode: 'segments' },
        ask: 'vAvg',
      },
    });
    const t = generateTask(
      speed,
      taskTextsSchema.parse({ statement: '{{s}} м за {{t}} с' }),
      3,
      'ru',
    );
    expect(t.prompt.lab).toEqual({
      code: 'average-speed',
      values: { s1: t.params.s, t1: t.params.t, half: t.params.s! / 2 },
      options: { mode: 'segments' },
      ask: 'vAvg',
      tolerance: { rel: 0.02 },
    });
    expect(JSON.stringify(t.prompt.lab)).not.toContain('"value"');
  });

  it('rejects a lab link that gives the asked quantity', () => {
    const r = taskSpecSchema.safeParse({
      type: 'number',
      answer: '1',
      lab: { code: 'average-speed', values: { vAvg: '1' }, ask: 'vAvg' },
    });
    expect(r.success).toBe(false);
  });

  it('sandboxes template expressions', () => {
    const evil = taskSpecSchema.parse({ ...linear, answer: 'evaluate("1+1")' });
    expect(() => generateTask(evil, linearTexts, 1, 'ru')).toThrow();
  });
});

describe('formatting', () => {
  it('uses a decimal comma and LaTeX-safe commas inside math', () => {
    expect(formatNumber(3.5)).toBe('3,5');
    expect(formatNumber(-2)).toBe('−2');
    expect(substitute('a = {{a}}, $x = {{a}}$', { a: 2.5 }, 'ru')).toBe('a = 2,5, $x = 2{,}5$');
    expect(substitute('$$ {{a}} $$ и {{a}}', { a: 0.1 }, 'kk')).toBe('$$ 0{,}1 $$ и 0,1');
  });

  it('writes negative values and unit coefficients naturally inside math', () => {
    const p = { k: 2, b: -3, m: -1, u: 1 };
    expect(substitute('$y = {{k}}x + {{b}}$', p, 'ru')).toBe('$y = 2x - 3$');
    expect(substitute('$x - {{b}}$', p, 'ru')).toBe('$x + 3$');
    expect(substitute('$2 \\cdot {{b}}$', p, 'ru')).toBe('$2 \\cdot (-3)$');
    expect(substitute('$y = {{m}}x + {{u}}$', p, 'ru')).toBe('$y = -x + 1$');
    expect(substitute('$y = {{u}}x - {{m}}$', p, 'ru')).toBe('$y = x + 1$');
    expect(substitute('$-{{b}}x$', p, 'ru')).toBe('$3x$');
    expect(substitute('$x = {{b}}$, b = {{b}}', p, 'ru')).toBe('$x = -3$, b = −3');
  });

  it('prints expected formulas as LaTeX', () => {
    expect(expressionToTex('2*(x+1)').replace(/\s/g, '')).toBe('2\\cdot\\left(x+1\\right)');
    expect(expressionToTex('v^2 / (2 * g)')).not.toContain('mathrm');
  });
});

describe('worked solutions', () => {
  const solve = (solution: string, answer = 'u / r', decimals?: number) =>
    generateTask(
      taskSpecSchema.parse({
        type: 'number',
        params: [
          { name: 'u', kind: 'choice', values: [4] },
          { name: 'r', kind: 'choice', values: [3] },
          { name: 'b', kind: 'choice', values: [-3] },
        ],
        answer,
        ...(decimals === undefined ? {} : { decimals }),
      }),
      taskTextsSchema.parse({ statement: 'x', solution }),
      1,
      'ru',
    ).solution;

  it('computes steps from the parameters of the variant', () => {
    expect(solve('{{= u - 1}}, $x = {{= u * b}}$')).toBe('3, $x = -12$');
    expect(solve('$1 + {{= b * 2}}$')).toBe('$1 - 6$');
    expect(solve('${{= u / r | 2}}$')).toBe('$1{,}33$');
  });
  it('writes = or ≈ depending on rounding', () => {
    expect(solve('$I {{~ u / r}}$')).toBe('$I \\approx 1{,}33$');
    expect(solve('$I {{~ u / 2}}$')).toBe('$I = 2$');
  });
  it('puts negative values in brackets on request', () => {
    expect(solve('$8 - {{(b)}}$, $8 - {{(r)}}$')).toBe('$8 - (-3)$, $8 - 3$');
  });
  it('names the key, rounded as the task asks', () => {
    expect(solve('$I {{~ ans}}$, {{ans}}', 'u / r', 1)).toBe('$I \\approx 1{,}3$, 1,3');
    expect(solve('$I {{~ ans}}$', 'u * r', 1)).toBe('$I = 12$');
  });
  it('allows the key only in the solution', () => {
    const spec = { type: 'number', params: [], answer: '2' };
    const problems = (statement: string, solution: string) =>
      validateTemplate(spec, { ru: { statement, solution } }, 2).problems.map((p) => p.code);
    expect(problems('x', '{{ans}}')).toEqual([]);
    expect(problems('{{ans}}', 'x')).toEqual(['unknown_placeholder']);
    expect(problems('x', '{{= nope + 1}}')).toEqual(['generation_failed']);
  });
});

describe('number checker', () => {
  const exp = (
    value: number,
    extra: Partial<Extract<Expected, { type: 'number' }>> = {},
  ): Expected => ({ type: 'number', value, tolerance: {}, ...extra });
  it('parses comma, point, minus signs and fractions', () => {
    expect(parseNumberInput('3,5')).toBe(3.5);
    expect(parseNumberInput('−4')).toBe(-4);
    expect(parseNumberInput('1 200')).toBe(1200);
    expect(parseNumberInput('3/4')).toBe(0.75);
    expect(parseNumberInput('3/0')).toBeNull();
    expect(parseNumberInput('abc')).toBeNull();
  });
  it('applies rounding and tolerance', () => {
    expect(checkAnswer(exp(0.33, { decimals: 2 }), '0,33').status).toBe('correct');
    expect(checkAnswer(exp(0.33, { decimals: 2 }), '0,3333').status).toBe('correct');
    expect(checkAnswer(exp(0.33, { decimals: 2 }), '0,34').status).toBe('wrong');
    expect(checkAnswer(exp(9.8, { tolerance: { rel: 0.02 } }), '9,7').status).toBe('correct');
    expect(checkAnswer(exp(1), '').status).toBe('invalid');
    expect(checkAnswer(exp(1), 'один').status).toBe('invalid');
  });
});

describe('choice, ordering, matching, cloze checkers', () => {
  it('scores multi choice with partial credit', () => {
    const e: Expected = { type: 'multi_choice', correct: ['o1', 'o3'] };
    expect(checkAnswer(e, ['o3', 'o1'])).toEqual({ status: 'correct', score: 1 });
    expect(checkAnswer(e, ['o1'])).toEqual({ status: 'wrong', score: 0.5 });
    expect(checkAnswer(e, ['o1', 'o2'])).toEqual({ status: 'wrong', score: 0 });
  });
  it('checks ordering and matching', () => {
    expect(
      checkAnswer({ type: 'ordering', order: ['o2', 'o1', 'o3'] }, ['o2', 'o1', 'o3']).status,
    ).toBe('correct');
    expect(
      checkAnswer({ type: 'ordering', order: ['o2', 'o1', 'o3'] }, ['o1', 'o2', 'o3']).score,
    ).toBeCloseTo(1 / 3);
    const m: Expected = { type: 'matching', pairs: { l1: 'r2', l2: 'r1' } };
    expect(checkAnswer(m, { l1: 'r2', l2: 'r1' }).status).toBe('correct');
    expect(checkAnswer(m, { l1: 'r1', l2: 'r2' })).toEqual({ status: 'wrong', score: 0 });
    expect(checkAnswer(m, { l1: 'r2' }).status).toBe('invalid');
  });
  it('normalizes cloze answers', () => {
    const e: Expected = { type: 'cloze_word', accepted: ['гипотенуза'] };
    expect(checkAnswer(e, ' Гипотенуза. ').status).toBe('correct');
    expect(checkAnswer({ type: 'cloze_word', accepted: ['ёмкость'] }, 'емкость').status).toBe(
      'correct',
    );
    expect(checkAnswer(e, 'катет').status).toBe('wrong');
  });
});

describe('formula checker', () => {
  const e = (expression: string, variables = ['x']): Expected => ({
    type: 'formula',
    expression,
    variables,
    range: [-10, 10],
  });
  it('accepts equivalent expressions', () => {
    expect(checkAnswer(e('2*(x+1)'), '2x+2').status).toBe('correct');
    expect(checkAnswer(e('2*x+2'), '2\\left(x+1\\right)').status).toBe('correct');
    expect(checkAnswer(e('(x+1)^2'), 'x^2+2x+1').status).toBe('correct');
    expect(checkAnswer(e('x/2'), '0,5x').status).toBe('correct');
  });
  it('rejects different expressions', () => {
    expect(checkAnswer(e('x^2'), '2x').status).toBe('wrong');
    expect(checkAnswer(e('x+1'), 'x+y').status).toBe('wrong');
  });
  it('skips points outside the domain', () => {
    expect(checkAnswer(e('sqrt(x)'), '\\sqrt{x}').status).toBe('correct');
    expect(checkAnswer(e('1/x'), '\\frac{1}{x}').status).toBe('correct');
  });
  it('treats unreadable input as invalid, not wrong', () => {
    expect(checkAnswer(e('x+1'), 'x+').status).toBe('invalid');
    expect(checkAnswer(e('x+1'), '').status).toBe('invalid');
  });
  const status = (expected: Expected, latex: string) => checkAnswer(expected, latex).status;
  const pos = (expression: string, variables: string[]): Expected => ({
    type: 'formula',
    expression,
    variables,
    range: [1, 9],
  });
  it('accepts the name of the quantity before or after the formula', () => {
    const height = pos('v^2 / (2 * g)', ['v', 'g']);
    for (const s of [
      'h=\\frac{v^2}{2g}',
      '\\frac{v^2}{2g}=h',
      'h_{max}=\\frac{v^2}{2g}',
      '\\Delta h=\\frac{v^2}{2g}',
      'h=\\frac{mv^2}{2mg}=\\frac{v^2}{2g}',
      '=\\frac{v^2}{2g}',
    ])
      expect([s, status(height, s)]).toEqual([s, 'correct']);
    const shifted = e('sqrt(x) + 3');
    for (const s of ['y=\\sqrt{x}+3', 'y\\left(x\\right)=\\sqrt{x}+3', "f'(x)=\\sqrt x+3"])
      expect([s, status(shifted, s)]).toEqual([s, 'correct']);
  });
  it('still rejects a wrong formula after a name', () => {
    const height = pos('v^2 / (2 * g)', ['v', 'g']);
    expect(status(height, 'h=\\frac{v^2}{g}')).toBe('wrong');
    expect(status(height, 'h=\\frac{v^2}{2g}=\\frac{v^2}{g}')).toBe('wrong');
    expect(status(height, '2gh=v^2')).toBe('wrong');
    expect(status(height, 'h=')).toBe('invalid');
    // A false equation with the right formula in it is neither accepted nor counted as wrong.
    expect(status(height, '2h=\\frac{v^2}{2g}')).toBe('invalid');
  });
  it('reads e, i, f and d as the variables of the task', () => {
    expect(status(pos('e - i * r', ['e', 'i', 'r']), 'u=e-ir')).toBe('correct');
    expect(status(pos('d * f / (d - f)', ['d', 'f']), '\\frac{df}{d-f}')).toBe('correct');
    expect(status(pos('f * (a + b)', ['f', 'a', 'b']), 'f\\left(a+b\\right)')).toBe('correct');
    expect(status(pos('d * x', ['d', 'x']), '\\differentialD x')).toBe('correct');
    expect(status(e('exp(x)'), 'e^{x}')).toBe('correct');
  });
  it('does not let one answer change how the next one is read', () => {
    const force = pos('m * (g + a)', ['m', 'g', 'a']);
    checkAnswer(e('x'), 'm\\left(x\\right)+g\\left(x\\right)');
    expect(status(force, 'm\\left(g+a\\right)')).toBe('correct');
    expect(status(pos('sqrt(m / k)', ['m', 'k']), '\\sqrt{\\frac{m}{k}}')).toBe('correct');
  });
  it('accepts capitals unless the answer uses both cases of the letter', () => {
    const force = pos('b * i * l', ['b', 'i', 'l']);
    expect(status(force, 'F=BIl')).toBe('correct');
    expect(status(pos('2 * r', ['r']), 'R+r')).toBe('wrong');
  });
  it('reads tg, division by a colon and the degree sign', () => {
    expect(status(pos('tan(x)', ['x']), '\\operatorname{\\mathrm{tg}}x')).toBe('correct');
    expect(status(pos('log(8) / log(x)', ['x']), '\\log_{x}8')).toBe('correct');
    expect(status(pos('log(8) / log(x)', ['x']), '\\log_x8')).toBe('correct');
    expect(status(e('x / 2'), 'x:2')).toBe('correct');
    expect(status(pos('90 + x / 2', ['x']), '90^{\\circ}+\\frac{x}{2}')).toBe('correct');
  });
  it('bakes parameters into the expected expression', () => {
    const spec = taskSpecSchema.parse({
      type: 'formula',
      params: [{ name: 'k', kind: 'int', min: 2, max: 5 }],
      answer: 'k*(x + 1)',
      variables: ['x'],
    });
    const t = generateTask(
      spec,
      taskTextsSchema.parse({ statement: 'Вынесите множитель: ${{k}}x + {{k}}$' }),
      3,
      'ru',
    );
    const k = t.params.k!;
    expect(checkAnswer(t.expected, `${k}\\left(x+1\\right)`).status).toBe('correct');
    expect(checkAnswer(t.expected, `${k + 1}x+${k + 1}`).status).toBe('wrong');
  });
});

describe('validateTemplate', () => {
  it('passes a good template and returns samples', () => {
    const r = validateTemplate(linear, { ru: linearTexts });
    expect(r.ok).toBe(true);
    expect(r.samples.length).toBe(3);
  });
  it('finds structural problems', () => {
    expect(
      validateTemplate(
        { type: 'single_choice', correct: 5 },
        { ru: { statement: 'x', options: ['a', 'b'] } },
      ).problems.map((p) => p.code),
    ).toContain('correct_out_of_range');
    expect(validateTemplate(linear, { ru: { statement: '{{c}}' } }).problems[0]?.code).toBe(
      'unknown_placeholder',
    );
    expect(
      validateTemplate(
        { type: 'cloze_word' },
        { ru: { statement: 'нет пропуска', accepted: [] } },
      ).problems.map((p) => p.code),
    ).toEqual(['cloze_gap_missing', 'cloze_no_answers']);
    expect(validateTemplate(linear, { kk: linearTexts }).problems[0]?.code).toBe('ru_missing');
    expect(
      validateTemplate({ ...linear, constraints: ['a > 100'] }, { ru: linearTexts }).problems[0]
        ?.code,
    ).toBe('generation_failed');
  });
  it('prng is uniform enough', () => {
    const r = mulberry32(1);
    const buckets = [0, 0, 0, 0];
    for (let i = 0; i < 4000; i++) buckets[Math.floor(r() * 4)]!++;
    for (const b of buckets) expect(b).toBeGreaterThan(850);
  });
});
