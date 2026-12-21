/** Unit codes of lab quantities; the app translates them (labs.units.*). */
export type KitUnit =
  | '1'
  | '%'
  | 'm'
  | 'cm'
  | 'mm'
  | 'km'
  | 's'
  | 'min'
  | 'h'
  | 'm/s'
  | 'km/h'
  | 'm/s2'
  | 'kg'
  | 'g'
  | 'N'
  | 'J'
  | 'kJ'
  | 'W'
  | 'Hz'
  | 'deg'
  | 'rad'
  | 'C'
  | 'K'
  | 'V'
  | 'A'
  | 'Ohm'
  | 'mL'
  | 'Pa'
  | 'm2'
  | 'cm2'
  | 'm3'
  | 'cm3'
  | 'J/kgC'
  | 'J/C'
  | 'N/m'
  | 'N*m'
  | 'dm3'
  | 'kg/m3'
  | 'g/cm3'
  | 'rad/s'
  | 'kPa'
  | 'MPa'
  | 'L'
  | 'mol'
  | 'g/mol'
  | 'dpt';

/**
 * Ratios that mean «the number is right, the unit is not»: powers of ten (cm↔m, g↔kg, kJ↔J),
 * minutes and hours, km/h↔m/s. Used to say «Проверь единицы» instead of «неверно».
 */
const UNIT_RATIOS = [10, 100, 1000, 1e4, 1e5, 1e6, 60, 3600, 3.6];

/** True when `answer` equals `expected` times one of the unit ratios (or divided by it). */
export function looksLikeUnitSlip(answer: number, expected: number, rel = 0.01): boolean {
  if (!Number.isFinite(answer) || !Number.isFinite(expected) || expected === 0 || answer === 0)
    return false;
  const q = answer / expected;
  return UNIT_RATIOS.some((r) => Math.abs(q / r - 1) <= rel || Math.abs(q * r - 1) <= rel);
}

/** Factor to SI: value_SI = value × factor (°C stays as is: temperature differences only). */
export const SI_FACTOR: Record<KitUnit, number> = {
  '1': 1,
  '%': 0.01,
  m: 1,
  cm: 0.01,
  mm: 0.001,
  km: 1000,
  s: 1,
  min: 60,
  h: 3600,
  'm/s': 1,
  'km/h': 1 / 3.6,
  'm/s2': 1,
  kg: 1,
  g: 0.001,
  N: 1,
  J: 1,
  kJ: 1000,
  W: 1,
  Hz: 1,
  deg: 1,
  rad: 1,
  C: 1,
  K: 1,
  V: 1,
  A: 1,
  Ohm: 1,
  mL: 1e-6,
  Pa: 1,
  m2: 1,
  cm2: 1e-4,
  m3: 1,
  cm3: 1e-6,
  'J/kgC': 1,
  'J/C': 1,
  'N/m': 1,
  'N*m': 1,
  dm3: 1e-3,
  'kg/m3': 1,
  'g/cm3': 1000,
  'rad/s': 1,
  kPa: 1000,
  MPa: 1e6,
  L: 1e-3,
  mol: 1,
  'g/mol': 1,
  dpt: 1,
};

/** Same physical dimension: the task may ask in km/h what the model keeps in m/s. */
const DIMENSION: Partial<Record<KitUnit, string>> = {
  m: 'L',
  cm: 'L',
  mm: 'L',
  km: 'L',
  s: 'T',
  min: 'T',
  h: 'T',
  'm/s': 'V',
  'km/h': 'V',
  kg: 'M',
  g: 'M',
  J: 'E',
  kJ: 'E',
  m2: 'A',
  cm2: 'A',
  m3: 'Vol',
  cm3: 'Vol',
  mL: 'Vol',
  dm3: 'Vol',
  'kg/m3': 'Rho',
  'g/cm3': 'Rho',
  Pa: 'P',
  kPa: 'P',
  MPa: 'P',
  L: 'Vol',
};

/** Physical dimension of a unit (m, cm, km → one group); units without a group are their own. */
export const dimensionOf = (u: KitUnit): string => DIMENSION[u] ?? u;

export const isKitUnit = (u: string): u is KitUnit => Object.hasOwn(SI_FACTOR, u);

/** Converts a model value from `from` to `to`; null when the dimensions differ. */
export function convertUnit(value: number, from: KitUnit, to: KitUnit): number | null {
  if (from === to) return value;
  const a = DIMENSION[from];
  if (!a || a !== DIMENSION[to]) return null;
  return (value * SI_FACTOR[from]) / SI_FACTOR[to];
}
