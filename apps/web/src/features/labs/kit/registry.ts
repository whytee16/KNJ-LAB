import type { KitLab, KitUnit } from '@knj/lab-kit';
import { derivativeLab, graphs, linear, probability, quadratic, trig, wordLab } from '@knj/algebra';
import { geometryLab, planimetry, spaceMotions, triangleLab } from '@knj/geometry';
import { PHYSICS_KIT_LABS } from '@knj/physics';

/** Labs of the specification (ADR-0017) by `labs.code`; models live in the packages. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const KIT_LABS: Record<string, KitLab<any>> = {
  ...PHYSICS_KIT_LABS,
  [geometryLab.code]: geometryLab,
  [planimetry.code]: planimetry,
  [triangleLab.code]: triangleLab,
  [trig.code]: trig,
  [graphs.code]: graphs,
  [quadratic.code]: quadratic,
  [linear.code]: linear,
  [derivativeLab.code]: derivativeLab,
  [probability.code]: probability,
  [wordLab.code]: wordLab,
  [spaceMotions.code]: spaceMotions,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function kitLab(code: string): KitLab<any> | null {
  return Object.hasOwn(KIT_LABS, code) ? KIT_LABS[code]! : null;
}

/** Message key (labs.kit.units.*) of each lab-kit unit. */
export const KIT_UNIT_KEY: Record<KitUnit, string> = {
  '1': 'none',
  '%': 'percent',
  m: 'm',
  cm: 'cm',
  mm: 'mm',
  km: 'km',
  s: 's',
  min: 'min',
  h: 'h',
  'm/s': 'mps',
  'km/h': 'kmph',
  'm/s2': 'mps2',
  kg: 'kg',
  g: 'g',
  N: 'N',
  J: 'J',
  kJ: 'kJ',
  W: 'W',
  Hz: 'Hz',
  deg: 'deg',
  rad: 'rad',
  C: 'C',
  K: 'K',
  V: 'V',
  A: 'A',
  Ohm: 'Ohm',
  mL: 'mL',
  Pa: 'Pa',
  m2: 'm2',
  cm2: 'cm2',
  m3: 'm3',
  cm3: 'cm3',
  'J/kgC': 'JkgC',
  'J/C': 'JC',
  'N/m': 'Nm',
  'N*m': 'Nxm',
  dm3: 'dm3',
  'kg/m3': 'kgm3',
  'g/cm3': 'gcm3',
  'rad/s': 'radps',
  kPa: 'kPa',
  MPa: 'MPa',
  L: 'L',
  mol: 'mol',
  'g/mol': 'gmol',
  dpt: 'dpt',
};
