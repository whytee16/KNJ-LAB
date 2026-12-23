import type { KitLab } from '@knj/lab-kit';
import { accel } from './accel.ts';
import { averageSpeed } from './average-speed.ts';
import { calorimeter } from './calorimeter.ts';
import { board } from './board.ts';
import { stove } from './stove.ts';
import { swing } from './pendulum.ts';
import { pulleys } from './pulleys.ts';
import { throwLab } from './throw.ts';
import { newton } from './newton.ts';
import { slope } from './slope.ts';
import { springs } from './springs.ts';
import { lever } from './lever.ts';
import { archimedes } from './archimedes.ts';
import { oscillator } from './oscillator.ts';
import { gas } from './gas.ts';
import { lenses } from './lenses.ts';
import { thermo } from './thermo.ts';
import { collisions } from './collisions.ts';
import { energy } from './energy.ts';

export * from './accel.ts';
export * from './average-speed.ts';
export * from './calorimeter.ts';
export * from './board.ts';
export * from './stove.ts';
export * from './pendulum.ts';
export * from './pulleys.ts';
export * from './throw.ts';
export * from './newton.ts';
export * from './slope.ts';
export * from './springs.ts';
export * from './lever.ts';
export * from './archimedes.ts';
export * from './oscillator.ts';
export * from './gas.ts';
export * from './lenses.ts';
export * from './thermo.ts';
export * from './collisions.ts';
export * from './energy.ts';

/** Physics labs of the specification (ADR-0017), by `labs.code`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const PHYSICS_KIT_LABS: Record<string, KitLab<any>> = {
  [averageSpeed.code]: averageSpeed,
  [pulleys.code]: pulleys,
  [swing.code]: swing,
  [calorimeter.code]: calorimeter,
  [board.code]: board,
  [stove.code]: stove,
  [accel.code]: accel,
  [throwLab.code]: throwLab,
  [newton.code]: newton,
  [slope.code]: slope,
  [springs.code]: springs,
  [lever.code]: lever,
  [archimedes.code]: archimedes,
  [oscillator.code]: oscillator,
  [gas.code]: gas,
  [lenses.code]: lenses,
  [thermo.code]: thermo,
  [collisions.code]: collisions,
  [energy.code]: energy,
};
