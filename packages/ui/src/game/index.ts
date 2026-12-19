export { GameLayout, GameHeader, GameInstructions, GameHints, GameNavigation } from './layout.tsx';
export { GameWorkspace } from './workspace.tsx';
export {
  ChoiceControl,
  GameControls,
  ParamControl,
  snapToRange,
  type RangeSpec,
} from './controls.tsx';
export {
  GameReadouts,
  GameFeedback,
  GameProgress,
  GameResults,
  type Readout,
} from './readouts.tsx';
export { GameChart, niceStep, ticks, rangeTicks, useMeasuredWidth } from './chart.tsx';
export {
  LabWorkbench,
  LabToolRail,
  LabToolDivider,
  LabToggleTool,
  LabModeTool,
  LabPanel,
  LabLegend,
  LabValues,
  LabTransport,
  type LegendItem,
  type ValueItem,
} from './workbench.tsx';
export { LabIcons, type LabIconName } from './icons.tsx';
export { readSeries } from './chart.tsx';
export {
  LabModeSwitch,
  LabTaskCard,
  LabIssues,
  InstrumentDial,
  LabSpeed,
  LabTable,
  LAB_SPEEDS,
  fmtNum,
  type LabMode,
  type LabCheckStatus,
  type LabCheckView,
  type LabIssueView,
  type InstrumentReadingView,
} from './kit.tsx';
export { StudioFrameContext } from './studio-frame.ts';
export {
  LabStage,
  LabStageContext,
  LabIntro,
  LabCards,
  LabCard,
  LabObservations,
  LabChartCard,
  LabInsight,
  type Observation,
} from './stage.tsx';
