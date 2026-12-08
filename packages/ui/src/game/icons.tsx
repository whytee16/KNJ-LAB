import {
  Axis3d,
  Box,
  ChevronDown,
  DraftingCompass,
  Gauge,
  Maximize,
  Minimize,
  Minus,
  Move,
  MoveUpRight,
  Pause,
  Play,
  Plus,
  Rotate3d,
  RotateCcw,
  Ruler,
  SkipBack,
  SlidersHorizontal,
  Split,
  type LucideIcon,
} from 'lucide-react';

/**
 * Icons of the lab workbench: Lucide (ISC licence), one consistent 1.75 px line set.
 * Imported one by one, so only these icons reach the bundle. Decorative: aria-hidden.
 */
function wrap(Icon: LucideIcon, filled = false) {
  function LabIcon() {
    return (
      <Icon
        size={20}
        strokeWidth={1.75}
        aria-hidden="true"
        focusable="false"
        fill={filled ? 'currentColor' : 'none'}
      />
    );
  }
  return LabIcon;
}

export const LabIcons = {
  play: wrap(Play, true),
  pause: wrap(Pause, true),
  toStart: wrap(SkipBack),
  reset: wrap(RotateCcw),
  view: wrap(Box),
  zoomIn: wrap(Plus),
  zoomOut: wrap(Minus),
  fullscreen: wrap(Maximize),
  exitFullscreen: wrap(Minimize),
  rotate: wrap(Rotate3d),
  move: wrap(Move),
  ruler: wrap(Ruler),
  angle: wrap(DraftingCompass),
  forces: wrap(MoveUpRight),
  decompose: wrap(Split),
  axes: wrap(Axis3d),
  sliders: wrap(SlidersHorizontal),
  gauge: wrap(Gauge),
  chevron: wrap(ChevronDown),
};

export type LabIconName = keyof typeof LabIcons;
