'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { cn } from '../../cn.ts';
import type { RenderQuality } from './quality.ts';
import { Outline3D } from './parts.tsx';
import { StudioFrameContext } from '../studio-frame.ts';
import { LabStageContext } from '../stage.tsx';

export interface SceneTokens {
  bg: string;
  /** Page background: backdrop of the lab look. */
  page: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  info: string;
  success: string;
  danger: string;
  warning: string;
  /** Lab look: grid lines, metal and wood of the apparatus (lab palette tokens). */
  grid: string;
  metal: string;
  wood: string;
  /** Dark theme: derived shades (wood, board) are mixed differently. */
  dark: boolean;
}

const FALLBACK: SceneTokens = {
  bg: '#ffffff',
  page: '#f5efe5',
  surface: '#ede6da',
  border: '#cfc3b1',
  text: '#14120e',
  muted: '#4a443b',
  accent: '#9e4007',
  info: '#255f9e',
  success: '#186a3b',
  danger: '#a93224',
  warning: '#7d5210',
  grid: '#e0d6c6',
  metal: '#d3cec6',
  wood: '#b07a3f',
  dark: false,
};

function readTokens(el?: Element | null): SceneTokens {
  if (typeof document === 'undefined') return FALLBACK;
  // Read from the scene element: a lab workbench overrides the tokens with the lab palette.
  const css = getComputedStyle(el ?? document.documentElement);
  const v = (name: string, key: Exclude<keyof SceneTokens, 'dark'>) =>
    css.getPropertyValue(name).trim() || FALLBACK[key];
  const page = v('--bg', 'page');
  return {
    dark: new THREE.Color(page).getHSL({ h: 0, s: 0, l: 0 }).l < 0.5,
    bg: v('--surface', 'bg'),
    page,
    warning: v('--warning', 'warning'),
    grid: v('--lab-grid', 'grid'),
    metal: v('--lab-metal', 'metal'),
    wood: v('--lab-wood', 'wood'),
    surface: v('--surface-muted', 'surface'),
    border: v('--border', 'border'),
    text: v('--text', 'text'),
    muted: v('--text-muted', 'muted'),
    accent: v('--accent', 'accent'),
    info: v('--info', 'info'),
    success: v('--success', 'success'),
    danger: v('--danger', 'danger'),
  };
}

/** Design tokens as colours for the scene; follows the light/dark switch. */
export function useSceneTokens(el?: Element | null): SceneTokens {
  const [tokens, setTokens] = useState<SceneTokens>(() => readTokens(el));
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const update = () => setTokens(readTokens(el));
    update();
    mq?.addEventListener('change', update);
    // The lab theme (light / dark studio) is switched on <html data-lab-theme>.
    const mo =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(() => requestAnimationFrame(update));
    mo?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-lab-theme'],
    });
    return () => {
      mq?.removeEventListener('change', update);
      mo?.disconnect();
    };
  }, [el]);
  return tokens;
}

const OverlayContext = createContext<HTMLDivElement | null>(null);
const TokensContext = createContext<SceneTokens | null>(null);
export const useTokens = () => useContext(TokensContext)!;

/**
 * Visual look of a scene. `classic` is the approved look of November 2026; `lab` is the
 * engineering look of the lab design system (docs/lab-design-system.md): white-blue backdrop,
 * metric grid, axes, soft shadows, realistic apparatus. Opt-in per lab while it is reviewed.
 * `studio` is the dark studio of the owner's reference (12.12.2026): a lit metal stage in a dark
 * room, realistic materials, bright vectors; used inside a `.lab-studio` scope (dark tokens).
 */
export type SceneLook = 'classic' | 'lab' | 'studio';
const LookContext = createContext<SceneLook>('classic');
export const useSceneLook = () => useContext(LookContext);

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    ? (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
    : false;
}

/** Measures the average frame rate over the first two seconds, once. */
function FpsProbe({ onFps }: { onFps: (fps: number) => void }) {
  const frames = useRef(0);
  const start = useRef<number | null>(null);
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    const now = performance.now();
    start.current ??= now;
    frames.current += 1;
    const elapsed = now - start.current;
    if (elapsed >= 2000) {
      done.current = true;
      onFps((frames.current * 1000) / elapsed);
    }
  });
  return null;
}

/** Orbit / pinch / pan around the target; `resetKey` changes return to the default view. */
function Controls({
  position,
  target,
  resetKey,
  fitWidth,
  fitHeight,
  navigation = 'rotate',
  api,
  onReset,
}: {
  position: [number, number, number];
  target: [number, number, number];
  resetKey: number;
  /** Scene width that must fit the view; the camera moves back on narrow (phone) screens. */
  fitWidth?: number;
  /** Scene height that must fit the view (tall set-ups: a table with a hanging load). */
  fitHeight?: number;
  navigation?: 'rotate' | 'pan';
  api?: RefObject<SceneCamera | null>;
  onReset?: () => void;
}) {
  const { camera, gl, size } = useThree();
  const look = useContext(LookContext);
  // Lab look: "default view" glides back instead of jumping (not with reduced motion).
  const glide = useRef<{
    from: THREE.Vector3;
    to: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    start: number;
  } | null>(null);
  const lastReset = useRef(resetKey);
  const aspect = size.width / Math.max(size.height, 1);
  const controls = useMemo(() => new OrbitControls(camera, gl.domElement), [camera, gl]);
  useEffect(() => {
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2 - 0.02; // never below the ground
    return () => controls.dispose();
  }, [controls]);
  useEffect(() => {
    const pan = navigation === 'pan';
    controls.mouseButtons.LEFT = pan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    controls.mouseButtons.RIGHT = pan ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    controls.touches.ONE = pan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  }, [controls, navigation]);
  useEffect(() => {
    if (!api) return;
    api.current = {
      reset: () => onReset?.(),
      zoom: (factor: number) => {
        const offset = camera.position.clone().sub(controls.target);
        const len = THREE.MathUtils.clamp(offset.length() * factor, 2, 200);
        camera.position.copy(controls.target).add(offset.setLength(len));
        controls.update();
      },
      focus: (point, distance) => {
        const to = new THREE.Vector3(...point);
        const offset = camera.position.clone().sub(controls.target).setLength(distance);
        const end = to.clone().add(offset);
        if (prefersReducedMotion()) {
          glide.current = null;
          camera.position.copy(end);
          controls.target.copy(to);
          controls.update();
          return;
        }
        glide.current = {
          from: camera.position.clone(),
          to: end,
          fromTarget: controls.target.clone(),
          toTarget: to,
          start: performance.now(),
        };
      },
      lock: (on: boolean) => {
        controls.enabled = !on;
      },
      spin: (on: boolean) => {
        controls.autoRotate = on && !prefersReducedMotion();
        controls.autoRotateSpeed = 1.2;
      },
    };
    return () => {
      api.current = null;
    };
  }, [api, camera, controls, onReset]);
  // Arrays are recreated on every render: react to their values, not identities.
  const posKey = position.join(',');
  const targetKey = target.join(',');
  useEffect(() => {
    const [px, py, pz] = posKey.split(',').map(Number) as [number, number, number];
    const [tx, ty, tz] = targetKey.split(',').map(Number) as [number, number, number];
    const offset = new THREE.Vector3(px - tx, py - ty, pz - tz);
    if ((fitWidth || fitHeight) && camera instanceof THREE.PerspectiveCamera) {
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const need = Math.max(
        fitWidth ? (fitWidth / 2 / (half * aspect)) * 1.1 : 0,
        fitHeight ? (fitHeight / 2 / half) * 1.1 : 0,
      );
      if (offset.length() < need) offset.setLength(need);
    }
    const to = new THREE.Vector3(tx + offset.x, ty + offset.y, tz + offset.z);
    const toTarget = new THREE.Vector3(tx, ty, tz);
    const isReset = lastReset.current !== resetKey;
    lastReset.current = resetKey;
    if (isReset && look === 'lab' && !prefersReducedMotion()) {
      glide.current = {
        from: camera.position.clone(),
        to,
        fromTarget: controls.target.clone(),
        toTarget,
        start: performance.now(),
      };
      return;
    }
    glide.current = null;
    camera.position.copy(to);
    controls.target.copy(toTarget);
    controls.update();
  }, [camera, controls, posKey, targetKey, resetKey, fitWidth, fitHeight, aspect, look]);
  useFrame(() => {
    const g = glide.current;
    if (g) {
      const t = Math.min(1, (performance.now() - g.start) / 600);
      const e = 1 - Math.pow(1 - t, 3); // ease-out
      camera.position.lerpVectors(g.from, g.to, e);
      controls.target.lerpVectors(g.fromTarget, g.toTarget, e);
      if (t >= 1) glide.current = null;
    }
    controls.update();
  });
  return null;
}

/**
 * Text label that follows a 3D point. A plain DOM element in the overlay above the canvas
 * (the canvas has its own React renderer, so labels are managed imperatively), crisp and translated.
 */
export function Label3D({
  position,
  text,
  className,
  plain,
}: {
  position: [number, number, number];
  text: string;
  className?: string;
  /** Text only, without the chip (scale numbers, captions on surfaces). */
  plain?: boolean;
}) {
  const overlay = useContext(OverlayContext);
  const look = useContext(LookContext);
  const el = useMemo(
    () => (typeof document === 'undefined' ? null : document.createElement('span')),
    [],
  );
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    if (!overlay || !el) return;
    overlay.appendChild(el);
    return () => el.remove();
  }, [overlay, el]);
  useEffect(() => {
    if (!el) return;
    el.className =
      (plain
        ? 'font-num pointer-events-none absolute top-0 left-0 text-[0.8rem] leading-none whitespace-nowrap text-text-muted '
        : look !== 'classic'
          ? 'font-num pointer-events-none absolute top-0 left-0 rounded-sm border border-border/80 bg-surface/90 px-1.5 py-1 text-[0.75rem] leading-none font-medium whitespace-nowrap text-text '
          : 'pointer-events-none absolute top-0 left-0 rounded bg-surface/80 px-1 text-xs whitespace-nowrap text-text ') +
      (className ?? '');
    el.textContent = text;
  }, [el, text, className, look, plain]);
  useFrame(() => {
    if (!el) return;
    v.set(...position).project(camera);
    el.style.opacity = v.z < 1 ? '1' : '0';
    el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`;
  });
  return null;
}

/** Arrow from `from` to `to` (shaft + head); hidden when shorter than a few millimetres. */
export function Arrow3D({
  from,
  to,
  color,
  radius = 0.04,
}: {
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  radius?: number;
}) {
  const look = useContext(LookContext);
  const tk = useContext(TokensContext);
  // Lab look, dark theme: a faint additive halo around the shaft (the "instrument" glow).
  const glow = look === 'studio' || (look === 'lab' && tk?.dark);
  const a = new THREE.Vector3(...from);
  const dir = new THREE.Vector3(...to).sub(a);
  const len = dir.length();
  if (len < 0.05) return null;
  const head = Math.min(0.35, len * 0.35);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.clone().normalize(),
  );
  const shaft = len - head;
  return (
    // Vectors are drawn over the bodies (no depth test): a force must stay visible even when it
    // points into the wedge or the ground.
    <group position={a} quaternion={q}>
      {glow ? (
        <mesh position={[0, len / 2, 0]} renderOrder={9}>
          <cylinderGeometry args={[radius * 3.2, radius * 3.2, len, 12]} />
          <meshBasicMaterial
            color={color}
            depthTest={false}
            depthWrite={false}
            transparent
            opacity={0.16}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      ) : null}
      <mesh position={[0, shaft / 2, 0]} renderOrder={10}>
        <cylinderGeometry args={[radius, radius, shaft, 8]} />
        <meshBasicMaterial color={color} depthTest={false} transparent />
      </mesh>
      <mesh position={[0, shaft + head / 2, 0]} renderOrder={10}>
        <coneGeometry args={[radius * 3, head, 12]} />
        <meshBasicMaterial color={color} depthTest={false} transparent />
      </mesh>
    </group>
  );
}

/** A light beam: a thin bright cylinder between two points (drawn over nothing, lit by nothing). */
export function Beam3D({
  from,
  to,
  color,
  radius = 0.035,
  opacity = 1,
}: {
  from: [number, number, number];
  to: [number, number, number];
  color: string;
  radius?: number;
  opacity?: number;
}) {
  const a = new THREE.Vector3(...from);
  const dir = new THREE.Vector3(...to).sub(a);
  const len = dir.length();
  if (len < 1e-3) return null;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const mid = new THREE.Vector3(...from).add(new THREE.Vector3(...to)).multiplyScalar(0.5);
  return (
    <mesh position={mid} quaternion={q}>
      <cylinderGeometry args={[radius, radius, len, 8]} />
      <meshBasicMaterial color={color} transparent={opacity < 1} opacity={opacity} />
    </mesh>
  );
}

/** Right-angled wedge (inclined plane): legs `base` along x and `height` along y, centred in z. */
export function Wedge3D({
  base,
  height,
  depth,
  color,
  position,
  shadows,
  outline,
  roughness = 1,
  metalness = 0,
}: {
  base: number;
  height: number;
  depth: number;
  color: string;
  position: [number, number, number];
  shadows?: boolean;
  /** Colour of a thin outline along the edges (lab look). */
  outline?: string;
  roughness?: number;
  metalness?: number;
}) {
  const geometry = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(Math.max(base, 0.01), 0);
    shape.lineTo(0, Math.max(height, 0.01));
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    g.translate(0, 0, -depth / 2);
    return g;
  }, [base, height, depth]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} position={position} castShadow={shadows} receiveShadow={shadows}>
      {/* Polygon offset pushes the faces back a little so that the outline is not hidden by them. */}
      <meshStandardMaterial
        color={color}
        roughness={roughness}
        metalness={metalness}
        polygonOffset={Boolean(outline)}
        polygonOffsetFactor={1}
        polygonOffsetUnits={1}
      />
      {outline ? <Outline3D geometry={geometry} color={outline} opacity={0.55} /> : null}
    </mesh>
  );
}

class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(
    private coils: number,
    private radius: number,
    private length = 1,
  ) {
    super();
  }
  override getPoint(t: number, target = new THREE.Vector3()) {
    const a = t * this.coils * Math.PI * 2;
    return target.set(t * this.length, this.radius * Math.cos(a), this.radius * Math.sin(a));
  }
}

/** Coil spring along +x from `from`, stretched to `length` (the coils stretch evenly, as in a real spring). */
export function Spring3D({
  from,
  length,
  radius = 0.25,
  coils = 12,
  wire = 0.03,
  color,
  segments = 240,
  metalness = 0,
  roughness = 1,
  shadows,
}: {
  from: [number, number, number];
  length: number;
  radius?: number;
  coils?: number;
  wire?: number;
  color: string;
  segments?: number;
  metalness?: number;
  roughness?: number;
  shadows?: boolean;
}) {
  // Realistic (metal) springs are built at their real length, so the wire stays round when the
  // spring stretches; the classic look scales a unit spring (cheaper, the wire flattens).
  const real = metalness > 0;
  const len = Math.max(length, 0.01);
  const built = real ? Math.round(len * 100) / 100 : 1;
  const geometry = useMemo(
    () =>
      new THREE.TubeGeometry(new Helix(coils, radius, built), segments, wire, real ? 12 : 6, false),
    [coils, radius, wire, segments, real, built],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      geometry={geometry}
      position={from}
      scale={[real ? len / built : len, 1, 1]}
      castShadow={shadows}
    >
      <meshStandardMaterial color={color} metalness={metalness} roughness={roughness} />
    </mesh>
  );
}

/** Thick wire through points (straight segments), e.g. circuit conductors. */
export function Tube3D({
  points,
  radius = 0.05,
  color,
}: {
  points: [number, number, number][];
  radius?: number;
  color: string;
}) {
  const geometry = useMemo(() => {
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < points.length; i++)
      path.add(
        new THREE.LineCurve3(
          new THREE.Vector3(...points[i - 1]!),
          new THREE.Vector3(...points[i]!),
        ),
      );
    return new THREE.TubeGeometry(path, Math.max(8, points.length * 8), radius, 8, false);
  }, [points, radius]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial color={color} />
    </mesh>
  );
}

/** Polyline through model points (dashed for predicted paths). */
export function Polyline3D({
  points,
  color,
  dashed,
}: {
  points: [number, number, number][];
  color: string;
  dashed?: boolean;
}) {
  const line = useMemo(() => {
    const geometry = new THREE.BufferGeometry().setFromPoints(
      points.map((p) => new THREE.Vector3(...p)),
    );
    const material = dashed
      ? new THREE.LineDashedMaterial({ color, dashSize: 0.25, gapSize: 0.15 })
      : new THREE.LineBasicMaterial({ color });
    const l = new THREE.Line(geometry, material);
    if (dashed) l.computeLineDistances();
    return l;
  }, [points, color, dashed]);
  useEffect(
    () => () => {
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    },
    [line],
  );
  return <primitive object={line} />;
}

/** A classroom around the experiment: floor in metre tiles, back and left walls, a board. */
export interface RoomSpec {
  /** Centre of the floor (x, z). */
  center?: [number, number];
  width: number;
  depth: number;
  height: number;
  /** Draw the classroom board on the back wall. */
  board?: boolean;
  /** Height of the floor in scene units (below 0 when the experiment stands on a table). */
  floorY?: number;
}

/** Blend of two colours (0 → a, 1 → b): derived shades stay tied to the design tokens. */
export function mix(a: string, b: string, t: number): string {
  return '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
}

function FloorGrid({ width, depth, color }: { width: number; depth: number; color: string }) {
  const lines = useMemo(() => {
    const pts: number[] = [];
    for (let x = -width / 2; x <= width / 2 + 1e-6; x += 1)
      pts.push(x, 0, -depth / 2, x, 0, depth / 2);
    for (let z = -depth / 2; z <= depth / 2 + 1e-6; z += 1)
      pts.push(-width / 2, 0, z, width / 2, 0, z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return new THREE.LineSegments(
      g,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5 }),
    );
  }, [width, depth, color]);
  useEffect(
    () => () => {
      lines.geometry.dispose();
      (lines.material as THREE.Material).dispose();
    },
    [lines],
  );
  return <primitive object={lines} />;
}

/** Walls face the default camera; seen from behind they disappear (back faces are culled). */
export function Room3D({ spec, shadows }: { spec: RoomSpec; shadows?: boolean }) {
  const tk = useTokens();
  const [cx, cz] = spec.center ?? [0, 0];
  const { width: w, depth: d, height: h } = spec;
  const floor = mix(tk.surface, tk.muted, 0.12);
  const wall = mix(tk.bg, tk.surface, 0.55);
  const side = mix(tk.bg, tk.surface, 0.8);
  const trim = mix(tk.surface, tk.text, 0.25);
  return (
    <group position={[cx, spec.floorY ?? 0, cz]}>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]} receiveShadow={shadows}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color={floor} />
      </mesh>
      <group position={[0, 0.001, 0]}>
        <FloorGrid width={w} depth={d} color={tk.border} />
      </group>
      <mesh position={[0, h / 2, -d / 2]} receiveShadow={shadows}>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial color={wall} />
      </mesh>
      <mesh position={[-w / 2, h / 2, 0]} rotation-y={Math.PI / 2} receiveShadow={shadows}>
        <planeGeometry args={[d, h]} />
        <meshStandardMaterial color={side} />
      </mesh>
      <mesh position={[0, 0.08, -d / 2 + 0.03]}>
        <boxGeometry args={[w, 0.16, 0.06]} />
        <meshStandardMaterial color={trim} />
      </mesh>
      <mesh position={[-w / 2 + 0.03, 0.08, 0]}>
        <boxGeometry args={[0.06, 0.16, d]} />
        <meshStandardMaterial color={trim} />
      </mesh>
      {spec.board ? (
        <group position={[0, Math.min(h * 0.55, h - 1.4), -d / 2 + 0.02]}>
          <mesh>
            <boxGeometry args={[Math.min(w * 0.45, 7) + 0.2, 2.2, 0.04]} />
            <meshStandardMaterial color={trim} />
          </mesh>
          <mesh position={[0, 0, 0.025]}>
            <planeGeometry args={[Math.min(w * 0.45, 7), 2]} />
            <meshStandardMaterial color={mix(tk.success, tk.text, 0.55)} />
          </mesh>
        </group>
      ) : null}
    </group>
  );
}

/**
 * Lab light: a neutral key light with soft shadows fitted to the experiment, a cool fill from the
 * other side, a dim sky/ground light and (high quality only) soft reflections from a neutral room,
 * so that metal parts read as metal.
 */
function LabLights({
  high,
  extent,
  target,
}: {
  high: boolean;
  extent: number;
  target: [number, number, number];
}) {
  const tk = useTokens();
  const { gl, scene } = useThree();
  const key = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    if (!high) return;
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.5;
    return () => {
      scene.environment = null;
      env.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, high]);
  const [tx, ty, tz] = target;
  useEffect(() => {
    const l = key.current;
    if (!l) return;
    l.target.position.set(tx, ty, tz);
    l.target.updateMatrixWorld();
    const cam = l.shadow.camera;
    cam.left = -extent;
    cam.right = extent;
    cam.top = extent;
    cam.bottom = -extent;
    cam.near = 1;
    cam.far = 80;
    cam.updateProjectionMatrix();
  }, [tx, ty, tz, extent]);
  return (
    <>
      <hemisphereLight
        args={[tk.dark ? tk.text : tk.page, tk.surface, high ? (tk.dark ? 0.35 : 0.6) : 1.8]}
      />
      <directionalLight
        ref={key}
        position={[tx + 6, ty + 16, tz + 12]}
        intensity={high ? (tk.dark ? 1.4 : 2.0) : 1.5}
        castShadow={high}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />
      <directionalLight position={[tx - 12, ty + 6, tz + 6]} intensity={tk.dark ? 0.3 : 0.5} />
    </>
  );
}

/** Major grid step in metres so that major lines stay 1.5–6 scene units apart. */
function majorStep(unit: number): number {
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50];
  return steps.find((m) => m * unit >= 1.5) ?? 50;
}

/**
 * Lab look ground: a drawing-board plane with a metric grid (major and minor lines) that fades
 * out towards the edges and into the backdrop. The grid is a texture (mipmapped), so it does not
 * flicker like thin lines. `unit` is scene units per metre; without it the grid is in scene units.
 */
function LabGround({ size, unit, shadows }: { size: number; unit?: number; shadows: boolean }) {
  const tk = useTokens();
  const { gl } = useThree();
  const extent = size * 2; // scene units covered by the texture
  const major = unit ? majorStep(unit) * unit : 1; // scene units between major lines
  const texture = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const px = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = px;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = tk.page;
    ctx.fillRect(0, 0, px, px);
    const perUnit = px / extent;
    const line = (step: number, color: string, width: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      const n = Math.floor(extent / 2 / step);
      for (let i = -n; i <= n; i++) {
        const c = px / 2 + i * step * perUnit;
        ctx.moveTo(c, 0);
        ctx.lineTo(c, px);
        ctx.moveTo(0, c);
        ctx.lineTo(px, c);
      }
      ctx.stroke();
    };
    if ((major / 5) * perUnit >= 6) line(major / 5, mix(tk.page, tk.grid, 0.5), 1);
    line(major, tk.grid, 2);
    // Fade the grid into the backdrop towards the edges.
    const g = ctx.createRadialGradient(px / 2, px / 2, px * 0.14, px / 2, px / 2, px * 0.45);
    const plain = new THREE.Color(tk.page).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    g.addColorStop(0, `rgba(${plain.r * 255},${plain.g * 255},${plain.b * 255},0)`);
    g.addColorStop(1, tk.page);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, px, px);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = gl.capabilities.getMaxAnisotropy();
    return t;
  }, [tk.page, tk.grid, extent, major, gl]);
  useEffect(() => () => texture?.dispose(), [texture]);
  return (
    <>
      <fog attach="fog" args={[tk.page, size * 1.1, size * 2.4]} />
      {/* No reflections on the ground: at grazing angles they paint a grey band on the horizon. */}
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 0]} receiveShadow={shadows}>
        <planeGeometry args={[size * 8, size * 8]} />
        <meshStandardMaterial color={tk.page} roughness={1} envMapIntensity={0} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]} receiveShadow={shadows}>
        <planeGeometry args={[extent, extent]} />
        <meshStandardMaterial map={texture} roughness={1} envMapIntensity={0} />
      </mesh>
    </>
  );
}

/**
 * Small axes gizmo in the bottom-left corner of the overlay (x red, y green, z blue, as in CAD).
 * Drawn as SVG and turned with the camera every frame.
 */
function AxesGizmo() {
  const overlay = useContext(OverlayContext);
  const tk = useTokens();
  const { camera } = useThree();
  const svg = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const ns = 'http://www.w3.org/2000/svg';
    const el = document.createElementNS(ns, 'svg');
    el.setAttribute('width', '64');
    el.setAttribute('height', '64');
    el.setAttribute('viewBox', '-32 -32 64 64');
    el.setAttribute('class', 'absolute bottom-2 left-2');
    el.setAttribute('data-testid', 'axes-gizmo');
    return el;
  }, []);
  const parts = useMemo(() => {
    if (!svg) return [];
    const ns = 'http://www.w3.org/2000/svg';
    return (['x', 'y', 'z'] as const).map((name) => {
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', '0');
      line.setAttribute('y1', '0');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-linecap', 'round');
      const text = document.createElementNS(ns, 'text');
      text.textContent = name.toUpperCase();
      text.setAttribute('font-size', '10');
      text.setAttribute('font-weight', '600');
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('dominant-baseline', 'central');
      svg.append(line, text);
      return { name, line, text };
    });
  }, [svg]);
  useEffect(() => {
    const colors = { x: tk.danger, y: tk.success, z: tk.info };
    for (const p of parts) {
      p.line.setAttribute('stroke', colors[p.name]);
      p.text.setAttribute('fill', colors[p.name]);
    }
  }, [parts, tk.danger, tk.success, tk.info]);
  useEffect(() => {
    if (!overlay || !svg) return;
    overlay.appendChild(svg);
    return () => svg.remove();
  }, [overlay, svg]);
  const v = useMemo(() => new THREE.Vector3(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  useFrame(() => {
    q.copy(camera.quaternion).invert();
    for (const p of parts) {
      v.set(p.name === 'x' ? 1 : 0, p.name === 'y' ? 1 : 0, p.name === 'z' ? 1 : 0).applyQuaternion(
        q,
      );
      const x = v.x * 20;
      const y = -v.y * 20;
      p.line.setAttribute('x2', x.toFixed(1));
      p.line.setAttribute('y2', y.toFixed(1));
      p.text.setAttribute('x', (v.x * 28).toFixed(1));
      p.text.setAttribute('y', (-v.y * 28).toFixed(1));
    }
  });
  return null;
}

/** Canvas texture helper (browser only); `draw` paints on a square canvas of `px` pixels. */
function useCanvasTexture(
  px: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  deps: unknown[],
) {
  const texture = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = px;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    draw(ctx);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => () => texture?.dispose(), [texture]);
  return texture;
}

/**
 * Studio light: a soft key light from above and in front with shadows, a cool rim light from
 * behind that outlines metal edges, a dim fill and (high quality) studio reflections, so the
 * spring, the stand and the stage read as polished metal.
 */
function StudioLights({
  high,
  extent,
  target,
}: {
  high: boolean;
  extent: number;
  target: [number, number, number];
}) {
  const { gl, scene } = useThree();
  const key = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = high ? 0.45 : 0.3;
    return () => {
      scene.environment = null;
      env.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, high]);
  const [tx, ty, tz] = target;
  useEffect(() => {
    const l = key.current;
    if (!l) return;
    l.target.position.set(tx, ty, tz);
    l.target.updateMatrixWorld();
    const cam = l.shadow.camera;
    cam.left = -extent;
    cam.right = extent;
    cam.top = extent;
    cam.bottom = -extent;
    cam.near = 1;
    cam.far = 80;
    cam.updateProjectionMatrix();
  }, [tx, ty, tz, extent]);
  const tk = useTokens();
  return (
    <>
      <hemisphereLight
        args={tk.dark ? ['#d9d4cc', '#0c0b0a', 0.35] : ['#fffaf2', '#b8ad9c', 0.9]}
      />
      <directionalLight
        ref={key}
        position={[tx + 3, ty + 14, tz + 9]}
        intensity={2.4}
        castShadow={high}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-radius={6}
      />
      <directionalLight position={[tx - 6, ty + 5, tz - 10]} intensity={1.2} color="#dfe6f2" />
      <directionalLight position={[tx + 10, ty + 2, tz + 4]} intensity={0.35} />
    </>
  );
}

/**
 * Studio stage: a brushed-metal table lit in a pool under the key light, fading into a dark
 * room, and a soft glow on the backdrop behind the experiment. No grid: the lab draws its own
 * scale where it measures.
 */
function StudioStage({ size, shadows }: { size: number; shadows: boolean }) {
  const tk = useTokens();
  const floor = useCanvasTexture(
    1024,
    (ctx) => {
      const px = 1024;
      ctx.fillStyle = tk.dark ? '#35322e' : '#d9d2c6';
      ctx.fillRect(0, 0, px, px);
      // Brushed grain along x.
      for (let i = 0; i < 2600; i++) {
        const y = Math.random() * px;
        const l = 40 + Math.random() * 260;
        const x = Math.random() * px;
        const c = Math.random() < 0.5 ? 255 : 0;
        ctx.strokeStyle = `rgba(${c},${c},${c},${0.02 + Math.random() * 0.05})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + l, y);
        ctx.stroke();
      }
      // Pool of light in the middle, dark towards the edges.
      const g = ctx.createRadialGradient(px / 2, px / 2, px * 0.05, px / 2, px / 2, px * 0.5);
      if (tk.dark) {
        g.addColorStop(0, 'rgba(255,255,255,0.10)');
        g.addColorStop(0.55, 'rgba(0,0,0,0.25)');
        g.addColorStop(1, 'rgba(0,0,0,0.92)');
      } else {
        // Light studio: the table fades into the light room instead of the dark.
        const c = new THREE.Color(tk.page);
        const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
        g.addColorStop(0, 'rgba(255,255,255,0.18)');
        g.addColorStop(0.6, `rgba(${rgb},0.2)`);
        g.addColorStop(1, `rgba(${rgb},0.95)`);
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, px, px);
    },
    [tk.dark, tk.page],
  );
  const backdrop = useCanvasTexture(
    512,
    (ctx) => {
      const px = 512;
      ctx.fillStyle = tk.page;
      ctx.fillRect(0, 0, px, px);
      const g = ctx.createRadialGradient(px * 0.45, px * 0.55, 0, px * 0.45, px * 0.55, px * 0.6);
      g.addColorStop(0, tk.dark ? 'rgba(120,116,110,0.55)' : 'rgba(255,255,255,0.7)');
      g.addColorStop(0.5, tk.dark ? 'rgba(60,57,54,0.25)' : 'rgba(255,255,255,0.25)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, px, px);
    },
    [tk.page, tk.dark],
  );
  return (
    <>
      <fog attach="fog" args={[tk.page, size * 1.2, size * 3]} />
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 0]} receiveShadow={shadows}>
        <planeGeometry args={[size * 2.4, size * 2.4]} />
        <meshStandardMaterial
          color="#ffffff"
          map={floor}
          metalness={0.3}
          roughness={0.55}
          envMapIntensity={0.35}
        />
      </mesh>
      <mesh position={[0, size * 0.6, -size * 0.9]}>
        <planeGeometry args={[size * 5, size * 2.4]} />
        <meshBasicMaterial map={backdrop} fog={false} toneMapped={false} />
      </mesh>
    </>
  );
}

/** Imperative camera actions for toolbars outside the canvas (zoom buttons, default view). */
export interface SceneCamera {
  reset: () => void;
  /** Factor below 1 moves closer, above 1 moves away. */
  zoom: (factor: number) => void;
  /** Glides the view to look at a point from the given distance (zoom to a detail). */
  focus?: (point: [number, number, number], distance: number) => void;
  /** Stops the orbit while a body is dragged in the scene. */
  lock?: (on: boolean) => void;
  /** Slow turn around the target (360° view); off with reduced motion. */
  spin?: (on: boolean) => void;
}

/**
 * Shared 3D canvas of the lab template: token colours, light, ground grid, orbit controls,
 * a "default view" button and an HTML overlay for labels. Physics stays in the model.
 */
export function GameScene3D({
  quality,
  label,
  resetLabel,
  camera,
  target,
  gridSize = 20,
  gridUnit,
  room,
  ground = true,
  look = 'classic',
  fitWidth,
  fitHeight,
  shadowExtent = 12,
  axes = true,
  navigation = 'rotate',
  cameraRef,
  resetButton = true,
  height,
  hud,
  onFps,
  onContextLost,
  children,
}: {
  quality: Exclude<RenderQuality, '2d'>;
  label: string;
  resetLabel: string;
  camera: [number, number, number];
  target: [number, number, number];
  gridSize?: number;
  /** Lab look: scene units per metre, so that the ground grid is metric. */
  gridUnit?: number;
  /** A classroom around the experiment instead of the open grid (classic look). */
  room?: RoomSpec;
  /** Ground grid when there is no room; off for scenes with their own surroundings (lift shaft). */
  ground?: boolean;
  /** Visual look; `lab` is opt-in per lab while it is being reviewed. */
  look?: SceneLook;
  fitWidth?: number;
  fitHeight?: number;
  /** Half-size of the area that receives soft shadows in the lab look (scene units). */
  shadowExtent?: number;
  /** Lab look: axes gizmo in the corner. */
  axes?: boolean;
  /** What a one-finger / left-button drag does: turn the view or move it. */
  navigation?: 'rotate' | 'pan';
  /** Receives camera actions for external toolbars. */
  cameraRef?: RefObject<SceneCamera | null>;
  /** Built-in "default view" button; off when a toolbar outside has its own. */
  resetButton?: boolean;
  /** CSS height of the scene; the default fits a page column. */
  height?: string;
  /** Lab look: live readings in the top-left corner (decorative copy of the panel values). */
  hud?: ReactNode;
  onFps?: (fps: number) => void;
  onContextLost?: () => void;
  children: ReactNode;
}) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const tokens = useSceneTokens(box);
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const high = quality === 'high';
  // Inside a lab studio frame every scene takes the studio look, so it follows the lab theme.
  const framed = useContext(StudioFrameContext);
  // On the lab stage the experiment is the centre of the page: a taller scene.
  const staged = useContext(LabStageContext);
  const shown: SceneLook = framed ? 'studio' : look;
  const lab = shown === 'lab';
  const studio = shown === 'studio';
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return (
    <div className="relative">
      <div
        ref={setBox}
        role="img"
        aria-label={label}
        className={cn(
          // The lab look always uses the lab palette, also on pages not yet moved to the workbench.
          lab && 'lab-theme',
          studio && 'lab-studio',
          'relative w-full overflow-hidden rounded-md bg-surface',
          height
            ? undefined
            : staged
              ? 'h-[clamp(300px,60svh,600px)]'
              : 'h-[clamp(260px,50svh,460px)]',
        )}
        style={height ? { height } : undefined}
        data-testid="scene-3d"
        data-quality={quality}
        data-look={shown}
      >
        <Canvas
          dpr={high ? [1, 2] : 1}
          shadows={high ? (lab || studio ? 'soft' : true) : false}
          gl={{ antialias: high, powerPreference: high ? 'high-performance' : 'low-power' }}
          camera={{ position: camera, fov: 45, near: 0.1, far: 500 }}
          onCreated={({ gl }) => {
            // Neutral tone mapping keeps the brand colours close to their tokens (ACES darkens them).
            if (lab || studio) gl.toneMapping = THREE.NeutralToneMapping;
            gl.domElement.addEventListener('webglcontextlost', (e) => {
              e.preventDefault();
              // Unmounting the canvas (switch to 2D) releases the context too: not a failure.
              if (alive.current) onContextLost?.();
            });
          }}
        >
          <LookContext.Provider value={shown}>
            <TokensContext.Provider value={tokens}>
              <OverlayContext.Provider value={overlay}>
                <color attach="background" args={[lab || studio ? tokens.page : tokens.bg]} />
                {studio ? (
                  <StudioLights high={high} extent={shadowExtent} target={target} />
                ) : lab ? (
                  <LabLights high={high} extent={shadowExtent} target={target} />
                ) : (
                  <>
                    <hemisphereLight args={[tokens.bg, tokens.surface, 1.2]} />
                    <directionalLight position={[8, 14, 10]} intensity={1.4} castShadow={high} />
                  </>
                )}
                {studio ? (
                  ground ? (
                    <StudioStage size={gridSize} shadows={high} />
                  ) : null
                ) : room && !lab ? (
                  <Room3D spec={room} shadows={high} />
                ) : !ground ? null : lab ? (
                  <LabGround size={gridSize} unit={gridUnit} shadows={high} />
                ) : (
                  <>
                    <gridHelper args={[gridSize * 2, gridSize * 2, tokens.muted, tokens.border]} />
                    <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]} receiveShadow={high}>
                      <planeGeometry args={[gridSize * 2, gridSize * 2]} />
                      <meshStandardMaterial color={tokens.surface} transparent opacity={0.6} />
                    </mesh>
                  </>
                )}
                {lab && axes ? <AxesGizmo /> : null}
                <Controls
                  position={camera}
                  target={target}
                  resetKey={resetKey}
                  fitWidth={fitWidth}
                  fitHeight={fitHeight}
                  navigation={navigation}
                  api={cameraRef}
                  onReset={() => setResetKey((k) => k + 1)}
                />
                {onFps ? <FpsProbe key={quality} onFps={onFps} /> : null}
                {children}
              </OverlayContext.Provider>
            </TokensContext.Provider>
          </LookContext.Provider>
        </Canvas>
        <div ref={setOverlay} className="pointer-events-none absolute inset-0" aria-hidden="true" />
        {lab || (framed && hud) ? (
          // Frame of an instrument screen: corner marks and the live readings.
          <div className="pointer-events-none absolute inset-2" aria-hidden="true">
            <span className="absolute top-0 left-0 size-3 border-t border-l border-text-muted/60" />
            <span className="absolute top-0 right-0 size-3 border-t border-r border-text-muted/60" />
            <span className="absolute bottom-0 left-0 size-3 border-b border-l border-text-muted/60" />
            <span className="absolute right-0 bottom-0 size-3 border-r border-b border-text-muted/60" />
            {hud ? (
              <div className="font-num absolute top-2 left-3 flex flex-col gap-0.5 text-[0.75rem] leading-tight text-text-muted">
                {hud}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {resetButton ? (
        <button
          type="button"
          onClick={() => setResetKey((k) => k + 1)}
          className={cn(
            'absolute bottom-2 min-h-11 rounded-md border border-border bg-surface/90 px-3 text-sm hover:bg-surface-muted',
            lab && axes ? 'left-20' : 'left-2',
          )}
        >
          {resetLabel}
        </button>
      ) : null}
    </div>
  );
}
