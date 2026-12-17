'use client';

import {
  BOARD_GX,
  BOARD_GY,
  isJumper,
  nodeA,
  nodeB,
  type BoardElement,
  type BoardKind,
  type BoardRun,
  type BoardState,
} from '@knj/physics';
import {
  GameScene3D,
  Label3D,
  RoundedBox3D,
  THREE,
  useFrame,
  useThree,
  useTokens,
  type SceneCamera,
  type ThreeEvent,
} from '@knj/ui/game3d';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  chargeSpeed,
  EDGE,
  edgeFrame,
  freeSlots,
  glowOf,
  jumperPath,
  nearestNode,
  nearestSlot,
  nodeAt,
  slotKey,
  TOP,
  type Slot,
  type V3,
} from './board-geometry';
import {
  batteryPath,
  EXPLODABLE,
  LAMP_PATH,
  LEAD_H,
  Part,
  Post,
  useEased,
  wireArc,
  type PartKey,
} from './board-parts3d';

/** Point on the board under a screen point (client px), or null outside the scene. */
export type BoardPicker = (clientX: number, clientY: number) => [number, number] | null;

export interface BoardSceneProps {
  quality: 'high' | 'low';
  onFps?: (fps: number) => void;
  onContextLost?: () => void;
  height: string;
  label: string;
  resetLabel: string;
  state: BoardState;
  run: BoardRun | null;
  selected: string | null;
  tool: 'select' | 'jumper' | BoardKind;
  /** Jumper tool: the terminal where the new jumper starts, and a tap on a terminal. */
  jumperFrom?: { x: number; y: number } | null;
  onNode?: (x: number, y: number) => void;
  /** A push button held down on the board (down) and let go. */
  onPress?: (id: string, down: boolean) => void;
  xray: boolean;
  charges: boolean;
  /** Animation speed: 1, slow motion (0,25; 0,1) or 0 (paused). */
  speed: number;
  explodeId: string | null;
  /** A part dragged in from the palette, over a free slot. */
  ghost: { kind: BoardKind; slot: Slot } | null;
  caption: (e: BoardElement) => string;
  partName: (k: PartKey) => string;
  burntText: string;
  /** Meter needle 0…1 (null: off or masked in a task). */
  needle: (e: BoardElement) => number | null;
  onSelect: (id: string | null) => void;
  onPlace: (slot: Slot) => void;
  onMove: (id: string, slot: Slot) => void;
  cameraRef: RefObject<SceneCamera | null>;
  /** Default view: framed on the circuit (see fitFrame). */
  frame: { camera: V3; target: V3; width: number };
  /** Receives the board picker (for dragging parts in from the palette). */
  onPicker: (p: BoardPicker | null) => void;
  /** A ready circuit of another lab: parts cannot be moved, only looked at. */
  fixed?: boolean;
}

const BOARD_W = (BOARD_GX - 1) * EDGE + 1.6;
const BOARD_D = (BOARD_GY - 1) * EDGE + 1.6;

/** Local point of an edge frame → scene point. */
function toWorld(s: Slot, p: V3): V3 {
  const { at, turn } = edgeFrame(s);
  const v = new THREE.Vector3(...p).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
  return [at[0] + v.x, at[1] + v.y, at[2] + v.z];
}

const poly = (pts: V3[]) => {
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 1; i < pts.length; i++)
    path.add(
      new THREE.LineCurve3(new THREE.Vector3(...pts[i - 1]!), new THREE.Vector3(...pts[i]!)),
    );
  return path;
};
const LAMP = poly(LAMP_PATH);
const CELL = poly(batteryPath(false));
const CELL_REV = poly(batteryPath(true));

/** Path of the conditional charges through a device (local frame, a → b). */
function pathOf(e: BoardElement): THREE.Curve<THREE.Vector3> {
  if (e.kind === 'wire') return wireArc;
  if (e.kind === 'lamp') return LAMP;
  if (e.kind === 'battery') return e.rev ? CELL_REV : CELL;
  return STRAIGHT;
}
const STRAIGHT = new THREE.LineCurve3(
  new THREE.Vector3(-EDGE / 2, LEAD_H, 0),
  new THREE.Vector3(EDGE / 2, LEAD_H, 0),
);

const PER_EDGE = 5;

/** A jumper's wire in scene coordinates, from terminal a to terminal b (its current runs a → b). */
const jumperCurves = new Map<string, THREE.CatmullRomCurve3>();
function jumperCurve(x: number, y: number, x2: number, y2: number): THREE.CatmullRomCurve3 {
  const key = `${x},${y},${x2},${y2}`;
  let c = jumperCurves.get(key);
  if (!c) {
    c = new THREE.CatmullRomCurve3(
      jumperPath(nodeAt(x, y, TOP + LEAD_H), nodeAt(x2, y2, TOP + LEAD_H)).map(
        (p) => new THREE.Vector3(...p),
      ),
    );
    jumperCurves.set(key, c);
  }
  return c;
}

/** Marble texture, drawn once per theme: soft clouds and thin veins. */
function useMarble(dark: boolean) {
  const tex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const px = 1024;
    const c = document.createElement('canvas');
    c.width = c.height = px;
    const g = c.getContext('2d');
    if (!g) return null;
    // A fixed seed: the same table every time.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    g.fillStyle = dark ? '#1c1b1a' : '#f1eee9';
    g.fillRect(0, 0, px, px);
    for (let i = 0; i < 60; i++) {
      const x = rnd() * px;
      const y = rnd() * px;
      const r = 60 + rnd() * 220;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const tone = dark ? '255,255,255' : '120,110,100';
      grad.addColorStop(0, `rgba(${tone},${dark ? 0.035 : 0.05})`);
      grad.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (let v = 0; v < 26; v++) {
      let x = rnd() * px;
      let y = rnd() * px;
      let a = rnd() * Math.PI * 2;
      g.strokeStyle = dark
        ? `rgba(235,228,215,${0.05 + rnd() * 0.12})`
        : `rgba(90,82,74,${0.05 + rnd() * 0.14})`;
      g.lineWidth = 0.6 + rnd() * 1.8;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 40; k++) {
        a += (rnd() - 0.5) * 0.6;
        x += Math.cos(a) * 14;
        y += Math.sin(a) * 14;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [dark]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}

/** Conditional charges: speed and direction from the model's current (see chargeSpeed). */
function Charges({
  state,
  run,
  speed,
  bright,
  skip,
}: {
  state: BoardState;
  run: BoardRun | null;
  speed: number;
  bright: boolean;
  /** A device taken apart: its inner path is not where its parts are. */
  skip: string | null;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const halo = useRef<THREE.InstancedMesh>(null);
  const phase = useRef(new Map<string, number>());
  const max = Math.max(1, state.elements.length * PER_EDGE);
  const tmp = useMemo(() => new THREE.Object3D(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    const m = mesh.current;
    if (!m) return;
    let n = 0;
    for (const e of state.elements) {
      // No charge crosses a capacitor's dielectric: they gather on its plates (seen in X-ray).
      if (e.id === skip || e.kind === 'capacitor') continue;
      const I = run && !state.burnt.includes(e.id) ? (run.I[e.id] ?? 0) : 0;
      const v = chargeSpeed(I);
      if (v === 0) continue;
      // The model's current runs a → b (inside a cell: from «−» to «+»).
      const ph = (phase.current.get(e.id) ?? Math.random()) + v * speed * Math.min(dt, 0.1);
      phase.current.set(e.id, ph);
      const jumper = isJumper(e) ? jumperCurve(e.x, e.y, e.x2, e.y2) : null;
      if (jumper && nodeA(e) === nodeB(e)) continue;
      const curve = jumper ?? pathOf(e);
      const { at, turn } = jumper ? { at: [0, 0, 0] as V3, turn: 0 } : edgeFrame(e);
      for (let k = 0; k < PER_EDGE; k++) {
        const s = (((ph + k / PER_EDGE) % 1) + 1) % 1;
        if (curve instanceof THREE.CurvePath || jumper) curve.getPointAt(s, p);
        else curve.getPoint(s, p);
        p.applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
        tmp.position.set(at[0] + p.x, at[1] + p.y, at[2] + p.z);
        tmp.updateMatrix();
        m.setMatrixAt(n, tmp.matrix);
        halo.current?.setMatrixAt(n, tmp.matrix);
        n++;
      }
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (halo.current) {
      halo.current.count = n;
      halo.current.instanceMatrix.needsUpdate = true;
    }
  });
  return (
    <>
      <instancedMesh key={max} ref={mesh} args={[undefined, undefined, max]} frustumCulled={false}>
        <sphereGeometry args={[bright ? 0.055 : 0.045, 10, 8]} />
        <meshBasicMaterial color="#ffe2a3" toneMapped={false} />
      </instancedMesh>
      {/* Soft glow around each charge. */}
      <instancedMesh
        key={`h${max}`}
        ref={halo}
        args={[undefined, undefined, max]}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.08, 12, 8]} />
        <meshBasicMaterial
          color="#ffad3d"
          transparent
          opacity={0.22}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </instancedMesh>
    </>
  );
}

/** Finds board points under the pointer (dragging from the palette and moving parts). */
function Picker({ onReady }: { onReady: (p: BoardPicker | null) => void }) {
  const { camera, gl } = useThree();
  useEffect(() => {
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP);
    const hit = new THREE.Vector3();
    const ndc = new THREE.Vector2();
    onReady((cx, cy) => {
      const r = gl.domElement.getBoundingClientRect();
      if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray.ray.intersectPlane(plane, hit) ? [hit.x, hit.z] : null;
    });
    return () => onReady(null);
  }, [onReady, camera, gl]);
  return null;
}

/** Translucent marker of where a part will stand. */
function Ghost({ slot, color }: { slot: Slot; color: string }) {
  const { at, turn } = edgeFrame(slot);
  return (
    <group position={at} rotation={[0, turn, 0]}>
      <mesh position={[0, 0.35, 0]}>
        <boxGeometry args={[EDGE * 0.78, 0.5, 0.5]} />
        <meshBasicMaterial color={color} transparent opacity={0.28} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Element3D({
  e,
  run,
  burnt,
  selected,
  xray,
  exploded,
  speed,
  high,
  caption,
  partName,
  burntText,
  needle,
  onDown,
  passive,
  capRef,
}: {
  e: BoardElement;
  run: BoardRun | null;
  burnt: boolean;
  selected: boolean;
  xray: boolean;
  exploded: boolean;
  speed: number;
  high: boolean;
  caption: string;
  partName: (k: PartKey) => string;
  burntText: string;
  needle: number | null;
  onDown: (ev: ThreeEvent<PointerEvent>) => void;
  /** Taps go through the part (to the terminals while a jumper is drawn). */
  passive?: boolean;
  /** Voltage of a full capacitor picture, V (the strongest source). */
  capRef: number;
}) {
  const tk = useTokens();
  const { at, turn } = edgeFrame(e);
  // Slow motion slows the taking apart too; paused it stays as it is.
  const explode = useEased(exploded ? 1 : 0, 3 * Math.max(speed, 0.05));
  const glow =
    e.kind === 'wire'
      ? Math.min(1, Math.abs(run && !burnt ? (run.I[e.id] ?? 0) : 0) / 0.5)
      : e.kind === 'capacitor'
        ? Math.min(1, Math.abs(e.uc ?? 0) / capRef)
        : glowOf(e, run, burnt);
  const tall =
    e.kind === 'lamp'
      ? 1.95
      : e.kind === 'battery'
        ? 1.6
        : e.kind === 'capacitor'
          ? 1.1
          : // Low parts keep their captions low, clear of the row behind them.
            e.kind === 'resistor'
            ? 0.75
            : 1;
  return (
    <group>
      <group
        position={at}
        rotation={[0, turn, 0]}
        onPointerDown={passive ? undefined : onDown}
        onClick={passive ? undefined : (ev) => ev.stopPropagation()}
        onPointerOver={passive ? undefined : () => (document.body.style.cursor = 'pointer')}
        onPointerOut={passive ? undefined : () => (document.body.style.cursor = '')}
      >
        {/* Hit box: the whole edge (thin wires are hard to tap). */}
        <mesh position={[0, 0.4, 0]}>
          <boxGeometry args={[EDGE * 0.8, 0.9, 0.7]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        {selected ? (
          // Accent frame on the table around the selected part.
          <group position={[0, 0.006, 0]}>
            {(
              [
                [0, 0.42, EDGE * 0.9, 0.03],
                [0, -0.42, EDGE * 0.9, 0.03],
                [EDGE * 0.45, 0, 0.03, 0.87],
                [-EDGE * 0.45, 0, 0.03, 0.87],
              ] as const
            ).map(([x, z, w, d], i) => (
              <mesh key={i} position={[x, 0, z]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[w, d]} />
                <meshBasicMaterial color={tk.accent} toneMapped={false} />
              </mesh>
            ))}
          </group>
        ) : null}
        <Part
          e={e}
          turn={turn}
          xray={xray}
          explode={EXPLODABLE.has(e.kind) ? explode : 0}
          glow={glow}
          burnt={burnt}
          needle={needle}
          high={high}
          label={(k, p) => <Label3D key={k} position={toWorld(e, p)} text={partName(k)} />}
        />
      </group>
      {caption && explode < 0.3 ? (
        <Label3D
          position={[at[0], at[1] + tall, at[2]]}
          text={burnt ? burntText : caption}
          className={burnt ? 'text-danger' : selected ? 'text-accent' : undefined}
        />
      ) : null}
    </group>
  );
}

/**
 * A jumper: a flexible insulated lead with copper lugs, clamped under two terminal posts anywhere
 * on the board (like the connecting leads of a school kit).
 */
function Jumper3D({
  e,
  run,
  selected,
  xray,
  caption,
  onDown,
}: {
  e: BoardElement & { x2: number; y2: number };
  run: BoardRun | null;
  selected: boolean;
  xray: boolean;
  caption: string;
  onDown?: (ev: ThreeEvent<PointerEvent>) => void;
}) {
  const tk = useTokens();
  const curve = jumperCurve(e.x, e.y, e.x2, e.y2);
  const [geo, hit] = useMemo(
    () => [
      new THREE.TubeGeometry(curve, 72, 0.045, 12, false),
      new THREE.TubeGeometry(curve, 24, 0.17, 6, false),
    ],
    [curve],
  );
  useEffect(
    () => () => {
      geo.dispose();
      hit.dispose();
    },
    [geo, hit],
  );
  if (nodeA(e) === nodeB(e)) return null;
  const ends = [curve.getPointAt(0), curve.getPointAt(1)];
  const top = curve.getPointAt(0.5);
  const glow = Math.min(1, Math.abs(run?.I[e.id] ?? 0) / 0.5);
  return (
    <group>
      <group
        onPointerDown={onDown}
        onClick={onDown ? (ev) => ev.stopPropagation() : undefined}
        onPointerOver={onDown ? () => (document.body.style.cursor = 'pointer') : undefined}
        onPointerOut={onDown ? () => (document.body.style.cursor = '') : undefined}
      >
        <mesh geometry={hit}>
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        <mesh geometry={geo} castShadow>
          {/* Red PVC insulation; in X-ray the copper core shows through. */}
          <meshStandardMaterial
            color={selected ? tk.accent : '#b3322a'}
            roughness={0.42}
            metalness={0.05}
            emissive="#ff9a3c"
            emissiveIntensity={glow * 0.2}
            transparent={xray}
            opacity={xray ? 0.35 : 1}
          />
        </mesh>
        {xray ? (
          <mesh>
            <tubeGeometry args={[curve, 72, 0.018, 8, false]} />
            <meshStandardMaterial color="#d4904f" metalness={0.95} roughness={0.2} />
          </mesh>
        ) : null}
        {ends.map((p, i) => (
          // Spade lug under the post's cap.
          <mesh key={i} position={[p.x, p.y, p.z]} castShadow>
            <cylinderGeometry args={[0.075, 0.06, 0.12, 16]} />
            <meshStandardMaterial color="#d4904f" metalness={0.95} roughness={0.25} />
          </mesh>
        ))}
      </group>
      {caption ? (
        <Label3D
          position={[top.x, top.y + 0.35, top.z]}
          text={caption}
          className={selected ? 'text-accent' : undefined}
        />
      ) : null}
    </group>
  );
}

/** 3D world of the circuit studio: the board with terminal posts and the apparatus on it. */
export default function BoardScene3D(props: BoardSceneProps) {
  const { cameraRef, onPicker } = props;
  const pick = useRef<BoardPicker | null>(null);
  const onReady = useCallback(
    (p: BoardPicker | null) => {
      pick.current = p;
      onPicker(p);
    },
    [onPicker],
  );
  return (
    <GameScene3D
      quality={props.quality}
      onFps={props.onFps}
      onContextLost={props.onContextLost}
      label={props.label}
      resetLabel={props.resetLabel}
      camera={props.frame.camera}
      target={props.frame.target}
      fitWidth={props.frame.width}
      gridSize={14}
      shadowExtent={8}
      look="studio"
      cameraRef={cameraRef}
      resetButton={false}
      height={props.height}
    >
      <Picker onReady={onReady} />
      <World {...props} pickRef={pick} />
    </GameScene3D>
  );
}

function World({
  state,
  run,
  selected,
  tool,
  jumperFrom = null,
  onNode,
  onPress,
  xray,
  charges,
  speed,
  explodeId,
  ghost,
  caption,
  partName,
  burntText,
  needle,
  onSelect,
  onPlace,
  onMove,
  cameraRef,
  pickRef,
  quality,
  fixed,
}: BoardSceneProps & { pickRef: RefObject<BoardPicker | null> }) {
  const tk = useTokens();
  const [hover, setHover] = useState<Slot | null>(null);
  const [moveTo, setMoveTo] = useState<Slot | null>(null);
  const [hoverNode, setHoverNode] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const free = useMemo(() => freeSlots(state), [state]);
  const used = new Set<string>();
  for (const e of state.elements) {
    used.add(nodeA(e));
    used.add(nodeB(e));
  }

  // Moving a part: drag it to another free edge; the orbit waits meanwhile.
  const stateRef = useRef(state);
  const moveRef = useRef(moveTo);
  useEffect(() => {
    stateRef.current = state;
    moveRef.current = moveTo;
  });
  useEffect(() => {
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 8) return;
      d.moved = true;
      const pt = pickRef.current?.(ev.clientX, ev.clientY);
      setMoveTo(pt ? nearestSlot(pt[0], pt[1], freeSlots(stateRef.current, d.id)) : null);
    };
    const up = () => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      cameraRef.current?.lock?.(false);
      if (d.moved && moveRef.current) onMove(d.id, moveRef.current);
      setMoveTo(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [cameraRef, pickRef, onMove]);

  const wiring = tool === 'jumper' && !!onNode && !fixed;
  const capRef = Math.max(
    1,
    ...state.elements.filter((e) => e.kind === 'battery').map((e) => Math.abs(e.emf ?? 4.5)),
  );
  const placing = tool !== 'select' && tool !== 'jumper';
  const marble = useMarble(tk.dark);

  return (
    <group>
      {/* Marble table top (the owner's reference: dark marble, white marble in the light theme). */}
      <RoundedBox3D
        size={[BOARD_W + 2.4, TOP, BOARD_D + 2.4]}
        radius={0.1}
        position={[0, TOP / 2, 0]}
        color={tk.dark ? '#262422' : '#ece8e2'}
        roughness={0.28}
        metalness={0.05}
        map={marble}
        shadows={quality === 'high'}
      />
      {/* Free edges are marked only while a part is being placed. */}
      {placing
        ? free.map((s) => {
            const { at, turn } = edgeFrame(s);
            return (
              <mesh
                key={slotKey(s)}
                position={[at[0], TOP + 0.004, at[2]]}
                rotation={[-Math.PI / 2, 0, -turn]}
              >
                <planeGeometry args={[EDGE - 0.4, 0.06]} />
                <meshBasicMaterial color={tk.accent} transparent opacity={0.6} depthWrite={false} />
              </mesh>
            );
          })
        : null}
      {/* Catches taps on the board: place a part or clear the selection. */}
      <mesh
        position={[0, TOP + 0.01, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onPointerMove={(ev) => {
          if (wiring) setHoverNode(nearestNode(ev.point.x, ev.point.z));
          if (!placing) return;
          setHover(nearestSlot(ev.point.x, ev.point.z, free));
        }}
        onPointerOut={() => {
          setHover(null);
          setHoverNode(null);
        }}
        onClick={(ev) => {
          if (ev.delta > 6) return; // that was turning the view
          if (wiring) {
            const n = nearestNode(ev.point.x, ev.point.z);
            if (n) onNode!(n.x, n.y);
          } else if (placing) {
            const s = nearestSlot(ev.point.x, ev.point.z, free);
            if (s) onPlace(s);
          } else onSelect(null);
        }}
      >
        <planeGeometry args={[BOARD_W, BOARD_D]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {Array.from({ length: BOARD_GX * BOARD_GY }, (_, i) => {
        const x = i % BOARD_GX;
        const y = Math.floor(i / BOARD_GX);
        return <Post key={i} at={nodeAt(x, y)} used={used.has(`${x},${y}`)} />;
      })}
      {wiring
        ? // Every terminal is a target: a tall invisible column, easy to hit from any side.
          Array.from({ length: BOARD_GX * BOARD_GY }, (_, i) => {
            const x = i % BOARD_GX;
            const y = Math.floor(i / BOARD_GX);
            const at = nodeAt(x, y);
            const from = jumperFrom?.x === x && jumperFrom.y === y;
            const over = hoverNode?.x === x && hoverNode.y === y;
            return (
              <group key={`n${i}`} position={at}>
                <mesh
                  position={[0, 0.45, 0]}
                  onPointerOver={(ev) => {
                    ev.stopPropagation();
                    setHoverNode({ x, y });
                    document.body.style.cursor = 'pointer';
                  }}
                  onPointerOut={() => (document.body.style.cursor = '')}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    if (ev.delta > 6) return;
                    onNode!(x, y);
                  }}
                >
                  <cylinderGeometry args={[0.32, 0.32, 0.9, 12]} />
                  <meshBasicMaterial transparent opacity={0} depthWrite={false} />
                </mesh>
                <mesh position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.2, from || over ? 0.3 : 0.25, 32]} />
                  <meshBasicMaterial
                    color={tk.accent}
                    transparent
                    opacity={from ? 0.95 : over ? 0.8 : 0.45}
                    depthWrite={false}
                    toneMapped={false}
                  />
                </mesh>
              </group>
            );
          })
        : null}
      {wiring &&
      jumperFrom &&
      hoverNode &&
      !(hoverNode.x === jumperFrom.x && hoverNode.y === jumperFrom.y) ? (
        <mesh>
          <tubeGeometry
            args={[
              jumperCurve(jumperFrom.x, jumperFrom.y, hoverNode.x, hoverNode.y),
              48,
              0.045,
              8,
              false,
            ]}
          />
          <meshBasicMaterial color={tk.accent} transparent opacity={0.45} depthWrite={false} />
        </mesh>
      ) : null}
      {state.elements.filter(isJumper).map((e) => (
        <Jumper3D
          key={e.id}
          e={e}
          run={run}
          selected={e.id === selected}
          xray={xray}
          caption={caption(e)}
          onDown={
            fixed || wiring
              ? undefined
              : (ev) => {
                  ev.stopPropagation();
                  onSelect(e.id);
                }
          }
        />
      ))}
      {state.elements
        .filter((e) => !isJumper(e))
        .map((e) => {
          const burnt = state.burnt.includes(e.id);
          return (
            <Element3D
              key={e.id}
              e={e}
              run={run}
              burnt={burnt}
              selected={e.id === selected}
              xray={xray}
              exploded={e.id === explodeId}
              speed={speed}
              high={quality === 'high'}
              caption={caption(e)}
              partName={partName}
              burntText={burntText}
              needle={needle(e)}
              passive={wiring}
              capRef={capRef}
              onDown={(ev) => {
                if (fixed || wiring) return;
                ev.stopPropagation();
                if (e.kind === 'button' && onPress) {
                  // Held on the board: pressed until the pointer is let go.
                  onPress(e.id, true);
                  const up = () => {
                    onPress(e.id, false);
                    window.removeEventListener('pointerup', up);
                    window.removeEventListener('pointercancel', up);
                  };
                  window.addEventListener('pointerup', up);
                  window.addEventListener('pointercancel', up);
                }
                onSelect(e.id);
                drag.current = { id: e.id, x: ev.clientX, y: ev.clientY, moved: false };
                cameraRef.current?.lock?.(true);
              }}
            />
          );
        })}
      {charges ? (
        <Charges state={state} run={run} speed={speed} bright={xray} skip={explodeId} />
      ) : null}
      {placing && hover ? <Ghost slot={hover} color={tk.accent} /> : null}
      {ghost ? <Ghost slot={ghost.slot} color={tk.accent} /> : null}
      {moveTo ? <Ghost slot={moveTo} color={tk.info} /> : null}
    </group>
  );
}
