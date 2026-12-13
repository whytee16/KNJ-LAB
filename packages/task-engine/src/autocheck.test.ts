import { describe, expect, it } from 'vitest';
import {
  arithmeticProblems,
  autocheckTemplate,
  autocheckTopic,
  finalNumber,
  parseTables,
} from './autocheck.ts';

const theory = [
  '| $t$, °C | $\\rho_н$, г/м³ |',
  '|---|---|',
  '| 10 | 9,4 |',
  '| 15 | 12,8 |',
  '| 20 | 17,3 |',
  '| 25 | 23 |',
  '',
  'Масса пара: $m = \\rho V = 8{,}65 \\cdot 60$ = **519 г**.',
  '$\\varphi_2 = 9{,}2 / 12{,}8 \\cdot 100\\%$ ≈ **72 %**.',
].join('\n');

const humidity = {
  type: 'number',
  params: [{ name: 'k', kind: 'choice', values: [0, 1, 2, 3] }],
  derived: [
    { name: 'tc', expr: '[10, 15, 20, 25][k + 1]' },
    { name: 'rn', expr: '[9.4, 12.8, 17.3, 23][k + 1]' },
  ],
  answer: '0.5 * rn',
  tolerance: { rel: 0.01 },
  unit: 'г/м³',
};
const humidityTexts = {
  ru: {
    statement: 'Воздух при {{tc}} °C, влажность 50 %. Найдите плотность пара.',
    solution: '$\\rho = 0{,}5 \\cdot {{rn}}$ г/м³.',
  },
};

describe('text helpers', () => {
  it('reads a final number only when it is a result', () => {
    expect(finalNumber('$m = 8{,}65 \\cdot 60 = 519$ г.')?.value).toBe(519);
    expect(finalNumber('$m = \\rho V$ = **519 г**.')?.value).toBe(519);
    // An equation to solve ends with given data, not with the answer.
    expect(finalNumber('$2x + 1 = 7$.')).toBeNull();
    expect(finalNumber('$\\mu = \\operatorname{tg} 30^\\circ$.')).toBeNull();
  });

  it('recomputes arithmetic in the theory and skips formulas', () => {
    expect(arithmeticProblems(theory)).toEqual([]);
    expect(arithmeticProblems('$8{,}65 \\cdot 60 = 529$')).toHaveLength(1);
    expect(arithmeticProblems('$x^2 - 9 = 0$')).toEqual([]);
    expect(arithmeticProblems('$\\dfrac{6 + 8 - 10}{2} = 2$')).toEqual([]);
  });

  it('parses markdown tables with decimal commas', () => {
    const [t] = parseTables(theory);
    expect(t!.columns[0]).toEqual([10, 15, 20, 25]);
    expect(t!.columns[1]).toEqual([9.4, 12.8, 17.3, 23]);
  });
});

describe('template checks', () => {
  it('passes a correct template', () => {
    expect(autocheckTemplate(humidity, humidityTexts, 'a')).toEqual([]);
  });

  it('flags a bold result that disagrees with the key', () => {
    const flags = autocheckTemplate(
      { type: 'number', params: [{ name: 'a', kind: 'int', min: 2, max: 9 }], answer: 'a * 3' },
      { ru: { statement: 'Найдите $3 \\cdot {{a}}$.', solution: '$3 \\cdot {{a}}$ = **{{a}}**' } },
      'x',
    );
    expect(flags).toContainEqual(
      expect.objectContaining({ code: 'solution_answer_mismatch', level: 'error', template: 'x' }),
    );
  });

  it('flags a tolerance wider than the answer', () => {
    const flags = autocheckTemplate(
      {
        type: 'number',
        params: [{ name: 'a', kind: 'choice', values: [0.2, 0.5] }],
        answer: 'a',
        tolerance: { abs: 1 },
      },
      { ru: { statement: 'Чему равно {{a}}?' } },
    );
    expect(flags.map((f) => f.code)).toContain('tolerance_too_wide');
    expect(flags.map((f) => f.code)).toContain('no_solution');
  });

  it('flags options equal as numbers, broken math and decimal points', () => {
    const flags = autocheckTemplate(
      { type: 'single_choice', correct: 0 },
      {
        ru: { statement: 'Выберите $\\frac{1}{2$. Ответ 0.5', options: ['0,5 м', '0,50 м', '1 м'] },
      },
    );
    const codes = flags.map((f) => f.code);
    expect(codes).toContain('options_equal_numbers');
    expect(codes).toContain('math_unbalanced');
    expect(codes).toContain('decimal_point');
  });

  it('keeps options with other units or words apart', () => {
    const flags = autocheckTemplate(
      { type: 'single_choice', correct: 0 },
      {
        ru: { statement: 'Куда?', options: ['6 Н вправо', '6 Н влево', '3', '3x'], solution: '-' },
      },
    );
    expect(flags).toEqual([]);
  });
});

describe('topic checks', () => {
  it('passes a consistent topic', () => {
    const r = autocheckTopic({ theory }, [{ id: 'a', spec: humidity, texts: humidityTexts }], 30);
    expect(r).toMatchObject({ ok: true, flags: [], templates: 1 });
  });

  it('flags a template value that disagrees with the table', () => {
    const typo = {
      ...humidity,
      derived: [humidity.derived[0], { name: 'rn', expr: '[9.4, 12.8, 17.5, 23][k + 1]' }],
    };
    const r = autocheckTopic({ theory }, [{ id: 'a', spec: typo, texts: humidityTexts }], 30);
    expect(r.ok).toBe(false);
    expect(r.flags).toEqual([
      expect.objectContaining({
        code: 'table_mismatch',
        template: 'a',
        detail: expect.stringContaining('17,3'),
      }),
    ]);
  });

  it('flags wrong arithmetic in a worked example', () => {
    const r = autocheckTopic({ theory: theory.replace('**519 г**', '**590 г**') }, [], 30);
    expect(r.flags).toEqual([expect.objectContaining({ code: 'theory_arithmetic' })]);
  });

  it('flags two templates with the same statement and different answers', () => {
    const other = { ...humidity, answer: '0.6 * rn' };
    const r = autocheckTopic(
      { theory },
      [
        { id: 'a', spec: humidity, texts: humidityTexts },
        { id: 'b', spec: other, texts: humidityTexts },
      ],
      30,
    );
    expect(r.flags.map((f) => f.code)).toEqual(['same_statement_other_answer']);
  });
});
