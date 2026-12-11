/**
 * Constants and table values for the free mode (ADR-0017, open questions 2–3): g = 10 m/s² as
 * in most ЕНТ tasks; table values as in the task bank. In task mode the task's own values win;
 * the value in use is always shown on screen.
 */
export const G_DEFAULT = 10;
export const G_CHOICES = [10, 9.8] as const;

export interface Substance {
  /** Specific heat, J/(kg·°C). */
  c: number;
  /** Density, kg/m³. */
  rho: number;
  /** Melting point, °C, and specific heat of fusion, J/kg (when the bank uses them). */
  melt?: number;
  lambda?: number;
  /** Boiling point, °C, and specific heat of vaporisation, J/kg. */
  boil?: number;
  L?: number;
}

/** Bank values: water 4200, ice 2100, λ ice 340 kJ/kg, L water 2,3 MJ/kg, metals as in f8x. */
export const SUBSTANCES = {
  water: { c: 4200, rho: 1000, melt: 0, lambda: 3.4e5, boil: 100, L: 2.3e6 },
  ice: { c: 2100, rho: 900, melt: 0, lambda: 3.4e5 },
  steam: { c: 2000, rho: 0.6 },
  aluminium: { c: 920, rho: 2700, melt: 660, lambda: 3.9e5 },
  copper: { c: 400, rho: 8900, melt: 1085, lambda: 2.1e5 },
  iron: { c: 460, rho: 7800, melt: 1539, lambda: 2.7e5 },
  lead: { c: 140, rho: 11300, melt: 327, lambda: 2.5e4 },
  tin: { c: 230, rho: 7300, melt: 232, lambda: 5.9e4 },
  brass: { c: 380, rho: 8500 },
  castIron: { c: 540, rho: 7000 },
  brick: { c: 880, rho: 1800 },
  oil: { c: 1700, rho: 900 },
  alcohol: { c: 2500, rho: 800, boil: 78, L: 9e5 },
} satisfies Record<string, Substance>;
export type SubstanceKey = keyof typeof SUBSTANCES;

/** Wire resistivity, Ohm·mm²/m (lab specification Ф-30). */
export const RESISTIVITY = {
  copper: 0.017,
  aluminium: 0.028,
  nickeline: 0.42,
  nichrome: 1.1,
} as const;
export type WireMaterial = keyof typeof RESISTIVITY;

export const ELEMENTARY_CHARGE = 1.6e-19;
export const PLANCK = 6.63e-34;
export const SPEED_OF_LIGHT = 3e8;
