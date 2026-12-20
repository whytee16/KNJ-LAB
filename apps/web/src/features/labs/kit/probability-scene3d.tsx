'use client';

import type { ProbExperiment, UrnColour } from '@knj/algebra';
import {
  GameScene3D,
  Label3D,
  RoundedBox3D,
  THREE,
  useFrame,
  useTokens,
  type RenderQuality,
} from '@knj/ui/game3d';
import { useEffect, useMemo, useRef } from 'react';
import { BALL_COLOUR, BALL_R, DRUM_R, PIPS, drumBalls } from './probability-geometry';

type V3 = [number, number, number];

/** What the scene shows: the experiment, the last outcome and the trial counter (a new trial tosses). */
export interface ProbSceneProps {
  quality: Exclude<RenderQuality, '2d'>;
  onFps: (fps: number) => void;
  onContextLost: () => void;
  experiment: ProbExperiment;
  counts: Record<UrnColour, number>;
  /** Last result: coin side (0 heads, 1 tails), die faces, the ball colour; null before the first trial. */
  coin: number | null;
  dice: number[] | null;
  ball: UrnColour | null;
  /** Number of trials shown so far; each change starts a toss. */
  tick: number;
  playing: boolean;
  caption: string | null;
  label: string;
  resetLabel: string;
}

/** A toss: lasts this long, then the object lies still showing the result. */
const TOSS = 0.38;

/** Time since the last change of `tick` (in seconds), read inside the render loop. */
function useToss(tick: number) {
  const start = useRef<number | null>(null);
  const last = useRef(tick);
  return (clock: number) => {
    if (last.current !== tick) {
      last.current = tick;
      start.current = tick > 0 ? clock : null;
    }
    return start.current === null ? 1 : Math.min(1, (clock - start.current) / TOSS);
  };
}

/** Face value → rotation that brings that face up (1 is up, 6 down, 2 and 5 on ±x, 3 and 4 on ±z). */
const UP: Record<number, V3> = {
  1: [0, 0, 0],
  6: [Math.PI, 0, 0],
  2: [0, 0, Math.PI / 2],
  5: [0, 0, -Math.PI / 2],
  3: [-Math.PI / 2, 0, 0],
  4: [Math.PI / 2, 0, 0],
};
const FACE: Record<number, { n: V3; u: V3; v: V3 }> = {
  1: { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  6: { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  2: { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  5: { n: [-1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  3: { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  4: { n: [0, 0, -1], u: [1, 0, 0], v: [0, 1, 0] },
};

function Die({
  value,
  tick,
  position,
  size,
  phase,
}: {
  value: number;
  tick: number;
  position: V3;
  size: number;
  phase: number;
}) {
  const outer = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const toss = useToss(tick);
  const pips = useMemo(
    () =>
      Object.entries(PIPS).flatMap(([face, list]) => {
        const f = FACE[Number(face)]!;
        return list.map(([a, b]) => {
          const p: V3 = [0, 0, 0];
          for (let k = 0; k < 3; k++)
            p[k] = f.n[k]! * (size / 2 - 0.012) + (f.u[k]! * a + f.v[k]! * b) * size * 0.25;
          return p;
        });
      }),
    [size],
  );
  // A little turn about the vertical, different for every throw, so the dice do not look glued.
  const yaw = Math.sin(tick * 2.39 + phase) * 0.5;
  useFrame(({ clock }) => {
    const p = toss(clock.elapsedTime);
    if (outer.current) outer.current.position.y = position[1] + Math.sin(p * Math.PI) * size * 0.9;
    if (spin.current) {
      const w = (1 - p) ** 2 * Math.PI * 3;
      spin.current.rotation.set(w, w * 0.6 + phase, w * 0.3);
      if (p === 1) spin.current.rotation.set(0, 0, 0);
    }
  });
  return (
    <group ref={outer} position={position} rotation={[0, yaw, 0]}>
      <group ref={spin}>
        <group rotation={UP[value]}>
          <RoundedBox3D
            size={[size, size, size]}
            radius={size * 0.14}
            color="#f4efe4"
            roughness={0.35}
            shadows
          />
          {pips.map((p, i) => (
            <mesh key={i} position={p}>
              <sphereGeometry args={[size * 0.075, 14, 10]} />
              <meshStandardMaterial color="#1d1a16" roughness={0.6} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

/** Faces of the coin, drawn on a canvas: an emblem (heads) and the denomination «1» (tails). */
function useCoinFaces() {
  const faces = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const draw = (heads: boolean) => {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const g = c.getContext('2d')!;
      g.fillStyle = '#d2ab55';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = '#8c6a22';
      g.lineWidth = 10;
      g.beginPath();
      g.arc(128, 128, 112, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#8c6a22';
      if (heads) {
        // Sun with rays: a plain emblem, not any real coin.
        g.beginPath();
        g.arc(128, 128, 34, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 9;
        for (let k = 0; k < 12; k++) {
          const a = (k * Math.PI) / 6;
          g.beginPath();
          g.moveTo(128 + Math.cos(a) * 48, 128 + Math.sin(a) * 48);
          g.lineTo(128 + Math.cos(a) * 82, 128 + Math.sin(a) * 82);
          g.stroke();
        }
      } else {
        g.font = 'bold 150px Georgia, serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(1), 128, 138);
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    return { heads: draw(true), tails: draw(false) };
  }, []);
  useEffect(
    () => () => {
      faces?.heads.dispose();
      faces?.tails.dispose();
    },
    [faces],
  );
  return faces;
}

function Coin({ side, tick }: { side: number; tick: number }) {
  const faces = useCoinFaces();
  const outer = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const toss = useToss(tick);
  const R = 0.62;
  useFrame(({ clock }) => {
    const p = toss(clock.elapsedTime);
    if (outer.current) outer.current.position.y = 0.05 + Math.sin(p * Math.PI) * 1.1;
    if (spin.current) spin.current.rotation.x = (1 - p) ** 1.5 * Math.PI * 8;
  });
  return (
    <group ref={outer} position={[0, 0.05, 0]}>
      <group ref={spin}>
        <group rotation={[side === 1 ? Math.PI : 0, 0.4, 0]}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[R, R, 0.07, 64]} />
            <meshStandardMaterial
              attach="material-0"
              color="#b8913d"
              metalness={0.8}
              roughness={0.3}
            />
            <meshStandardMaterial
              attach="material-1"
              map={faces?.heads ?? null}
              metalness={0.55}
              roughness={0.35}
            />
            <meshStandardMaterial
              attach="material-2"
              map={faces?.tails ?? null}
              metalness={0.55}
              roughness={0.35}
            />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/** Lottery drum: a glass sphere on an axle between two posts, the balls inside, a tray in front. */
function Drum({
  counts,
  ball,
  tick,
  playing,
}: {
  counts: Record<UrnColour, number>;
  ball: UrnColour | null;
  tick: number;
  playing: boolean;
}) {
  const tk = useTokens();
  const balls = useMemo(() => drumBalls(counts), [counts]);
  const C: V3 = [0, 1.4, 0];
  const pile = useRef<THREE.Group>(null);
  const rings = useRef<THREE.Group>(null);
  const crank = useRef<THREE.Group>(null);
  const drawn = useRef<THREE.Mesh>(null);
  const toss = useToss(tick);
  const angle = useRef(0);
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    if (playing) angle.current += dt * 3;
    if (rings.current) rings.current.rotation.x = angle.current;
    if (crank.current) crank.current.rotation.x = angle.current;
    // The balls are tossed about while the drum turns, then settle at the bottom.
    if (pile.current) {
      const target = playing ? Math.sin(t * 5) * 0.55 : 0;
      pile.current.rotation.x += (target - pile.current.rotation.x) * Math.min(1, dt * 6);
      pile.current.rotation.z +=
        ((playing ? Math.cos(t * 4) * 0.3 : 0) - pile.current.rotation.z) * Math.min(1, dt * 6);
    }
    // The drawn ball rolls out of the drum into the tray.
    const p = toss(t);
    if (drawn.current) {
      drawn.current.position.set(0, 0.42 + (1 - p) * 0.55, 1.05 + p * 0.35);
    }
  });
  return (
    <group>
      {/* Base and posts */}
      <RoundedBox3D
        size={[3.2, 0.14, 1.2]}
        position={[0, 0.07, 0]}
        color={tk.metal}
        metalness={0.6}
        roughness={0.35}
        shadows
      />
      {[-1.3, 1.3].map((x) => (
        <mesh key={x} position={[x, 0.77, 0]} castShadow>
          <cylinderGeometry args={[0.06, 0.08, 1.3, 20]} />
          <meshStandardMaterial color={tk.metal} metalness={0.85} roughness={0.25} />
        </mesh>
      ))}
      <mesh position={C} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.035, 0.035, 2.75, 16]} />
        <meshStandardMaterial color={tk.metal} metalness={0.9} roughness={0.2} />
      </mesh>
      {/* Crank on the right post */}
      <group ref={crank} position={[1.42, C[1], 0]}>
        <mesh position={[0, -0.2, 0]}>
          <boxGeometry args={[0.04, 0.42, 0.06]} />
          <meshStandardMaterial color={tk.metal} metalness={0.85} roughness={0.25} />
        </mesh>
        <mesh position={[0.1, -0.4, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.045, 0.045, 0.2, 12]} />
          <meshStandardMaterial color={tk.accent} roughness={0.5} />
        </mesh>
      </group>
      {/* Glass sphere with two metal hoops that turn */}
      <mesh position={C}>
        <sphereGeometry args={[DRUM_R, 48, 32]} />
        <meshPhysicalMaterial
          color="#dfeaf2"
          transparent
          opacity={0.16}
          roughness={0.05}
          metalness={0}
          clearcoat={1}
          depthWrite={false}
        />
      </mesh>
      <group ref={rings} position={C}>
        {[0, Math.PI / 2].map((a) => (
          <mesh key={a} rotation={[0, a, 0]}>
            <torusGeometry args={[DRUM_R + 0.01, 0.02, 10, 72]} />
            <meshStandardMaterial color={tk.metal} metalness={0.9} roughness={0.2} />
          </mesh>
        ))}
      </group>
      <group ref={pile} position={C}>
        {balls.map((b, i) => (
          <mesh key={i} position={[b.x, b.y, b.z]} castShadow>
            <sphereGeometry args={[BALL_R, 20, 14]} />
            <meshStandardMaterial color={BALL_COLOUR[b.colour]} roughness={0.3} />
          </mesh>
        ))}
      </group>
      {/* Chute and tray for the drawn ball */}
      <mesh position={[0, 0.32, 1.32]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <cylinderGeometry args={[0.24, 0.24, 0.06, 32, 1, true]} />
        <meshStandardMaterial
          color={tk.metal}
          metalness={0.7}
          roughness={0.3}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh position={[0, 0.27, 1.32]}>
        <cylinderGeometry args={[0.26, 0.22, 0.08, 32]} />
        <meshStandardMaterial color={tk.metal} metalness={0.7} roughness={0.3} />
      </mesh>
      {ball ? (
        <mesh ref={drawn} castShadow>
          <sphereGeometry args={[BALL_R * 1.15, 24, 16]} />
          <meshStandardMaterial color={BALL_COLOUR[ball]} roughness={0.25} />
        </mesh>
      ) : null}
    </group>
  );
}

/** A felt mat under the coin and the dice. */
function Mat() {
  const tk = useTokens();
  return (
    <RoundedBox3D
      size={[3, 0.04, 2]}
      position={[0, -0.02, 0]}
      radius={0.02}
      color={tk.dark ? '#26332d' : '#3d6b55'}
      roughness={0.95}
      shadows
    />
  );
}

export default function ProbScene3D(p: ProbSceneProps) {
  const urn = p.experiment === 'urn';
  return (
    <GameScene3D
      quality={p.quality}
      label={p.label}
      resetLabel={p.resetLabel}
      look="studio"
      camera={urn ? [0.3, 2.6, 4.6] : [0, 2.6, 3.4]}
      target={urn ? [0, 1, 0.2] : [0, 0.3, 0]}
      height="clamp(260px, 44svh, 440px)"
      fitWidth={urn ? 3.6 : 2.3}
      fitHeight={urn ? 2.8 : 1.8}
      shadowExtent={4}
      onFps={p.onFps}
      onContextLost={p.onContextLost}
    >
      {urn ? null : <Mat />}
      {p.experiment === 'coin' ? <Coin side={p.coin ?? 0} tick={p.tick} /> : null}
      {p.experiment === 'die' ? (
        <Die value={p.dice?.[0] ?? 1} tick={p.tick} position={[0, 0.3, 0]} size={0.6} phase={0} />
      ) : null}
      {p.experiment === 'twoDice' ? (
        <>
          <Die
            value={p.dice?.[0] ?? 1}
            tick={p.tick}
            position={[-0.5, 0.25, 0]}
            size={0.5}
            phase={0.7}
          />
          <Die
            value={p.dice?.[1] ?? 1}
            tick={p.tick}
            position={[0.5, 0.25, 0.1]}
            size={0.5}
            phase={2.1}
          />
        </>
      ) : null}
      {urn ? <Drum counts={p.counts} ball={p.ball} tick={p.tick} playing={p.playing} /> : null}
      {p.caption ? <Label3D position={urn ? [0, 2.55, 0] : [0, 1.1, 0]} text={p.caption} /> : null}
    </GameScene3D>
  );
}
