'use client';

import type { SpringParams } from '@knj/physics';
import {
  Arrow3D,
  GameScene3D,
  Label3D,
  mixColor,
  Polyline3D,
  RoundedBox3D,
  type SceneCamera,
  Spring3D,
  useTokens,
} from '@knj/ui/game3d';
import type { RefObject } from 'react';
import type { Scene3DHandlers } from './lab-frame-3d';

const WALL = -6.9; // face of the stand: the spring stays open at the largest amplitude
const EQ = 0; // equilibrium of the block centre
const PER_M = 16; // scene units per metre of displacement
const BLOCK = 1.3;
const RULER_Z = 1.35;

export interface SpringSceneLabels {
  v: string;
  F: string;
  eq: string;
  /** Mass caption on the block, e.g. "1 кг". */
  mass: string;
  /** Live displacement under the marker, e.g. "5,6 см". */
  x: string;
  axis: string;
  /** Formats a ruler mark in centimetres. */
  cm: (n: number) => string;
}

/** Ruler on the stage in centimetres, ±range, with the block's position marked. */
function Ruler({
  range,
  bx,
  marker,
  cm,
}: {
  range: number;
  bx: number;
  marker: string;
  cm: (n: number) => string;
}) {
  const tk = useTokens();
  const ticks: number[] = [];
  const step = range > 20 ? 2 : 1;
  for (let c = -range; c <= range + 1e-9; c += step) ticks.push(Math.round(c));
  const line = mixColor(tk.text, tk.page, 0.25);
  const minor = mixColor(tk.text, tk.page, 0.55);
  return (
    <group>
      <mesh position={[0, 0.005, RULER_Z]}>
        <boxGeometry args={[((2 * range) / 100) * PER_M, 0.01, 0.018]} />
        <meshBasicMaterial color={line} />
      </mesh>
      {ticks.map((c) => {
        const x = (c / 100) * PER_M;
        const major = c % 10 === 0;
        const mid = c % 5 === 0;
        const h = major ? 0.34 : mid ? 0.22 : 0.12;
        return (
          <mesh key={c} position={[x, 0.005, RULER_Z - h / 2]}>
            <boxGeometry args={[major ? 0.022 : 0.014, 0.01, h]} />
            <meshBasicMaterial color={major ? line : minor} />
          </mesh>
        );
      })}
      {ticks
        .filter((c) => c % 10 === 0)
        .map((c) => (
          <Label3D key={c} position={[(c / 100) * PER_M, 0, RULER_Z + 0.42]} text={cm(c)} plain />
        ))}
      {/* Position marker: a small prism pointing at the block centre. */}
      <mesh position={[bx, 0.09, RULER_Z - 0.12]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.13, 0.26, 3]} />
        <meshBasicMaterial color={tk.info} />
      </mesh>
      <Label3D
        position={[bx, 0, RULER_Z + 1.25]}
        text={marker}
        plain
        className="font-semibold !text-info text-[0.95rem]"
      />
    </group>
  );
}

function Oscillator({
  params,
  x,
  v,
  F,
  labels,
  forces,
  low,
}: {
  params: SpringParams;
  x: number;
  v: number;
  F: number;
  labels: SpringSceneLabels;
  forces: boolean;
  low: boolean;
}) {
  const tk = useTokens();
  const bx = EQ + x * PER_M;
  const y = BLOCK / 2;
  const vMax = Math.sqrt(params.k / params.m) * params.A || 1;
  const Fmax = params.k * params.A || 1;
  const top = BLOCK + 0.4;
  const fTip: [number, number, number] = [bx + 2.2 * (F / Fmax), top, 0];
  const vTip: [number, number, number] = [bx + 2.2 * (v / vMax), top + 0.55, 0];
  const steel = '#c9c4bc';
  const range = Math.max(20, Math.ceil((params.A * 100) / 10) * 10);
  const springEnd = bx - BLOCK / 2 - 0.35;
  const metal = low ? 0.35 : 0.9;
  return (
    <>
      {/* Stand: a heavy steel block with a mounting plate. */}
      <RoundedBox3D
        size={[1.2, 3.2, 2.6]}
        radius={0.08}
        position={[WALL - 0.6, 1.6, 0]}
        color="#5a5650"
        metalness={low ? 0.3 : 0.75}
        roughness={0.38}
        shadows={!low}
      />
      <mesh position={[WALL + 0.06, y, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.32, 0.32, 0.12, 32]} />
        <meshStandardMaterial color={steel} metalness={metal} roughness={0.25} />
      </mesh>
      <mesh position={[WALL + 0.16, y, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.16, 0.05, 12, 32]} />
        <meshStandardMaterial color={steel} metalness={metal} roughness={0.25} />
      </mesh>
      <Spring3D
        from={[WALL + 0.25, y, 0]}
        length={springEnd - WALL - 0.25}
        coils={10}
        radius={0.4}
        wire={0.055}
        color={steel}
        metalness={metal}
        roughness={0.22}
        shadows={!low}
        segments={low ? 160 : 420}
      />
      {/* Rod and collar between the spring and the block. */}
      <mesh position={[springEnd + 0.18, y, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.05, 0.05, 0.36, 16]} />
        <meshStandardMaterial color={steel} metalness={metal} roughness={0.25} />
      </mesh>
      <mesh position={[bx - BLOCK / 2 - 0.03, y, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.14, 0.14, 0.08, 24]} />
        <meshStandardMaterial color="#77716a" metalness={metal} roughness={0.3} />
      </mesh>
      <RoundedBox3D
        size={[BLOCK, BLOCK, BLOCK]}
        radius={0.12}
        position={[bx, y, 0]}
        color={mixColor(tk.accent, '#000000', 0.5)}
        metalness={0.15}
        roughness={0.32}
        shadows={!low}
      />
      <Label3D
        position={[bx, y, BLOCK / 2 + 0.02]}
        text={labels.mass}
        plain
        className="font-semibold !text-[#f3eee6] text-[1rem]"
      />
      {/* x axis: from the block forward along the motion. */}
      <Polyline3D
        points={[
          [bx + BLOCK / 2 + 0.15, y, 0],
          [EQ + (range / 100) * PER_M + 1.4, y, 0],
        ]}
        color={mixColor(tk.text, tk.page, 0.2)}
        dashed
      />
      <mesh position={[EQ + (range / 100) * PER_M + 1.5, y, 0]} rotation={[0, 0, -Math.PI / 2]}>
        <coneGeometry args={[0.07, 0.2, 12]} />
        <meshBasicMaterial color={mixColor(tk.text, tk.page, 0.2)} />
      </mesh>
      <Label3D
        position={[EQ + (range / 100) * PER_M + 1.85, y, 0]}
        text={labels.axis}
        plain
        className="italic !text-text text-[1rem]"
      />
      {/* Equilibrium: a dashed line across the stage. */}
      <Polyline3D
        points={[
          [EQ, 0.01, -1.4],
          [EQ, 0.01, RULER_Z - 0.4],
        ]}
        color={tk.muted}
        dashed
      />
      <Ruler range={range} bx={bx} marker={labels.x} cm={labels.cm} />
      {forces ? (
        <>
          <Arrow3D from={[bx, top, 0]} to={fTip} color={tk.success} radius={0.035} />
          <Arrow3D from={[bx, top + 0.55, 0]} to={vTip} color={tk.info} radius={0.035} />
          {Math.abs(F) > 1e-4 ? (
            <Label3D
              position={[fTip[0] + 0.45 * Math.sign(F), fTip[1] + 0.05, 0]}
              text={labels.F}
              className="font-semibold !text-success"
            />
          ) : null}
          {Math.abs(v) > 1e-4 ? (
            <Label3D
              position={[vTip[0] + 0.35 * Math.sign(v), vTip[1] + 0.05, 0]}
              text={labels.v}
              className="font-semibold !text-info"
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

export default function SpringScene3D({
  params,
  x,
  v,
  F,
  label,
  labels,
  forces,
  cameraRef,
  height,
  ...h
}: Scene3DHandlers & {
  params: SpringParams;
  x: number;
  v: number;
  F: number;
  label: string;
  labels: SpringSceneLabels;
  forces: boolean;
  cameraRef?: RefObject<SceneCamera | null>;
  height?: string;
}) {
  return (
    <GameScene3D
      look="studio"
      quality={h.quality}
      label={label}
      resetLabel=""
      resetButton={false}
      cameraRef={cameraRef}
      camera={[-1.6, 2.4, 9.6]}
      target={[-2, 0.8, 0.5]}
      fitWidth={12.5}
      gridSize={16}
      shadowExtent={9}
      height={height}
      onFps={h.onFps}
      onContextLost={h.onContextLost}
    >
      <Oscillator
        params={params}
        x={x}
        v={v}
        F={F}
        labels={labels}
        forces={forces}
        low={h.quality === 'low'}
      />
    </GameScene3D>
  );
}
