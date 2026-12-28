import { describe, expect, it } from 'vitest';
import { AUTOCHECK_RULES, autocheckTemplate, autocheckTopic } from './autocheck.ts';
import {
  planAutopublish,
  runAutopublish,
  type AutopublishDb,
  type AutopublishPlan,
} from './autopublish.ts';

const number = (answer: string, extra: object = {}) => ({
  type: 'number',
  params: [],
  constraints: [],
  answer,
  tolerance: {},
  ...extra,
});
const ru = (statement: string, extra: object = {}) => ({
  ru: { statement, solution: 'По определению.', ...extra },
});
const codes = (spec: unknown, texts: Parameters<typeof autocheckTemplate>[1]) =>
  autocheckTemplate(spec, texts, 't', 20).map((f) => f.code);

// Each case is a defect the earlier rules let through (content audit of 27.12.2026) and its fix.
describe('defects a student would stumble on', () => {
  it('finds a blank inside a formula', () => {
    const cloze = { type: 'cloze_word' };
    const accepted = { accepted: ['1'] };
    expect(codes(cloze, ru('Производная $x^n$ равна $n x^{n - ___}$.', accepted))).toEqual([
      'gap_in_formula',
    ]);
    expect(codes(cloze, ru('Равна $n x^{n - m}$, где $m$ = ___.', accepted))).toEqual([]);
  });

  it('finds an option made of a lone sign', () => {
    const spec = { type: 'single_choice', correct: 0 };
    expect(codes(spec, ru('Знак $\\sin 2$?', { options: ['+', '−', '0'] }))).toEqual([
      'option_sign',
    ]);
    expect(codes(spec, ru('Знак $\\sin 2$?', { options: ['$+$', '$-$', '0'] }))).toEqual([]);
  });

  it('finds rounding that is missing or contradicts the key', () => {
    expect(codes(number('sqrt(45)'), ru('Найдите наибольшее значение.'))).toEqual([
      'rounding_missing',
    ]);
    const three = number('1 / 8', { decimals: 3 });
    expect(codes(three, ru('Найдите предел (до сотых).'))).toEqual(['rounding_mismatch']);
    expect(codes(three, ru('Найдите предел (до тысячных).'))).toEqual([]);
    // Exact after rounding: nothing to complain about.
    expect(codes(number('1 / 2', { decimals: 3 }), ru('Найдите предел (до сотых).'))).toEqual([]);
  });

  it('finds an answer that cannot be true', () => {
    expect(codes(number('0'), ru('Найдите площадь треугольника.'))).toEqual(['impossible_answer']);
    expect(codes(number('2.5'), ru('Сколько кирпичей нужно убрать?'))).toEqual([
      'impossible_answer',
    ]);
    expect(codes(number('140'), ru('Найдите КПД двигателя.'))).toEqual(['impossible_answer']);
    expect(codes(number('1.2'), ru('Найдите вероятность события.'))).toEqual(['impossible_answer']);
  });

  it('does not mistake a legitimate answer for an impossible one', () => {
    expect(codes(number('0'), ru('Найдите расстояние от точки до прямой.'))).toEqual([]);
    expect(codes(number('-3'), ru('На сколько изменится длина? Найдите изменение длины.'))).toEqual(
      [],
    );
    expect(codes(number('4.2'), ru('Сколько оборотов в секунду делает колесо?'))).toEqual([]);
    expect(codes(number('392'), ru('Сколько километров проедет автомобиль, КПД 30 %?'))).toEqual(
      [],
    );
  });
});

describe('planAutopublish', () => {
  it('holds back only what is flagged', () => {
    const report = autocheckTopic(
      { theory: 'Теория' },
      [
        { id: 'ok', spec: number('2'), texts: ru('Сколько будет 1 + 1?') },
        // A warning holds a task too: there is nobody to read it.
        { id: 'warn', spec: number('3'), texts: ru('Сколько будет 1 + 2?', { solution: '' }) },
        { id: 'a', spec: number('4'), texts: ru('Чему равен x?') },
        { id: 'b', spec: number('5'), texts: ru('Чему равен x?') },
      ],
      5,
    );
    const plan = planAutopublish(report);
    expect(plan.textOk).toBe(true);
    // Contradicting tasks are both held: it is not known which one is right.
    expect(plan.held.sort()).toEqual(['a', 'b', 'warn']);
    expect(plan.flags[0]!.level).toBe('error');
  });

  it('holds back the topic when its text is flagged', () => {
    const plan = planAutopublish(autocheckTopic({ theory: '$8{,}65 \\cdot 60 = 529$' }, [], 5));
    expect(plan).toMatchObject({ textOk: false, held: [] });
  });
});

describe('runAutopublish', () => {
  function fakeDb(broken: string[] = []) {
    const published: { id: string; plan: AutopublishPlan; rules: number }[] = [];
    const db: AutopublishDb = {
      queue: async () => ['1', '2', '3'],
      load: async (id) => {
        if (broken.includes(id)) throw new Error('changed');
        return { topicVersion: 'v', templateVersions: {}, theory: 'Теория', templates: [] };
      },
      publish: async (id, _m, plan, _runs, rules) => {
        published.push({ id, plan, rules });
        return { text: true, tasks: 2, held: 1, withdrawn: 0 };
      },
      holdLowSuccess: async () => 4,
    };
    return { db, published };
  }

  it('goes on after a topic that failed', async () => {
    const { db, published } = fakeDb(['2']);
    const r = await runAutopublish(db, { runs: 5 });
    expect(published.map((p) => p.id)).toEqual(['1', '3']);
    expect(published[0]!.rules).toBe(AUTOCHECK_RULES);
    expect(r).toMatchObject({ checked: 2, topics: 2, tasks: 4, held: 2, lowSuccess: 4, errors: 1 });
  });

  it('leaves the rest for the next run when the time is up', async () => {
    const { db } = fakeDb();
    let clock = 0;
    const r = await runAutopublish(db, { runs: 5, budgetMs: 2, now: () => clock++ });
    expect(r).toMatchObject({ checked: 1, left: 2 });
  });

  it('can be limited to one topic', async () => {
    const { db, published } = fakeDb();
    await runAutopublish(db, { runs: 5, only: '3' });
    expect(published.map((p) => p.id)).toEqual(['3']);
  });
});
