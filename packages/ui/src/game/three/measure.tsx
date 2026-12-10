'use client';

import { useMemo } from 'react';
import * as THREE from 'three';
import { FatLine3D } from './parts.tsx';
import { Label3D } from './scene.tsx';

type V3 = [number, number, number];

/**
 * Dimension line of a technical drawing between two model points: extension lines, a line with
 * arrowheads offset by `offset`, and the value in the middle. Drawing only: the value is given.
 */
export function Dimension3D({
  from,
  to,
  offset,
  text,
  color,
}: {
  from: V3;
  to: V3;
  /** Shift of the dimension line from the measured edge (scene units). */
  offset: V3;
  text: string;
  color: string;
}) {
  const key = [...from, ...to, ...offset].join(',');
  const geo = useMemo(() => {
    const a = new THREE.Vector3(...from).add(new THREE.Vector3(...offset));
    const b = new THREE.Vector3(...to).add(new THREE.Vector3(...offset));
    const dir = b.clone().sub(a);
    const len = dir.length();
    dir.normalize();
    const off = new THREE.Vector3(...offset);
    const ext = off.length() > 1e-6 ? off.clone().normalize().multiplyScalar(0.15) : null;
    // Arrowheads: two short strokes at each end, at ±25° to the line.
    const side = ext ? ext.clone().normalize() : new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    const head = Math.min(0.22, len / 4);
    const tip = (p: THREE.Vector3, d: THREE.Vector3): V3[][] => {
      const back = d.clone().multiplyScalar(head);
      const wing = side.clone().multiplyScalar(head * 0.45);
      return [
        [p.toArray() as V3, p.clone().add(back).add(wing).toArray() as V3],
        [p.toArray() as V3, p.clone().add(back).sub(wing).toArray() as V3],
      ];
    };
    const segments: V3[][] = [
      [a.toArray() as V3, b.toArray() as V3],
      ...tip(a, dir),
      ...tip(b, dir.clone().negate()),
    ];
    if (ext) {
      segments.push([from, new THREE.Vector3(...from).add(off).add(ext).toArray() as V3]);
      segments.push([to, new THREE.Vector3(...to).add(off).add(ext).toArray() as V3]);
    }
    const mid = a.clone().add(b).multiplyScalar(0.5).toArray() as V3;
    return { segments, mid, short: len < 0.3 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (geo.short) return null;
  return (
    <group>
      {geo.segments.map((seg, i) => (
        <FatLine3D key={i} points={seg} color={color} width={1.5} />
      ))}
      <Label3D position={geo.mid} text={text} className="font-semibold" />
    </group>
  );
}

/**
 * Angle mark: a dashed arc of `radius` around `centre` in the xy-plane from direction `fromDeg`
 * through `sweepDeg` (counter-clockwise), with its label outside the arc.
 */
export function AngleArc3D({
  centre,
  radius,
  fromDeg,
  sweepDeg,
  text,
  color,
}: {
  centre: V3;
  radius: number;
  fromDeg: number;
  sweepDeg: number;
  text: string;
  color: string;
}) {
  const [cx, cy, cz] = centre;
  const points = useMemo(() => {
    const n = Math.max(8, Math.round(Math.abs(sweepDeg) / 3));
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = THREE.MathUtils.degToRad(fromDeg + (sweepDeg * i) / n);
      return [cx + radius * Math.cos(a), cy + radius * Math.sin(a), cz] as V3;
    });
  }, [cx, cy, cz, radius, fromDeg, sweepDeg]);
  if (Math.abs(sweepDeg) < 0.5) return null;
  const mid = THREE.MathUtils.degToRad(fromDeg + sweepDeg / 2);
  const r = radius + 0.75;
  return (
    <group>
      <FatLine3D points={points} color={color} width={2} dashed dashSize={0.12} gapSize={0.08} />
      <Label3D
        position={[cx + r * Math.cos(mid), cy + r * Math.sin(mid), cz]}
        text={text}
        className="font-semibold"
      />
    </group>
  );
}
