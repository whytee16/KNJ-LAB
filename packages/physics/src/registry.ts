import type { LabModel } from './lab-model.ts';
import { circuit } from './circuit.ts';
import { prism, reflection, refraction, thinLens } from './optics/index.ts';
import { SCENARIOS } from './scenarios/index.ts';
import { inclinedPlane } from './inclined-plane.ts';
import { pendulum } from './pendulum.ts';
import { springPendulum } from './spring.ts';
import { projectile } from './projectile.ts';
import { uniformMotion } from './uniform-motion.ts';
import { waves } from './waves.ts';

/** Lab models by `labs.code`. A lab row without a model here cannot be opened. */
export const LAB_MODELS: Record<string, LabModel> = {
  [uniformMotion.code]: uniformMotion as unknown as LabModel,
  [projectile.code]: projectile as unknown as LabModel,
  [inclinedPlane.code]: inclinedPlane as unknown as LabModel,
  [pendulum.code]: pendulum as unknown as LabModel,
  [springPendulum.code]: springPendulum as unknown as LabModel,
  [circuit.code]: circuit as unknown as LabModel,
  [reflection.code]: reflection as unknown as LabModel,
  [refraction.code]: refraction as unknown as LabModel,
  [thinLens.code]: thinLens as unknown as LabModel,
  [prism.code]: prism as unknown as LabModel,
  [waves.code]: waves as unknown as LabModel,
  ...Object.fromEntries(SCENARIOS.map((s) => [s.code, s as unknown as LabModel])),
};

export const LAB_CODES = Object.keys(LAB_MODELS);

export function labModel(code: string): LabModel | null {
  return Object.hasOwn(LAB_MODELS, code) ? LAB_MODELS[code]! : null;
}
