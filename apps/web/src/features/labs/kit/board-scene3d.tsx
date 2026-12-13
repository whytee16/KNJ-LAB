'use client';

import {
  BOARD_GX,
  BOARD_GY,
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
  nearestSlot,
  nodeAt,
  slotKey,
  TOP,
  type Slot,
  type V3,
} from './board-geometry';
import { EXPLODABLE, LEAD_H, Part, Post, useEased, wireArc, type PartKey } from './board-parts3d';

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
  tool: 'select' | BoardKind;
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
  /** Receives the board picker (for dragging parts in from the palette). */
  onPicker: (p: BoardPicker | null) => void;
}

const BOARD_W = (BOARD_GX - 1) * EDGE + 1.6;
const BOARD_D = (BOARD_GY - 1) * EDGE + 1.6;

/** Local point of an edge frame → scene point. */
function toWorld(s: Slot, p: V3): V3 {
  const { at, turn } = edgeFrame(s);
  const v = new THREE.Vector3(...p).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
  return [at[0] + v.x, at[1] + v.y, at[2] + v.z];
}

/** Path of the conditional charges through a device (local frame, a → b). */
const PATHS: Partial<Record<BoardKind, THREE.Curve<THREE.Vector3>>> = (() => {
  const H = EDGE / 2;
  const poly = (pts: V3[]) => {
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < pts.length; i++)
      path.add(
        new THREE.LineCurve3(new THREE.Vector3(...pts[i - 1]!), new THREE.Vector3(...pts[i]!)),
      );
    return path;
  };
  return {
    wire: wireArc,
    // Through the support wires and the filament.
    lamp: poly([
      [-H, LEAD_H, 0],
      [-0.11, LEAD_H, 0],
      [-0.11, 0.88, 0],
      [0.11, 0.88, 0],
      [0.11, LEAD_H, 0],
      [H, LEAD_H, 0],
    ]),
    battery: poly([
      [-H, LEAD_H, 0],
      [-0.72, LEAD_H, 0],
      [-0.66, 0.38, 0],
      [0.66, 0.38, 0],
      [0.72, LEAD_H, 0],
      [H, LEAD_H, 0],
    ]),
  };
})();
const STRAIGHT = new THREE.LineCurve3(
  new THREE.Vector3(-EDGE / 2, LEAD_H, 0),
  new THREE.Vector3(EDGE / 2, LEAD_H, 0),
);

const PER_EDGE = 5;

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
  const phase = useRef(new Map<string, number>());
  const max = Math.max(1, state.elements.length * PER_EDGE);
  const tmp = useMemo(() => new THREE.Object3D(), []);
  const p = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, dt) => {
    const m = mesh.current;
    if (!m) return;
    let n = 0;
    for (const e of state.elements) {
      if (e.id === skip) continue;
      const I = run && !state.burnt.includes(e.id) ? (run.I[e.id] ?? 0) : 0;
      const v = chargeSpeed(I);
      if (v === 0) continue;
      // The model's current runs a → b (inside a cell: from «−» to «+»).
      const ph = (phase.current.get(e.id) ?? Math.random()) + v * speed * Math.min(dt, 0.1);
      phase.current.set(e.id, ph);
      const curve = PATHS[e.kind] ?? STRAIGHT;
      const { at, turn } = edgeFrame(e);
      for (let k = 0; k < PER_EDGE; k++) {
        const s = (((ph + k / PER_EDGE) % 1) + 1) % 1;
        if (curve instanceof THREE.CurvePath) curve.getPointAt(s, p);
        else curve.getPoint(s, p);
        p.applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
        tmp.position.set(at[0] + p.x, at[1] + p.y, at[2] + p.z);
        tmp.updateMatrix();
        m.setMatrixAt(n++, tmp.matrix);
      }
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh key={max} ref={mesh} args={[undefined, undefined, max]} frustumCulled={false}>
      <sphereGeometry args={[bright ? 0.07 : 0.055, 10, 8]} />
      <meshBasicMaterial color="#ffc24d" toneMapped={false} />
    </instancedMesh>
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
}) {
  const tk = useTokens();
  const { at, turn } = edgeFrame(e);
  // Slow motion slows the taking apart too; paused it stays as it is.
  const explode = useEased(exploded ? 1 : 0, 3 * Math.max(speed, 0.05));
  const glow = glowOf(e, run, burnt);
  const tall = e.kind === 'lamp' ? 1.45 : e.kind === 'capacitor' ? 1.1 : 1;
  return (
    <group>
      <group
        position={at}
        rotation={[0, turn, 0]}
        onPointerDown={onDown}
        onClick={(ev) => ev.stopPropagation()}
        onPointerOver={() => (document.body.style.cursor = 'pointer')}
        onPointerOut={() => (document.body.style.cursor = '')}
      >
        {/* Hit box: the whole edge (thin wires are hard to tap). */}
        <mesh position={[0, 0.4, 0]}>
          <boxGeometry args={[EDGE * 0.8, 0.9, 0.7]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        {selected ? (
          <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[EDGE * 0.86, 0.78]} />
            <meshBasicMaterial color={tk.accent} transparent opacity={0.2} depthWrite={false} />
          </mesh>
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
      camera={[-0.5, 6.4, 8.4]}
      target={[-0.5, 0.3, -0.4]}
      fitWidth={BOARD_W * 0.92}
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
}: BoardSceneProps & { pickRef: RefObject<BoardPicker | null> }) {
  const tk = useTokens();
  const [hover, setHover] = useState<Slot | null>(null);
  const [moveTo, setMoveTo] = useState<Slot | null>(null);
  const drag = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const free = useMemo(() => freeSlots(state), [state]);
  const used = new Set<string>();
  for (const e of state.elements) {
    used.add(`${e.x},${e.y}`);
    used.add(e.dir === 'h' ? `${e.x + 1},${e.y}` : `${e.x},${e.y + 1}`);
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

  const placing = tool !== 'select';
  const plate = tk.dark ? '#232826' : '#bfb29c';
  const groove = tk.dark ? '#3a423e' : '#a6987f';

  return (
    <group>
      {/* Board plate. */}
      <RoundedBox3D
        size={[BOARD_W, TOP, BOARD_D]}
        radius={0.12}
        position={[0, TOP / 2, 0]}
        color={plate}
        roughness={0.7}
        shadows={quality === 'high'}
      />
      {/* Grooves of the free edges; dashed in accent while a part is being placed. */}
      {free.map((s) => {
        const { at, turn } = edgeFrame(s);
        return (
          <mesh
            key={slotKey(s)}
            position={[at[0], TOP + 0.004, at[2]]}
            rotation={[-Math.PI / 2, 0, -turn]}
          >
            <planeGeometry args={[EDGE - 0.4, placing ? 0.07 : 0.035]} />
            <meshBasicMaterial
              color={placing ? tk.accent : groove}
              transparent
              opacity={placing ? 0.55 : 0.9}
              depthWrite={false}
            />
          </mesh>
        );
      })}
      {/* Catches taps on the board: place a part or clear the selection. */}
      <mesh
        position={[0, TOP + 0.01, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onPointerMove={(ev) => {
          if (!placing) return;
          setHover(nearestSlot(ev.point.x, ev.point.z, free));
        }}
        onPointerOut={() => setHover(null)}
        onClick={(ev) => {
          if (ev.delta > 6) return; // that was turning the view
          if (placing) {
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
      {state.elements.map((e) => {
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
            onDown={(ev) => {
              ev.stopPropagation();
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
