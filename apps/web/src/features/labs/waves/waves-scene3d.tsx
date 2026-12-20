'use client';

import { CORD_LENGTH, waveAt, waveFront, waveNodes, type WaveParams } from '@knj/physics';
import { Dimension3D, GameScene3D, Label3D, RoundedBox3D, THREE, useTokens } from '@knj/ui/game3d';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Scene3DHandlers } from '../lab-frame-3d';
import { Desk, type V3 } from '../optics/three';

/*
 * A cord (or a long soft spring) stretched along the bench at true scale: 1 m of cord is K scene
 * units, and the displacements are drawn at the same scale, so a 10 cm amplitude looks like 10 cm.
 */
const K = 2;
const X0 = (-CORD_LENGTH * K) / 2;
const CORD_Y = 1.1;
const COILS = 72;

export interface WaveLabels {
  source: string;
  fixedEnd: string;
  absorber: string;
  point: string;
  lambda: string;
  halfLambda: string;
  metre: string;
}

const pos = (x: number, s: number, kind: number): V3 =>
  kind === 1 ? [X0 + (x + s) * K, CORD_Y, 0] : [X0 + x * K, CORD_Y + s * K, 0];

/** The transverse cord: a tube through the displaced points, rebuilt for each moment. */
function Cord({ params, t, color }: { params: WaveParams; t: number; color: string }) {
  const geometry = useMemo(() => {
    const pts = Array.from({ length: 121 }, (_, k) => {
      const x = (CORD_LENGTH * k) / 120;
      return new THREE.Vector3(...pos(x, waveAt(params, x, t), 0));
    });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 240, 0.028, 8, false);
  }, [params, t]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} castShadow>
      <meshStandardMaterial color={color} roughness={0.7} />
    </mesh>
  );
}

/** The longitudinal spring: coils that crowd together and spread apart along the axis. */
function Coils({ params, t, color }: { params: WaveParams; t: number; color: string }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    for (let k = 0; k < COILS; k++) {
      const x = (CORD_LENGTH * k) / (COILS - 1);
      dummy.position.set(...pos(x, waveAt(params, x, t), 1));
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [params, t, dummy]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, COILS]}>
      <torusGeometry args={[0.16, 0.018, 8, 28]} />
      <meshStandardMaterial color={color} metalness={0.7} roughness={0.3} />
    </instancedMesh>
  );
}

function Bench({ params, t, labels }: { params: WaveParams; t: number; labels: WaveLabels }) {
  const tk = useTokens();
  const standing = params.mode === 1;
  const longitudinal = params.kind === 1;
  const s0 = waveAt(params, 0, t);
  const mark = pos(params.xp, waveAt(params, params.xp, t), params.kind);
  const front = waveFront(params, t);
  const lambda = standing ? (2 * CORD_LENGTH) / params.n : params.v / params.f;
  // A crest (transverse) or the start of a period to put the λ dimension on, inside the wave.
  const T = 1 / (standing ? (params.n * params.v) / (2 * CORD_LENGTH) : params.f);
  let dimFrom: number | null = null;
  if (!standing) {
    for (let k = 0; k < 40; k++) {
      const x = params.v * (t - (0.25 + k) * T);
      if (x < 0) break;
      if (x + lambda <= front + 1e-9) dimFrom = x;
    }
  } else if (params.n >= 2) dimFrom = 0;
  const top = CORD_Y + (params.A / 100) * K + 0.35;
  return (
    <>
      <Desk width={CORD_LENGTH * K + 2.6} depth={2.4} />
      {/* Ruler along the bench: 0…4 m. */}
      <mesh position={[0, 0.006, 0.75]}>
        <boxGeometry args={[CORD_LENGTH * K, 0.012, 0.22]} />
        <meshStandardMaterial color={tk.surface} />
      </mesh>
      {Array.from({ length: CORD_LENGTH * 2 + 1 }, (_, k) => (
        <mesh key={k} position={[X0 + (k / 2) * K, 0.016, 0.7]}>
          <boxGeometry args={[0.015, 0.004, k % 2 ? 0.08 : 0.14]} />
          <meshBasicMaterial color={tk.text} />
        </mesh>
      ))}
      {Array.from({ length: CORD_LENGTH + 1 }, (_, k) => (
        <Label3D key={k} position={[X0 + k * K, 0.02, 0.95]} text={`${k} ${labels.metre}`} plain />
      ))}
      {/* The vibrator: a box with a rod that drives the end of the cord. */}
      <RoundedBox3D
        size={[0.5, 0.7, 0.6]}
        position={[X0 - 0.45, 0.35, 0]}
        color={tk.metal}
        metalness={0.6}
        roughness={0.35}
      />
      {/* The rod moves up and down (transverse) or back and forth (longitudinal) with the end. */}
      <mesh
        position={
          longitudinal
            ? [X0 + s0 * K, (CORD_Y + 0.7) / 2, 0]
            : [X0 - 0.06, (CORD_Y + s0 * K + 0.7) / 2, 0]
        }
      >
        <cylinderGeometry
          args={[0.03, 0.03, longitudinal ? CORD_Y - 0.7 : CORD_Y + s0 * K - 0.7, 12]}
        />
        <meshStandardMaterial color={tk.muted} metalness={0.8} roughness={0.25} />
      </mesh>
      <Label3D position={[X0 - 0.45, 0.95, 0.4]} text={labels.source} />
      {/* Far end: a clamp on a post (standing wave) or a damper that swallows the wave. */}
      {standing ? (
        <>
          <mesh position={[X0 + CORD_LENGTH * K + 0.08, CORD_Y / 2, 0]}>
            <boxGeometry args={[0.12, CORD_Y + 0.25, 0.12]} />
            <meshStandardMaterial color={tk.metal} metalness={0.7} roughness={0.3} />
          </mesh>
          <Label3D
            position={[X0 + CORD_LENGTH * K + 0.1, CORD_Y + 0.55, 0.3]}
            text={labels.fixedEnd}
          />
        </>
      ) : (
        <>
          <RoundedBox3D
            size={[0.5, 0.55, 0.55]}
            position={[X0 + CORD_LENGTH * K + 0.3, CORD_Y, 0]}
            color={tk.wood}
            roughness={0.9}
          />
          <Label3D
            position={[X0 + CORD_LENGTH * K - 0.2, CORD_Y + 0.6, 0.3]}
            text={labels.absorber}
          />
        </>
      )}
      {longitudinal ? (
        <Coils params={params} t={t} color={tk.metal} />
      ) : (
        <Cord params={params} t={t} color={tk.accent} />
      )}
      {/* The marked piece of cord. */}
      <mesh position={mark}>
        <sphereGeometry args={[longitudinal ? 0.07 : 0.06, 20, 20]} />
        <meshStandardMaterial color={tk.danger} emissive={tk.danger} emissiveIntensity={0.35} />
      </mesh>
      <Label3D position={[mark[0], mark[1] - 0.45, 0.35]} text={labels.point} />
      {standing
        ? waveNodes(params).map((x) => (
            <mesh key={x} position={[X0 + x * K, CORD_Y, 0]}>
              <sphereGeometry args={[0.045, 16, 16]} />
              <meshBasicMaterial color={tk.info} />
            </mesh>
          ))
        : null}
      {dimFrom !== null ? (
        <Dimension3D
          from={[X0 + dimFrom * K, top, 0]}
          to={[X0 + (dimFrom + (standing ? lambda / 2 : lambda)) * K, top, 0]}
          offset={[0, 0, 0]}
          text={standing ? labels.halfLambda : labels.lambda}
          color={tk.text}
        />
      ) : null}
    </>
  );
}

export default function WavesScene3D({
  params,
  t,
  labels,
  label,
  resetLabel,
  ...h
}: Scene3DHandlers & {
  params: WaveParams;
  t: number;
  labels: WaveLabels;
  label: string;
  resetLabel: string;
}) {
  return (
    <GameScene3D
      quality={h.quality}
      label={label}
      resetLabel={resetLabel}
      camera={[0.4, 3.1, 5.6]}
      // A long, low apparatus: a shorter scene leaves less empty space above and below it.
      height="clamp(260px, 46svh, 470px)"
      target={[0, 0.75, 0]}
      fitWidth={CORD_LENGTH * K + 1.6}
      fitHeight={2.6}
      onFps={h.onFps}
      onContextLost={h.onContextLost}
    >
      <Bench params={params} t={t} labels={labels} />
    </GameScene3D>
  );
}
