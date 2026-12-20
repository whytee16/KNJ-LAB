'use client';

import type { Locale } from '@knj/i18n';
import {
  scenarioFor,
  type PrismParams,
  type ProjectileParams,
  type ReflectionParams,
  type RefractionParams,
  type ThinLensParams,
  type WaveParams,
  type Values,
} from '@knj/physics';
import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

// Each lab is its own chunk: pages load only the simulation they show.
const UniformMotionLab = dynamic(() => import('./uniform-motion-lab'));
const ProjectileLab = dynamic(() => import('./projectile-lab'));
const InclineLab = dynamic(() => import('./incline-lab'));
const PendulumLab = dynamic(() => import('./pendulum-lab'));
const SpringLab = dynamic(() => import('./spring-lab'));
const CircuitLab = dynamic(() => import('./circuit-lab'));
const ScenarioLab = dynamic(() => import('./scenario/scenario-lab'));
const ReflectionLab = dynamic(() => import('./optics/reflection-lab'));
const RefractionLab = dynamic(() => import('./optics/refraction-lab'));
const LensLab = dynamic(() => import('./optics/lens-lab'));
const PrismLab = dynamic(() => import('./optics/prism-lab'));
const WavesLab = dynamic(() => import('./waves/waves-lab'));

export interface LabViewProps {
  code: string;
  locale: Locale;
  header: ReactNode;
  defaults: Values;
  initial: Values;
  canSave: boolean;
  children?: ReactNode;
}

/** Picks the view for a lab code (models and views live in code, see ADR-0008). */
export function LabView(props: LabViewProps) {
  // Mechanics scenarios share one generic view (ADR-0010).
  if (scenarioFor(props.code)) return <ScenarioLab {...props} />;
  switch (props.code) {
    case 'uniform-motion':
      return (
        <UniformMotionLab
          {...props}
          defaults={props.defaults as { v: number; t: number; x0: number }}
          initial={props.initial as { v: number; t: number; x0: number }}
        />
      );
    case 'projectile':
      return (
        <ProjectileLab
          {...props}
          defaults={props.defaults as ProjectileParams}
          initial={props.initial as ProjectileParams}
        />
      );
    case 'inclined-plane':
      return (
        <InclineLab
          {...props}
          defaults={
            props.defaults as { angle: number; m: number; mu: number; L: number; g: number }
          }
          initial={props.initial as { angle: number; m: number; mu: number; L: number; g: number }}
        />
      );
    case 'math-pendulum':
      return (
        <PendulumLab
          {...props}
          defaults={props.defaults as { l: number; theta0: number; m: number; g: number }}
          initial={props.initial as { l: number; theta0: number; m: number; g: number }}
        />
      );
    case 'spring-pendulum':
      return (
        <SpringLab
          {...props}
          defaults={props.defaults as { m: number; k: number; A: number }}
          initial={props.initial as { m: number; k: number; A: number }}
        />
      );
    case 'circuit':
      return (
        <CircuitLab
          {...props}
          defaults={
            props.defaults as { emf: number; r: number; R1: number; R2: number; mode: number }
          }
          initial={
            props.initial as { emf: number; r: number; R1: number; R2: number; mode: number }
          }
        />
      );
    case 'reflection':
      return (
        <ReflectionLab
          {...props}
          defaults={props.defaults as ReflectionParams}
          initial={props.initial as ReflectionParams}
        />
      );
    case 'refraction':
      return (
        <RefractionLab
          {...props}
          defaults={props.defaults as RefractionParams}
          initial={props.initial as RefractionParams}
        />
      );
    case 'thin-lens':
      return (
        <LensLab
          {...props}
          defaults={props.defaults as ThinLensParams}
          initial={props.initial as ThinLensParams}
        />
      );
    case 'prism':
      return (
        <PrismLab
          {...props}
          defaults={props.defaults as PrismParams}
          initial={props.initial as PrismParams}
        />
      );
    case 'waves':
      return (
        <WavesLab
          {...props}
          defaults={props.defaults as WaveParams}
          initial={props.initial as WaveParams}
        />
      );
    default:
      return null;
  }
}
