export { isBlocked, issue, type Issue, type IssueKind } from './issues.ts';
export { concealer, concealIssue } from './conceal.ts';
export {
  parseState,
  overLimits,
  type AskSpec,
  type ExplainStep,
  type KitLab,
  type KitSolution,
  type Preset,
} from './kit-lab.ts';
export {
  looksLikeUnitSlip,
  convertUnit,
  dimensionOf,
  isKitUnit,
  SI_FACTOR,
  type KitUnit,
} from './units.ts';
export {
  checkAnswer,
  parseAnswer,
  withinTolerance,
  DEFAULT_TOLERANCE,
  type CheckResult,
  type CheckStatus,
  type Tolerance,
} from './check.ts';
export {
  INSTRUMENTS,
  readInstrument,
  bestRange,
  type InstrumentKind,
  type InstrumentRange,
  type InstrumentSpec,
  type Reading,
} from './instruments.ts';
export {
  G_DEFAULT,
  G_CHOICES,
  SUBSTANCES,
  RESISTIVITY,
  ELEMENTARY_CHARGE,
  PLANCK,
  SPEED_OF_LIGHT,
  type Substance,
  type SubstanceKey,
  type WireMaterial,
} from './constants.ts';
export { rk4Step, integrate, solveLinear, type Derivative } from './numeric.ts';
export { toCsv } from './table.ts';
export {
  labExpected,
  checkLabTask,
  type LabTaskLink,
  type LabExpected,
  type LabTaskCheck,
} from './task-check.ts';
