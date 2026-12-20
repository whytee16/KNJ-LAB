'use client';

import type { MotionShape, MotionState } from '@knj/geometry';
import {
  Arrow3D,
  FatLine3D,
  GameScene3D,
  Label3D,
  THREE,
  useTokens,
  type RenderQuality,
} from '@knj/ui/game3d';
import { useEffect, useMemo } from 'react';
import { motionScale, toScene, vertexLabel, type V3 } from './space-motions-geometry';

export interface MotionSceneProps {
  quality: Exclude<RenderQuality, '2d'>;
  onFps: (fps: number) => void;
  onContextLost: () => void;
  state: MotionState;
  shape: MotionShape;
  /** The figure at the current moment of the animation, and at its end. */
  moving: readonly (readonly [number, number, number])[];
  image: readonly (readonly [number, number, number])[];
  /** Index of the followed vertex. */
  point: number;
  /** Label of the followed vertex and its image (coordinates or «?» in a task). */
  pointLabel: string;
  imageLabel: string;
  axisLabels: { x: string; y: string; z: string; o: string };
  label: string;
  resetLabel: string;
}

/** The solid: faces filled with a translucent colour, edges as lines. */
function Solid({
  shape,
  pts,
  color,
  opacity,
  dashed,
  s,
}: {
  shape: MotionShape;
  pts: readonly (readonly [number, number, number])[];
  color: string;
  opacity: number;
  dashed?: boolean;
  s: number;
}) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const v = pts.map((p) => toScene(p, s));
    for (const f of shape.faces)
      for (let k = 1; k + 1 < f.length; k++)
        for (const i of [f[0]!, f[k]!, f[k + 1]!]) pos.push(...v[i]!);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }, [shape, pts, s]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <group>
      <mesh geometry={geometry}>
        <meshStandardMaterial
          color={color}
          transparent
          opacity={opacity}
          side={THREE.DoubleSide}
          depthWrite={opacity > 0.6}
          roughness={0.5}
          metalness={0.1}
        />
      </mesh>
      {shape.edges.map(([i, j]) => (
        <FatLine3D
          key={`${i}-${j}`}
          points={[toScene(pts[i]!, s), toScene(pts[j]!, s)]}
          color={color}
          width={dashed ? 1.5 : 2.5}
          dashed={dashed}
          dashSize={0.12}
          gapSize={0.08}
        />
      ))}
    </group>
  );
}

/** Coordinate axes with arrows, integer ticks and names; the plane Oxy as a faint grid. */
function Axes({
  half,
  s,
  labels,
}: {
  half: number;
  s: number;
  labels: MotionSceneProps['axisLabels'];
}) {
  const tk = useTokens();
  const L = half * s;
  const step = half > 8 ? 2 : 1;
  const ticks: number[] = [];
  for (let v = -half + (half % step || 0); v <= half; v += step) if (v !== 0) ticks.push(v);
  const grid = useMemo(() => {
    const g = new THREE.GridHelper(2 * L, (2 * half) / step, tk.border, tk.border);
    const m = g.material as THREE.Material;
    m.transparent = true;
    m.opacity = 0.45;
    return g;
  }, [L, half, step, tk.border]);
  useEffect(() => () => grid.geometry.dispose(), [grid]);
  const axes: { key: 'x' | 'y' | 'z'; dir: V3; color: string }[] = [
    { key: 'x', dir: [1, 0, 0], color: tk.danger },
    { key: 'y', dir: [0, 1, 0], color: tk.success },
    { key: 'z', dir: [0, 0, 1], color: tk.info },
  ];
  return (
    <group>
      <primitive object={grid} />
      {axes.map((a) => {
        const end = toScene(
          [a.dir[0] * (half + 0.8), a.dir[1] * (half + 0.8), a.dir[2] * (half + 0.8)],
          s,
        );
        const start = toScene([-a.dir[0] * half, -a.dir[1] * half, -a.dir[2] * half], s);
        return (
          <group key={a.key}>
            <Arrow3D from={start} to={end} color={a.color} radius={0.012} />
            <Label3D
              position={toScene(
                [a.dir[0] * (half + 1.3), a.dir[1] * (half + 1.3), a.dir[2] * (half + 1.3)],
                s,
              )}
              text={labels[a.key]}
              plain
              className="text-sm font-semibold italic"
            />
            {ticks.map((v) => (
              <Label3D
                key={v}
                position={toScene([a.dir[0] * v, a.dir[1] * v, a.dir[2] * v], s)}
                text={String(v).replace('-', '−')}
                plain
                className="text-[0.65rem] opacity-70"
              />
            ))}
          </group>
        );
      })}
      <Label3D
        position={toScene([-0.35, -0.35, -0.35], s)}
        text={labels.o}
        plain
        className="text-sm italic"
      />
    </group>
  );
}

/** What the transformation is about: the vector, the axis, the plane or the centre O. */
function Element({
  state,
  shape,
  image,
  s,
  half,
}: {
  state: MotionState;
  shape: MotionShape;
  image: MotionSceneProps['image'];
  s: number;
  half: number;
}) {
  const tk = useTokens();
  const accent = tk.warning;
  if (state.kind === 'translate')
    return (
      <Arrow3D
        from={toScene(shape.vertices[0]!, s)}
        to={toScene(image[0]!, s)}
        color={accent}
        radius={0.025}
      />
    );
  const axis =
    state.kind === 'rotate'
      ? state.axis
      : state.kind === 'reflect' && state.mirror.length === 1
        ? state.mirror
        : null;
  if (axis) {
    const d: V3 = axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1];
    return (
      <FatLine3D
        points={[
          toScene([-d[0] * half, -d[1] * half, -d[2] * half], s),
          toScene([d[0] * half, d[1] * half, d[2] * half], s),
        ]}
        color={accent}
        width={5}
        opacity={0.85}
      />
    );
  }
  if (state.kind === 'reflect' && state.mirror.length === 2) {
    // The mirror plane: a translucent square through O.
    const n = ['x', 'y', 'z'].findIndex((c) => !state.mirror.includes(c));
    const rot: V3 = n === 2 ? [-Math.PI / 2, 0, 0] : n === 0 ? [0, Math.PI / 2, 0] : [0, 0, 0];
    return (
      <mesh rotation={rot}>
        <planeGeometry args={[2 * half * s, 2 * half * s]} />
        <meshStandardMaterial
          color={accent}
          transparent
          opacity={0.14}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
    );
  }
  // Centre O (symmetry about O, homothety): a point and rays to the images.
  return (
    <group>
      <mesh>
        <sphereGeometry args={[0.07, 20, 14]} />
        <meshStandardMaterial color={accent} />
      </mesh>
      {state.kind === 'scale'
        ? image.map((p, i) => (
            <FatLine3D
              key={i}
              points={[[0, 0, 0], toScene(p, s)]}
              color={accent}
              width={1}
              dashed
              dashSize={0.1}
              gapSize={0.08}
              opacity={0.6}
            />
          ))
        : null}
    </group>
  );
}

export default function MotionScene3D(p: MotionSceneProps) {
  const { s, half } = motionScale(p.shape.vertices, p.image);
  return (
    <GameScene3D
      quality={p.quality}
      label={p.label}
      resetLabel={p.resetLabel}
      look="studio"
      camera={[5.2, 4.2, 6.2]}
      target={[0, 0.4, 0]}
      ground={false}
      axes={false}
      height="clamp(300px, 52svh, 520px)"
      fitWidth={2 * half * s + 1.5}
      fitHeight={2 * half * s + 1.4}
      shadowExtent={6}
      onFps={p.onFps}
      onContextLost={p.onContextLost}
    >
      <Scene {...p} s={s} half={half} />
    </GameScene3D>
  );
}

function Scene(p: MotionSceneProps & { s: number; half: number }) {
  const tk = useTokens();
  const { s, half } = p;
  const P = p.shape.vertices[p.point]!;
  const Q = p.moving[p.point]!;
  return (
    <group>
      <Axes half={half} s={s} labels={p.axisLabels} />
      <Element state={p.state} shape={p.shape} image={p.image} s={s} half={half} />
      <Solid shape={p.shape} pts={p.shape.vertices} color={tk.muted} opacity={0.12} dashed s={s} />
      <Solid shape={p.shape} pts={p.moving} color={tk.accent} opacity={0.72} s={s} />
      {p.moving.map((q, i) => (
        <Label3D
          key={i}
          position={toScene(q, s, 0.18)}
          text={`${vertexLabel(p.shape.names[i]!)}′`}
          plain
          className={i === p.point ? 'font-semibold text-accent' : 'text-[0.7rem]'}
        />
      ))}
      <Label3D position={toScene(P, s, 0.18)} text={p.pointLabel} />
      <Label3D position={toScene(Q, s, -0.28)} text={p.imageLabel} className="text-accent" />
      <mesh position={toScene(P, s)}>
        <sphereGeometry args={[0.05, 16, 12]} />
        <meshStandardMaterial color={tk.text} />
      </mesh>
      <mesh position={toScene(Q, s)}>
        <sphereGeometry args={[0.065, 16, 12]} />
        <meshStandardMaterial color={tk.accent} emissive={tk.accent} emissiveIntensity={0.3} />
      </mesh>
      <FatLine3D
        points={[toScene(P, s), toScene(Q, s)]}
        color={tk.text}
        width={1.5}
        dashed
        dashSize={0.1}
        gapSize={0.07}
        opacity={0.7}
      />
    </group>
  );
}
