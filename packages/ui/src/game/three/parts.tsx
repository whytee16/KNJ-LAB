'use client';

import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';

/**
 * Building blocks of the lab look (see GameScene3D `look`). Drawing only: sizes and positions
 * always come from the model, these parts only change how the bodies look.
 */

/** Box with softly rounded edges (blocks, loads, tables). */
export function RoundedBox3D({
  size,
  radius = 0.06,
  color,
  roughness = 0.55,
  metalness = 0,
  position,
  rotation,
  shadows,
  map,
  opacity = 1,
  children,
}: {
  size: [number, number, number];
  radius?: number;
  color: string;
  roughness?: number;
  metalness?: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  shadows?: boolean;
  /** Surface texture (wood); the colour then tints it. */
  map?: THREE.Texture | null;
  /** Below 1: a see-through shell (X-ray views); it then writes no depth. */
  opacity?: number;
  children?: ReactNode;
}) {
  const [w, h, d] = size;
  const r = Math.min(radius, Math.min(w, h, d) / 2 - 1e-3);
  const geometry = useMemo(() => new RoundedBoxGeometry(w, h, d, 3, Math.max(r, 0)), [w, h, d, r]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      geometry={geometry}
      position={position}
      rotation={rotation}
      castShadow={shadows}
      receiveShadow={shadows}
    >
      <meshStandardMaterial
        color={map ? '#ffffff' : color}
        map={map ?? null}
        roughness={roughness}
        metalness={metalness}
        transparent={opacity < 1}
        opacity={opacity}
        depthWrite={opacity >= 1}
      />
      {children}
    </mesh>
  );
}

/**
 * Thin outline along the sharp edges of the parent mesh's geometry, like a technical drawing.
 * Put it inside a <mesh>; pass the same geometry.
 */
export function Outline3D({
  geometry,
  color,
  opacity = 0.35,
  thresholdAngle = 30,
}: {
  geometry: THREE.BufferGeometry;
  color: string;
  opacity?: number;
  thresholdAngle?: number;
}) {
  const lines = useMemo(() => {
    const edges = new THREE.EdgesGeometry(geometry, thresholdAngle);
    return new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity }),
    );
  }, [geometry, color, opacity, thresholdAngle]);
  useEffect(
    () => () => {
      lines.geometry.dispose();
      (lines.material as THREE.Material).dispose();
    },
    [lines],
  );
  return <primitive object={lines} />;
}

/**
 * Polyline with a real width in pixels (plain WebGL lines are always 1 px), solid or dashed.
 * Used for trajectories so that they stay readable on phones.
 */
export function FatLine3D({
  points,
  color,
  width = 3,
  dashed,
  dashSize = 0.3,
  gapSize = 0.18,
  opacity = 1,
}: {
  points: [number, number, number][];
  color: string;
  /** Width in CSS pixels. */
  width?: number;
  dashed?: boolean;
  dashSize?: number;
  gapSize?: number;
  opacity?: number;
}) {
  const size = useThree((s) => s.size);
  // Arrays are recreated on every render (and every animation frame): rebuild only on new values.
  const key = points.flat().join(',');
  const line = useMemo(() => {
    const g = new LineGeometry();
    g.setPositions(key.split(',').map(Number));
    const m = new LineMaterial({
      color: new THREE.Color(color).getHex(),
      linewidth: width,
      dashed: Boolean(dashed),
      dashSize,
      gapSize,
      transparent: opacity < 1,
      opacity,
      worldUnits: false,
    });
    const l = new Line2(g, m);
    l.computeLineDistances();
    return l;
  }, [key, color, width, dashed, dashSize, gapSize, opacity]);
  useEffect(() => {
    (line.material as LineMaterial).resolution.set(size.width, size.height);
  }, [line, size.width, size.height]);
  useEffect(
    () => () => {
      line.geometry.dispose();
      (line.material as LineMaterial).dispose();
    },
    [line],
  );
  return <primitive object={line} />;
}

/**
 * Wood texture for blocks and stands: a procedural grain (no image files, no external assets),
 * tinted with the lab wood token. Created once per colour.
 */
export function useWoodTexture(color: string): THREE.Texture | null {
  const texture = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const w = 256;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const base = new THREE.Color(color);
    const shade = (k: number) => {
      const c = base.clone().multiplyScalar(k);
      const rgb = c.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
      return `rgb(${Math.round(rgb.r * 255)},${Math.round(rgb.g * 255)},${Math.round(rgb.b * 255)})`;
    };
    ctx.fillStyle = shade(1);
    ctx.fillRect(0, 0, w, h);
    // Deterministic pseudo-random grain, so that every render looks the same.
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 46; i++) {
      const y0 = rnd() * h;
      const amp = 2 + rnd() * 6;
      const freq = 0.01 + rnd() * 0.03;
      ctx.strokeStyle = shade(0.78 + rnd() * 0.12);
      ctx.globalAlpha = 0.35 + rnd() * 0.4;
      ctx.lineWidth = 0.6 + rnd() * 1.6;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 4) {
        const y = y0 + Math.sin(x * freq + i) * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }, [color]);
  useEffect(() => () => texture?.dispose(), [texture]);
  return texture;
}
