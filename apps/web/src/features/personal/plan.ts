import { DIFFICULTIES, FREE_DIFFICULTY, type Difficulty } from '@knj/task-engine';
import { z } from 'zod';

/**
 * Personal practice (ADR-0023): which task this student gets next. Pure rules without AI and
 * without stored counters: everything follows from the student's own answers.
 */

/** Tasks in one set. */
export const SET_SIZE = 10;
/** Below this estimate a topic is a weak one. */
export const WEAK_BELOW = 0.7;
/** Until so many topics are tried, a set mostly looks for weak spots (diagnostics). */
export const DIAGNOSTIC_TOPICS = 8;

export const REASONS = ['mistake', 'weak', 'new', 'review'] as const;
export type Reason = (typeof REASONS)[number];

const level = z.enum(DIFFICULTIES);

/** Result of `public.personal_state`. Topics are in curriculum order. */
export const stateSchema = z.object({
  today: z.string(),
  topics: z.array(
    z.object({
      id: z.string(),
      subject: z.string(),
      /** Published templates per level. */
      levels: z.partialRecord(level, z.number()),
      /** Up to 10 last answers, newest first. */
      answers: z.array(z.object({ level, correct: z.boolean() })),
      lastDay: z.string().nullable(),
      skipped: z.boolean(),
    }),
  ),
  mistakes: z.array(
    z.object({
      template: z.string(),
      topic: z.string(),
      level,
      instance: z.string(),
      /** Days with a correct answer since the mistake; two days fix it. */
      rightDays: z.number(),
      /** First day the task may come back. */
      due: z.string(),
    }),
  ),
  fixed: z.number(),
});
export type PersonalState = z.infer<typeof stateSchema>;
export type TopicState = PersonalState['topics'][number];

/** Tasks already given in the current set, oldest first. */
export interface Given {
  template: string;
  topic: string;
  reason: Reason | null;
}

export type Pick =
  | { reason: 'mistake'; topic: string; level: Difficulty; template: string }
  | { reason: 'weak' | 'new' | 'review'; topic: string; level: Difficulty };

/**
 * How well the topic goes, 0..1: recent answers weigh more, and one neutral answer is mixed in so
 * that a single task does not decide everything. Null when there are no answers.
 */
export function skill(answers: TopicState['answers']): number | null {
  if (!answers.length) return null;
  let sum = WEAK_BELOW;
  let weight = 1;
  answers.forEach((a, i) => {
    const w = 0.85 ** i;
    weight += w;
    if (a.correct) sum += w;
  });
  return sum / weight;
}

export const isWeak = (t: TopicState): boolean => (skill(t.answers) ?? 1) < WEAK_BELOW;

/** Weak topics, the weakest first. */
export const weakTopics = (state: PersonalState): TopicState[] =>
  state.topics.filter(isWeak).sort((a, b) => skill(a.answers)! - skill(b.answers)!);

/** Mistakes that may come back today and are on a level the student can open. */
export const dueMistakes = (state: PersonalState, hasPass: boolean) =>
  state.mistakes.filter((m) => m.due <= state.today && (hasPass || m.level === FREE_DIFFICULTY));

/**
 * Level for the next task of a topic: three correct in a row raise it, two wrong in a row lower
 * it, otherwise it stays. A new topic starts at the medium level (easy without a pass).
 */
export function levelFor(topic: TopicState, hasPass: boolean): Difficulty | null {
  const open = DIFFICULTIES.map((d, i) => ({ d, i })).filter(
    ({ d }) => (hasPass || d === FREE_DIFFICULTY) && (topic.levels[d] ?? 0) > 0,
  );
  if (!open.length) return null;
  const last = topic.answers[0];
  let target = 1;
  let up = false;
  if (last) {
    target = DIFFICULTIES.indexOf(last.level);
    const other = topic.answers.findIndex(
      (a) => a.level !== last.level || a.correct !== last.correct,
    );
    const run = other < 0 ? topic.answers.length : other;
    if (last.correct && run >= 3) {
      target += 1;
      up = true;
    } else if (!last.correct && run >= 2) target -= 1;
  }
  // The nearest level that has tasks: upwards after a series of correct answers, else downwards.
  const below = open.filter(({ i }) => i <= target).at(-1);
  const above = open.find(({ i }) => i >= target);
  return (up ? (above ?? below) : (below ?? above))!.d;
}

const SHARES: Record<Reason, number> = { mistake: 4, weak: 3, new: 2, review: 1 };
const DIAGNOSTIC_SHARES: Record<Reason, number> = { mistake: 2, weak: 1, new: 7, review: 0 };

/** True while the site knows too little about the student. */
export const isDiagnostic = (state: PersonalState): boolean =>
  state.topics.filter((t) => t.answers.length).length < DIAGNOSTIC_TOPICS;

/** The next task of the set, or null when there is nothing to give. */
export function nextTask(state: PersonalState, given: Given[], hasPass: boolean): Pick | null {
  const last = given.at(-1);
  const times = (topic: string) => given.filter((g) => g.topic === topic).length;
  const usable = state.topics.flatMap((t) => {
    const l = levelFor(t, hasPass);
    return l ? [{ ...t, next: l }] : [];
  });
  const topicPick = (
    reason: 'weak' | 'new' | 'review',
    t: (typeof usable)[number] | undefined,
  ): Pick | undefined => t && { reason, topic: t.id, level: t.next };

  // A mistake never comes back at once: at least two other tasks in between.
  const justGiven = new Set(given.slice(-2).map((g) => g.template));
  const mistake = dueMistakes(state, hasPass).find((m) => !justGiven.has(m.template));

  // Not the same topic twice in a row and at most three times in a set.
  const weak = usable
    .filter((t) => isWeak(t) && t.id !== last?.topic && times(t.id) < 3)
    .sort((a, b) => skill(a.answers)! - skill(b.answers)!)[0];

  // Subjects take turns, topics go in the order of the curriculum.
  const subjectTimes = new Map<string, number>();
  for (const g of given) {
    const s = state.topics.find((t) => t.id === g.topic)?.subject;
    if (s) subjectTimes.set(s, (subjectTimes.get(s) ?? 0) + 1);
  }
  const fresh = usable
    .filter((t) => !t.answers.length && !t.skipped)
    .sort((a, b) => (subjectTimes.get(a.subject) ?? 0) - (subjectTimes.get(b.subject) ?? 0))[0];

  const byAge = usable
    .filter((t) => t.answers.length && !isWeak(t))
    .sort((a, b) => times(a.id) - times(b.id) || a.lastDay!.localeCompare(b.lastDay!));
  const review = byAge.find((t) => t.id !== last?.topic) ?? byAge[0];

  const options: Partial<Record<Reason, Pick>> = {
    mistake: mistake && {
      reason: 'mistake',
      topic: mistake.topic,
      level: mistake.level,
      template: mistake.template,
    },
    weak: topicPick('weak', weak),
    new: topicPick('new', fresh),
    review: topicPick('review', review),
  };
  const shares = isDiagnostic(state) ? DIAGNOSTIC_SHARES : SHARES;
  const open = REASONS.filter((r) => options[r]);
  if (!open.length) {
    // Only one weak topic is left and it was just given: better again than an empty set.
    const any = usable.filter(isWeak).sort((a, b) => times(a.id) - times(b.id))[0];
    return topicPick('weak', any) ?? null;
  }
  // The kind that lags behind its share of the set the most.
  const total = open.reduce((s, r) => s + shares[r], 0) || 1;
  const lag = (r: Reason) =>
    (shares[r] / total) * (given.length + 1) - given.filter((g) => g.reason === r).length;
  return options[open.reduce((best, r) => (lag(r) > lag(best) + 1e-9 ? r : best))]!;
}
