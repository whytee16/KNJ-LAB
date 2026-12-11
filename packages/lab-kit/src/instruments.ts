import type { KitUnit } from './units.ts';

/**
 * Instruments with honest scale divisions (lab specification, common standard). A reading is
 * rounded to the division of the chosen range; above the range the needle rests at the end
 * («зашкал», «OL»); far above it a fragile instrument burns out.
 */
export type InstrumentKind =
  | 'stopwatch'
  | 'ruler'
  | 'protractor'
  | 'lightGate'
  | 'dynamometer'
  | 'scale'
  | 'beaker'
  | 'thermometer'
  | 'manometer'
  | 'ammeter'
  | 'voltmeter'
  | 'ohmmeter';

export interface InstrumentRange {
  max: number;
  division: number;
  /** Lower end of the scale (thermometer); 0 by default. */
  min?: number;
}

export interface InstrumentSpec {
  kind: InstrumentKind;
  unit: KitUnit;
  ranges: InstrumentRange[];
  /** Burns out above `burnAt × max` of the chosen range; never if absent. */
  burnAt?: number;
  /** A pointer instrument shows a negative value as the needle going left of zero. */
  polar?: boolean;
}

export const INSTRUMENTS: Record<InstrumentKind, InstrumentSpec> = {
  stopwatch: { kind: 'stopwatch', unit: 's', ranges: [{ max: 3600, division: 0.01 }] },
  ruler: { kind: 'ruler', unit: 'm', ranges: [{ max: 10, division: 0.001 }] },
  protractor: { kind: 'protractor', unit: 'deg', ranges: [{ max: 180, division: 1 }] },
  lightGate: { kind: 'lightGate', unit: 's', ranges: [{ max: 100, division: 0.001 }] },
  dynamometer: {
    kind: 'dynamometer',
    unit: 'N',
    ranges: [
      { max: 1, division: 0.02 },
      { max: 5, division: 0.1 },
      { max: 10, division: 0.1 },
      { max: 50, division: 1 },
    ],
  },
  scale: { kind: 'scale', unit: 'g', ranges: [{ max: 5000, division: 1 }] },
  beaker: { kind: 'beaker', unit: 'mL', ranges: [{ max: 1000, division: 1 }] },
  thermometer: { kind: 'thermometer', unit: 'C', ranges: [{ min: -50, max: 150, division: 0.1 }] },
  manometer: { kind: 'manometer', unit: 'Pa', ranges: [{ max: 1e6, division: 100 }] },
  ammeter: {
    kind: 'ammeter',
    unit: 'A',
    ranges: [
      { max: 0.6, division: 0.02 },
      { max: 3, division: 0.1 },
    ],
    burnAt: 2,
    polar: true,
  },
  voltmeter: {
    kind: 'voltmeter',
    unit: 'V',
    ranges: [
      { max: 3, division: 0.1 },
      { max: 15, division: 0.5 },
    ],
    burnAt: 4,
    polar: true,
  },
  ohmmeter: { kind: 'ohmmeter', unit: 'Ohm', ranges: [{ max: 1e6, division: 0.1 }] },
};

export interface Reading {
  /** Value rounded to the division and clamped to the scale. */
  shown: number;
  division: number;
  overflow: boolean;
  /** Below zero on a polar pointer instrument (reversed polarity). */
  reversed: boolean;
  burnt: boolean;
}

const roundTo = (v: number, d: number) => {
  const digits = Math.max(0, -Math.floor(Math.log10(d)) + 2);
  return Number((Math.round(v / d) * d).toFixed(digits));
};

export function readInstrument(spec: InstrumentSpec, value: number, rangeIndex = 0): Reading {
  const range = spec.ranges[Math.min(Math.max(rangeIndex, 0), spec.ranges.length - 1)]!;
  const min = range.min ?? 0;
  const burnt = spec.burnAt !== undefined && Math.abs(value) > spec.burnAt * range.max;
  const reversed = !!spec.polar && value < 0 && min === 0;
  const magnitude = spec.polar && min === 0 ? Math.abs(value) : value;
  const overflow = magnitude > range.max || magnitude < min;
  const clamped = Math.min(range.max, Math.max(min, magnitude));
  return {
    shown: burnt ? 0 : roundTo(reversed ? 0 : clamped, range.division),
    division: range.division,
    overflow: overflow && !burnt,
    reversed,
    burnt,
  };
}

/** The smallest range that fits the value (what a careful student would pick). */
export function bestRange(spec: InstrumentSpec, value: number): number {
  const i = spec.ranges.findIndex((r) => Math.abs(value) <= r.max);
  return i < 0 ? spec.ranges.length - 1 : i;
}
