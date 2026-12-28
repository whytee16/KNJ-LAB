import type { FigureScene, TaskType } from '@knj/task-engine';

/** Prompt prepared on the server for rendering: all HTML comes from our sanitizing renderers. */
export interface RenderedPrompt {
  instanceId: string;
  type: TaskType;
  statementHtml: string;
  options?: { id: string; html: string }[];
  left?: { id: string; html: string }[];
  right?: { id: string; html: string; text: string }[];
  unit?: string;
  /** Decimal places a number answer is rounded to. */
  decimals?: number;
  variables?: string[];
  hintsHtml: string[];
  /** Drawing laid out by the engine (plain data, no HTML). */
  figure?: FigureScene;
  /** «Проверить в лаборатории» (ADR-0017): path of the lab opened with this task's numbers. */
  labHref?: string;
}
