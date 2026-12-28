export * from './spec.ts';
export * from './prng.ts';
export { formatNumber, substitute, placeholders, type EngineLocale } from './format.ts';
export {
  generateTask,
  drawParams,
  GenerationError,
  type GeneratedTask,
  type TaskPrompt,
  type PromptLab,
  type Expected,
} from './generate.ts';
export { checkAnswer, type Answer, type CheckResult } from './check/index.ts';
export { numberSlip, parseNumberInput, type NumberSlip } from './check/number.ts';
export { validateTemplate, type ValidationReport } from './validate.ts';
export { expressionToTex } from './expr.ts';
export * from './editor.ts';
export {
  figureSchema,
  buildFigure,
  FigureError,
  type FigureSpec,
  type FigureScene,
  type Prim,
  type Pt,
  type Tone,
} from './figure.ts';
export * from './autocheck.ts';
export * from './autopublish.ts';
