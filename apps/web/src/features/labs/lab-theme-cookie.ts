/**
 * Cookie of the student's theme (shared by the server layout and the client switch). Since
 * 14.12.2026 the setting switches the whole platform, labs included; the name stays so earlier
 * choices are kept.
 */
export const LAB_THEME_COOKIE = 'knj-lab-theme';
export type LabTheme = 'light' | 'dark';
/** The student's theme; light until they choose (owner decision 14.12.2026). */
export const parseLabTheme = (v: string | undefined): LabTheme => (v === 'dark' ? 'dark' : 'light');
