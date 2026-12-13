/** Cookie of the student's lab theme (shared by the server layout and the client switch). */
export const LAB_THEME_COOKIE = 'knj-lab-theme';
export type LabTheme = 'light' | 'dark';
export const parseLabTheme = (v: string | undefined): LabTheme =>
  v === 'light' ? 'light' : 'dark';
