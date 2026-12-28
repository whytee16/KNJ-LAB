import type { Difficulty } from '@knj/task-engine';
import { describe, expect, it } from 'vitest';
import {
  levelFor,
  nextTask,
  SET_SIZE,
  skill,
  weakTopics,
  type Given,
  type PersonalState,
  type TopicState,
} from './plan';

const LEVELS = { easy: 5, medium: 5, sufficient: 5, hard: 5 };
/** `answers`: newest first, "+" correct and "-" wrong, all on one level. */
const topic = (id: string, answers = '', over: Partial<TopicState> = {}): TopicState => ({
  id,
  subject: 'algebra',
  levels: LEVELS,
  answers: [...answers].map((c) => ({ level: 'medium' as const, correct: c === '+' })),
  lastDay: answers ? '2027-01-10' : null,
  skipped: false,
  ...over,
});
const mistake = (template: string, topicId: string, due = '2027-01-18') => ({
  template,
  topic: topicId,
  level: 'medium' as Difficulty,
  instance: `i-${template}`,
  rightDays: 0,
  due,
});
const state = (topics: TopicState[], mistakes: PersonalState['mistakes'] = []): PersonalState => ({
  today: '2027-01-18',
  topics,
  mistakes,
  fixed: 0,
});
const known = (n: number) => Array.from({ length: n }, (_, i) => topic(`ok${i}`, '++++'));

/** Plays a whole set; `solve` answers each task. */
function play(s: PersonalState, solve: (topicId: string) => boolean, hasPass = true): Given[] {
  const given: Given[] = [];
  for (let i = 0; i < SET_SIZE; i++) {
    const p = nextTask(s, given, hasPass);
    if (!p) break;
    given.push({
      template: p.reason === 'mistake' ? p.template : `${p.topic}-${i}`,
      topic: p.topic,
      reason: p.reason,
    });
    const correct = solve(p.topic);
    s = {
      ...s,
      topics: s.topics.map((t) =>
        t.id === p.topic
          ? {
              ...t,
              lastDay: s.today,
              answers: [{ level: p.level, correct }, ...t.answers].slice(0, 10),
            }
          : t,
      ),
      mistakes:
        p.reason === 'mistake' && correct
          ? s.mistakes.filter((m) => m.template !== p.template)
          : s.mistakes,
    };
  }
  return given;
}
const count = (given: Given[], reason: string) => given.filter((g) => g.reason === reason).length;

describe('skill', () => {
  it('knows nothing without answers', () => expect(skill([])).toBeNull());
  it('one mistake makes a topic suspicious, one correct answer does not', () => {
    expect(skill(topic('a', '-').answers)!).toBeLessThan(0.7);
    expect(skill(topic('a', '+').answers)!).toBeGreaterThan(0.7);
  });
  it('recent answers weigh more: the student who has learned the topic leaves the list', () => {
    expect(skill(topic('a', '+++++-----').answers)!).toBeGreaterThan(
      skill(topic('a', '-----+++++').answers)!,
    );
    expect(weakTopics(state([topic('a', '++-'), topic('b', '-++'), topic('c', '--')]))).toEqual([
      topic('c', '--'),
      topic('b', '-++'),
    ]);
  });
});

describe('level', () => {
  it('starts at the medium level, without a pass at the free one', () => {
    expect(levelFor(topic('a'), true)).toBe('medium');
    expect(levelFor(topic('a'), false)).toBe('easy');
  });
  it('goes up after three correct answers and down after two wrong ones', () => {
    expect(levelFor(topic('a', '++'), true)).toBe('medium');
    expect(levelFor(topic('a', '+++'), true)).toBe('sufficient');
    expect(levelFor(topic('a', '-'), true)).toBe('medium');
    expect(levelFor(topic('a', '--'), true)).toBe('easy');
  });
  it('skips levels without tasks and never leaves the scale', () => {
    expect(levelFor(topic('a', '+++', { levels: { medium: 1, hard: 1 } }), true)).toBe('hard');
    expect(levelFor(topic('a', '--', { levels: { medium: 1 } }), true)).toBe('medium');
    const top = topic('a', '', { answers: Array(3).fill({ level: 'hard', correct: true }) });
    expect(levelFor(top, true)).toBe('hard');
    expect(levelFor(topic('a', '', { levels: { hard: 3 } }), false)).toBeNull();
  });
});

describe('next task', () => {
  it('has nothing to give without topics', () => {
    expect(nextTask(state([]), [], true)).toBeNull();
    expect(nextTask(state([topic('a', '', { levels: { hard: 1 } })]), [], false)).toBeNull();
  });

  it('a new student gets different topics and subjects in turn', () => {
    const topics = ['algebra', 'geometry', 'physics'].flatMap((subject) =>
      Array.from({ length: 6 }, (_, i) => topic(`${subject}${i}`, '', { subject })),
    );
    const given = play(state(topics), () => true);
    expect(given.slice(0, 6).map((g) => g.topic)).toEqual([
      'algebra0',
      'geometry0',
      'physics0',
      'algebra1',
      'geometry1',
      'physics1',
    ]);
    expect(count(given, 'new')).toBeGreaterThanOrEqual(8);
  });

  it('two students with different answers get different sets', () => {
    const topics = Array.from({ length: 12 }, (_, i) => topic(`t${i}`));
    const a = play(state(topics), (id) => id !== 't0');
    const b = play(state(topics), (id) => id !== 't1');
    expect(a.filter((g) => g.reason === 'weak').every((g) => g.topic === 't0')).toBe(true);
    expect(b.filter((g) => g.reason === 'weak').every((g) => g.topic === 't1')).toBe(true);
    expect(a).not.toEqual(b);
  });

  it('mixes mistakes, weak topics, new topics and repetition', () => {
    const s = state(
      [...known(8), topic('w1', '--'), topic('w2', '-+-'), topic('n1'), topic('n2'), topic('n3')],
      ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'].map((m) => mistake(m, 'w1')),
    );
    const given = play(s, () => true);
    expect(given).toHaveLength(SET_SIZE);
    expect(given[0]!.reason).toBe('mistake');
    expect(count(given, 'mistake')).toBe(4);
    expect(count(given, 'weak')).toBeGreaterThanOrEqual(2);
    expect(count(given, 'new')).toBe(2);
  });

  it('a mistake waits for its day and for two other tasks', () => {
    const topics = [...known(8), topic('w', '-')];
    expect(nextTask(state(topics, [mistake('m', 'w', '2027-01-19')]), [], true)!.reason).not.toBe(
      'mistake',
    );
    const s = state(topics, [mistake('m', 'w')]);
    const g = (template: string): Given => ({ template, topic: 'ok1', reason: 'review' });
    expect(nextTask(s, [g('m'), g('x')], true)!.reason).not.toBe('mistake');
    expect(nextTask(s, [g('m'), g('x'), g('y')], true)).toMatchObject({ template: 'm' });
  });

  it('without a pass paid mistakes are not offered', () => {
    const s = state([...known(8), topic('w', '-')], [mistake('m', 'w')]);
    for (const g of play(s, () => false, false)) expect(g.reason).not.toBe('mistake');
  });

  it('a skipped topic is not offered as new', () => {
    const s = state([topic('a', '', { skipped: true }), topic('b')]);
    expect(nextTask(s, [], true)).toMatchObject({ topic: 'b' });
  });

  it('one weak topic still fills the set', () => {
    expect(play(state([topic('only', '-')]), () => false)).toHaveLength(SET_SIZE);
  });
});
