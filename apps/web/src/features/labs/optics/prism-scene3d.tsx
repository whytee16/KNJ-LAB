'use client';

import type { PrismParams, Vec } from '@knj/physics';
import { GameScene3D, Label3D, Outline3D, THREE, useTokens } from '@knj/ui/game3d';
import { useEffect, useMemo } from 'react';
import type { Scene3DHandlers } from '../lab-frame-3d';
import { prismLayout } from './prism-geometry';
import { rayEnd } from './prism-side2d';
import { Beam3D, Desk, DESK, type V3 } from './three';

/*
 * The prism lies on a turntable on the desk and the light goes along the desk top, as in a school
 * experiment on a sheet of paper: the lamp stays put, turning the table changes the angle of
 * incidence, and the colour fan spreads over the desk to a screen.
 */
const K = 3; // scene units per prism side
const TABLE = 0.12; // top of the turntable
const PRISM_H = 1.5;
const BEAM_Y = TABLE + PRISM_H / 2;
const ENTRY: [number, number] = [-2.2, -2.4]; // where the light meets the prism (x, z)
const SCREEN_DIST = 2.2;

function aligner(dir: Vec, entry: Vec) {
  // Rotate the prism's frame so that the lamp shines along +x.
  const c = dir.x;
  const s = dir.y;
  return (p: Vec): Vec => {
    const x = p.x - entry.x;
    const y = p.y - entry.y;
    return { x: x * c + y * s, y: -x * s + y * c };
  };
}

function PrismBench({
  params,
  labels,
}: {
  params: PrismParams;
  labels: { white: string; screen: string; tir: string; lamp: string };
}) {
  const tk = useTokens();
  const g = prismLayout(params, { screenDist: SCREEN_DIST });
  const align = aligner(g.dir, g.entry);
  const at = (p: Vec, y = BEAM_Y): V3 => {
    const q = align(p);
    return [ENTRY[0] + q.x * K, y, ENTRY[1] - q.y * K];
  };
  const corners = g.corners.map(align);
  const key = corners.map((c) => `${c.x.toFixed(4)},${c.y.toFixed(4)}`).join(';');
  const geometry = useMemo(() => {
    const shape = new THREE.Shape();
    corners.forEach((c, k) =>
      k ? shape.lineTo(c.x * K, c.y * K) : shape.moveTo(c.x * K, c.y * K),
    );
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: PRISM_H, bevelEnabled: false });
    // Shape plane (x, y) → desk plane (x, −z), extrusion upwards.
    geo.rotateX(-Math.PI / 2);
    return geo;
    // The corners are captured by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const centroid = {
    x: (corners[0]!.x + corners[1]!.x + corners[2]!.x) / 3,
    y: (corners[0]!.y + corners[1]!.y + corners[2]!.y) / 3,
  };
  const white = params.light === 0;
  const lost = g.rays.every((r) => r.out === null);
  const lamp = at(g.start);
  const screen = g.screen;
  const along = screen
    ? align({ x: g.entry.x + screen.along.x, y: g.entry.y + screen.along.y })
    : null;
  const screenAt = screen ? at(screen.center, 0) : null;
  // The screen faces the light: its long side runs along `along`.
  const screenTurn = along ? Math.atan2(along.y, along.x) : 0;
  // Front of the screen (towards the prism), to put the colours just in front of it.
  const toward = along ? { x: -along.y, y: along.x } : { x: 0, y: 0 };
  const front = 0.05;
  const first = g.rays[0]!;
  const bandMarks = white
    ? g.band
    : first.hit
      ? [{ nm: first.nm, color: first.color, at: first.hit }]
      : [];
  return (
    <>
      <Desk width={17} depth={12} />
      {/* Turntable under the prism. */}
      <mesh position={[ENTRY[0] + centroid.x * K, TABLE / 2, ENTRY[1] - centroid.y * K]}>
        <cylinderGeometry args={[K * 0.62, K * 0.62, TABLE, 64]} />
        <meshStandardMaterial color={tk.metal} metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh geometry={geometry} position={[ENTRY[0], TABLE, ENTRY[1]]} renderOrder={2}>
        <meshPhysicalMaterial
          color={tk.info}
          transparent
          opacity={0.22}
          roughness={0.05}
          metalness={0}
          clearcoat={1}
          depthWrite={false}
        />
        <Outline3D geometry={geometry} color={tk.text} opacity={0.55} />
      </mesh>
      {/* Lamp with a slit, shining along +x. */}
      <group position={[lamp[0] - 0.45, BEAM_Y, lamp[2]]}>
        <mesh>
          <boxGeometry args={[1, 0.8, 0.8]} />
          <meshStandardMaterial color={tk.metal} metalness={0.7} roughness={0.3} />
        </mesh>
        <mesh position={[0.51, 0, 0]}>
          <boxGeometry args={[0.02, 0.5, 0.08]} />
          <meshBasicMaterial color={white ? '#fff8e6' : g.rays[0]!.color} />
        </mesh>
        <mesh position={[0, -BEAM_Y / 2 - 0.2, 0]}>
          <boxGeometry args={[0.18, BEAM_Y - 0.4, 0.18]} />
          <meshStandardMaterial color={tk.muted} />
        </mesh>
      </group>
      <Label3D position={[lamp[0] - 0.45, BEAM_Y + 0.75, lamp[2]]} text={labels.lamp} />
      <Beam3D
        from={[lamp[0] + 0.05, BEAM_Y, lamp[2]]}
        to={at(g.entry)}
        color={white ? tk.text : g.rays[0]!.color}
        radius={0.045}
      />
      {g.rays.map((r, k) => {
        const end = rayEnd(r, SCREEN_DIST * 1.05);
        return (
          <group key={r.nm}>
            <Beam3D from={at(r.entry)} to={at(r.exit)} color={r.color} radius={0.022} />
            {r.back ? (
              <Beam3D
                from={at(r.exit)}
                to={at(r.back)}
                color={r.color}
                radius={0.016}
                opacity={0.55}
              />
            ) : null}
            {end ? (
              <Beam3D
                from={at(r.exit)}
                to={at(end)}
                color={r.color}
                radius={white ? 0.022 : 0.04}
                opacity={white && k % 2 ? 0.8 : 1}
              />
            ) : null}
          </group>
        );
      })}
      {screen && screenAt ? (
        <group position={[screenAt[0], 0, screenAt[2]]} rotation={[0, screenTurn, 0]}>
          <mesh position={[0, 1.1, 0]} castShadow>
            <boxGeometry args={[screen.half * 2 * K, 2.2, 0.06]} />
            {/* A white screen, as in the experiment: the spectrum shows on it in both themes. */}
            <meshStandardMaterial color="#ece8df" roughness={0.9} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * (screen.half * K - 0.1), 0.06, 0]}>
              <boxGeometry args={[0.16, 0.12, 0.6]} />
              <meshStandardMaterial color={tk.muted} />
            </mesh>
          ))}
        </group>
      ) : null}
      {/* The colours on the screen, on both of its faces: a tracing-paper screen shows the
          spectrum from behind too, and the camera usually looks at its back. */}
      {screen
        ? bandMarks.flatMap((b) =>
            [front, -front].map((off) => {
              const p = at(b.at);
              return (
                <mesh
                  key={`${b.nm}${off}`}
                  position={[p[0] + toward.x * off, BEAM_Y, p[2] - toward.y * off]}
                  rotation={[0, screenTurn, 0]}
                >
                  <planeGeometry args={[white ? 0.07 : 0.14, white ? 0.9 : 0.6]} />
                  <meshBasicMaterial color={b.color} side={THREE.DoubleSide} />
                </mesh>
              );
            }),
          )
        : null}
      {screen && screenAt ? (
        <Label3D position={[screenAt[0], 2.5, screenAt[2]]} text={labels.screen} />
      ) : null}
      {lost ? (
        <Label3D
          position={[ENTRY[0] + centroid.x * K, BEAM_Y + 1.4, ENTRY[1] - centroid.y * K]}
          text={labels.tir}
          className="font-semibold"
        />
      ) : null}
    </>
  );
}

export default function PrismScene3D({
  params,
  labels,
  label,
  resetLabel,
  ...h
}: Scene3DHandlers & {
  params: PrismParams;
  labels: { white: string; screen: string; tir: string; lamp: string };
  label: string;
  resetLabel: string;
}) {
  return (
    <GameScene3D
      quality={h.quality}
      label={label}
      resetLabel={resetLabel}
      camera={[0.5, 8.5, 10.5]}
      target={[0, 0.4, 0.3]}
      fitWidth={15}
      fitHeight={9}
      room={{ width: 22, depth: 16, height: 10, center: [0, -3], floorY: -DESK, board: true }}
      onFps={h.onFps}
      onContextLost={h.onContextLost}
    >
      <PrismBench params={params} labels={labels} />
    </GameScene3D>
  );
}
