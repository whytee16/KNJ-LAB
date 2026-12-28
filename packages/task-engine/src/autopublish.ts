/**
 * Automatic publishing of topics (ADR-0022): check a topic, hold back what is flagged, publish the
 * rest. The database decides what may be published at all (autopublish_topic); this module only
 * runs the checks. The site (hourly job) and scripts/autopublish.ts share it.
 */
import {
  autocheckTopic,
  AUTOCHECK_RULES,
  AUTOCHECK_RUNS,
  type AutocheckFlag,
  type AutocheckReport,
  type TemplateInput,
} from './autocheck.ts';

/** Flags stored per check: enough to read, bounded so one broken template cannot flood the table. */
export const MAX_STORED_FLAGS = 300;

export interface AutopublishPlan {
  /** Templates with any flag, errors and warnings alike: nobody is there to read a warning. */
  held: string[];
  /** No flags on the topic text itself. */
  textOk: boolean;
  /** Errors first. */
  flags: AutocheckFlag[];
}

export function planAutopublish(report: AutocheckReport): AutopublishPlan {
  const held = new Set<string>();
  for (const f of report.flags) {
    if (f.template) held.add(f.template);
    // Two tasks that contradict each other: it is not known which one is right.
    if (f.related) held.add(f.related);
  }
  return {
    held: [...held],
    textOk: report.flags.every((f) => f.template),
    flags: [
      ...report.flags.filter((f) => f.level === 'error'),
      ...report.flags.filter((f) => f.level !== 'error'),
    ].slice(0, MAX_STORED_FLAGS),
  };
}

export interface TopicMaterial {
  topicVersion: string | null;
  templateVersions: Record<string, number>;
  /** RU theory; null when the topic has no text. */
  theory: string | null;
  templates: TemplateInput[];
}

export interface PublishOutcome {
  /** The topic text was published by this run. */
  text: boolean;
  tasks: number;
  held: number;
  /** Tasks published earlier that newer rules took off the shelf. */
  withdrawn: number;
}

export interface AutopublishDb {
  queue(rules: number): Promise<string[]>;
  load(topicId: string): Promise<TopicMaterial>;
  publish(
    topicId: string,
    material: TopicMaterial,
    plan: AutopublishPlan,
    runs: number,
    rules: number,
  ): Promise<PublishOutcome>;
  /** Takes tasks almost nobody solves off the shelf; returns how many. */
  holdLowSuccess(): Promise<number>;
}

export interface AutopublishResult {
  checked: number;
  topics: number;
  tasks: number;
  held: number;
  withdrawn: number;
  lowSuccess: number;
  errors: number;
  /** Topics left for the next run because the time was up. */
  left: number;
}

/**
 * One run. A topic that fails (or changes while it is checked) is skipped and tried again next
 * time; the others are not affected.
 */
export async function runAutopublish(
  db: AutopublishDb,
  options: {
    budgetMs?: number;
    /** Only this topic, if it is in the queue. */
    only?: string;
    runs?: number;
    now?: () => number;
    onTopic?: (topicId: string, outcome: PublishOutcome | Error) => void;
  } = {},
): Promise<AutopublishResult> {
  const { budgetMs = Infinity, only, runs = AUTOCHECK_RUNS, now = Date.now, onTopic } = options;
  const result: AutopublishResult = {
    checked: 0,
    topics: 0,
    tasks: 0,
    held: 0,
    withdrawn: 0,
    lowSuccess: 0,
    errors: 0,
    left: 0,
  };
  const started = now();
  result.lowSuccess = await db.holdLowSuccess();
  const queue = (await db.queue(AUTOCHECK_RULES)).filter((id) => !only || id === only);
  for (const [i, topicId] of queue.entries()) {
    if (now() - started >= budgetMs) {
      result.left = queue.length - i;
      break;
    }
    try {
      const material = await db.load(topicId);
      const report = autocheckTopic(
        material.theory === null ? null : { theory: material.theory, locale: 'ru' },
        material.templates,
        runs,
      );
      const outcome = await db.publish(
        topicId,
        material,
        planAutopublish(report),
        runs,
        AUTOCHECK_RULES,
      );
      result.checked += 1;
      result.topics += outcome.text ? 1 : 0;
      result.tasks += outcome.tasks;
      result.held += outcome.held;
      result.withdrawn += outcome.withdrawn;
      onTopic?.(topicId, outcome);
    } catch (e) {
      result.errors += 1;
      onTopic?.(topicId, e instanceof Error ? e : new Error(String(e)));
    }
  }
  return result;
}
