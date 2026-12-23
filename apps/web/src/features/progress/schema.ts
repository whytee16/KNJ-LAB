import { z } from 'zod';

const subject = z.enum(['algebra', 'geometry', 'physics']);

/** Totals of a period, as `private.student_period` returns them (ids, no titles). */
export const periodSchema = z.object({
  solved: z.number(),
  correct: z.number(),
  activeDays: z.number(),
  minutes: z.number(),
  labSessions: z.number(),
  tests: z.number(),
  testPercent: z.number().nullable(),
  subjects: z.array(z.object({ subject, solved: z.number(), correct: z.number() })),
  studied: z.array(z.string()),
  mastered: z.array(z.string()),
  weak: z.array(z.object({ topic: z.string(), solved: z.number(), correct: z.number() })),
  /** Only in stored reports: tasks solved in the 14 days before. */
  previousSolved: z.number().optional(),
});
export type Period = z.infer<typeof periodSchema>;

export const ACHIEVEMENTS = [
  'tasks_10',
  'tasks_100',
  'tasks_500',
  'streak_7',
  'streak_30',
  'perfect_test',
  'first_mastery',
  'master_algebra',
  'master_geometry',
  'master_physics',
] as const;
export type AchievementCode = (typeof ACHIEVEMENTS)[number];

export const progressSchema = z.object({
  solved: z.number(),
  correct: z.number(),
  xp: z.number(),
  streak: z.object({ current: z.number(), best: z.number() }),
  week: periodSchema,
  month: periodSchema,
  days: z.array(z.object({ day: z.string(), solved: z.number() })),
  subjects: z.array(z.object({ subject, topics: z.number(), mastered: z.number() })),
  achievements: z.array(z.object({ code: z.enum(ACHIEVEMENTS), earnedAt: z.string().nullable() })),
});
export type StudentProgress = z.infer<typeof progressSchema>;

const levelInfo = z.object({ answers: z.number(), accuracy: z.number() });
export const topicProgressSchema = z.object({
  masteredAt: z.string().nullable(),
  levels: z.partialRecord(z.enum(['easy', 'medium', 'sufficient', 'hard']), levelInfo),
  testBest: z.number().nullable(),
  need: z.object({
    levels: z.number(),
    answers: z.number(),
    accuracy: z.number(),
    test: z.number(),
  }),
});
export type TopicProgress = z.infer<typeof topicProgressSchema>;

export const percent = (part: number, whole: number): number =>
  whole > 0 ? Math.round((100 * part) / whole) : 0;
