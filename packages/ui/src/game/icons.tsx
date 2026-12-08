import type { SVGProps } from 'react';

/** Line icons of the lab workbench (24 × 24, stroke = currentColor). Decorative: aria-hidden. */
function Icon({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export const LabIcons = {
  play: () => (
    <Icon>
      <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />
    </Icon>
  ),
  pause: () => (
    <Icon>
      <path d="M8.5 5.5v13M15.5 5.5v13" strokeWidth="2.6" />
    </Icon>
  ),
  toStart: () => (
    <Icon>
      <path d="M6 5.5v13M18 6l-9 6 9 6z" />
    </Icon>
  ),
  reset: () => (
    <Icon>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
      <path d="M4.5 4.5v4h4" />
    </Icon>
  ),
  view: () => (
    <Icon>
      <path d="M12 3.5 19.5 7.7v8.6L12 20.5l-7.5-4.2V7.7z" />
      <path d="M4.5 7.7 12 12l7.5-4.3M12 12v8.5" />
    </Icon>
  ),
  zoomIn: () => (
    <Icon>
      <path d="M12 5.5v13M5.5 12h13" />
    </Icon>
  ),
  zoomOut: () => (
    <Icon>
      <path d="M5.5 12h13" />
    </Icon>
  ),
  fullscreen: () => (
    <Icon>
      <path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15" />
    </Icon>
  ),
  exitFullscreen: () => (
    <Icon>
      <path d="M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5" />
    </Icon>
  ),
  rotate: () => (
    <Icon>
      <ellipse cx="12" cy="12" rx="8" ry="3.5" />
      <path d="M12 4v16" strokeDasharray="2 2.5" />
      <path d="m17.5 6.8 2.4.6-.9 2.3" />
    </Icon>
  ),
  move: () => (
    <Icon>
      <path d="M12 3.5v17M3.5 12h17" />
      <path d="m9.5 6 2.5-2.5L14.5 6M9.5 18l2.5 2.5 2.5-2.5M6 9.5 3.5 12 6 14.5M18 9.5l2.5 2.5-2.5 2.5" />
    </Icon>
  ),
  ruler: () => (
    <Icon>
      <path d="m3.5 15.5 12-12 5 5-12 12z" />
      <path d="m7.5 11.5 2 2M10.5 8.5l1.5 1.5M13.5 5.5l2 2" />
    </Icon>
  ),
  angle: () => (
    <Icon>
      <path d="M4 19.5h16M4 19.5 16 6" />
      <path d="M10.5 19.5a6.5 6.5 0 0 0-2-4.7" strokeDasharray="2 2" />
    </Icon>
  ),
  forces: () => (
    <Icon>
      <path d="M12 12V4.5M12 12l6 4.5M12 12l-6 4.5" />
      <path d="m9.5 7 2.5-2.5L14.5 7" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    </Icon>
  ),
  decompose: () => (
    <Icon>
      <path d="M6 6v12h12" strokeDasharray="2 2.5" />
      <path d="M6 18 18 6" />
      <path d="m14 6h4v4" />
    </Icon>
  ),
  axes: () => (
    <Icon>
      <path d="M6 18V4.5M6 18h13.5M6 18l-3 3" />
      <path d="m4 6.5 2-2 2 2M17 16l2 2-2 2" />
    </Icon>
  ),
  sliders: () => (
    <Icon>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </Icon>
  ),
  gauge: () => (
    <Icon>
      <path d="M4 16a8 8 0 1 1 16 0" />
      <path d="m12 16 4-5" />
    </Icon>
  ),
  chevron: () => (
    <Icon>
      <path d="m6 9.5 6 6 6-6" />
    </Icon>
  ),
};

export type LabIconName = keyof typeof LabIcons;
