'use client';

import { BOARD_AMMETER, BOARD_VOLTMETER, type BoardElement } from '@knj/physics';
import { RoundedBox3D, THREE, useFrame, useTokens } from '@knj/ui/game3d';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { bandColor, EDGE, LED_COLOR, resistorBands, type V3 } from './board-geometry';

/**
 * 3D apparatus of the circuit studio, modelled on the owner's reference (13.12.2026): chrome
 * binding posts, bare copper wires, an upright cell with a gold «+» half, a pear-shaped lamp
 * on a chrome socket, a ceramic resistor with its colour code, a knife switch on a steel base.
 * Each part is drawn in its edge's frame: local x runs from node a (−EDGE/2) to node b
 * (+EDGE/2), y up from the table. `xray` makes the shells see-through, `explode` (0…1) takes
 * the device apart. Drawing only: brightness and readings come from the board model.
 */

const HALF = EDGE / 2;
/** Height of the leads above the table, where they enter the binding posts. */
export const LEAD_H = 0.34;

const CHROME = '#d9d6d0';
const STEEL = '#a9a7a3';
const BRASS = '#c9a45a';
const GOLD = '#c99a3c';
const COPPER = '#d4904f';
const PLASTIC = '#1f1e1d';
const PORCELAIN = '#ebe5da';
const CERAMIC = '#dcc6a0';

/** Part names shown in the exploded view (keys of labs.kit.board.parts). */
export type PartKey =
  | 'bulb'
  | 'filament'
  | 'supports'
  | 'base'
  | 'contact'
  | 'can'
  | 'paste'
  | 'rod'
  | 'cap'
  | 'coat'
  | 'ceramic'
  | 'film'
  | 'leads'
  | 'blade'
  | 'jaws'
  | 'plinth'
  | 'case'
  | 'scale'
  | 'needle'
  | 'magnet'
  | 'coil'
  | 'spring'
  | 'shunt'
  | 'addR';

export const EXPLODABLE = new Set([
  'lamp',
  'battery',
  'resistor',
  'switch',
  'ammeter',
  'voltmeter',
]);

export interface PartProps {
  e: BoardElement;
  xray: boolean;
  /** 0 assembled … 1 taken apart. */
  explode: number;
  /** Lamp / heater brightness 0…1 from the model; for a wire, its current 0…1. */
  glow: number;
  burnt: boolean;
  /** Meter needle 0…1 of the scale (from the model reading), null when off. */
  needle: number | null;
  high: boolean;
  /** Names a part in the exploded view at a local point. */
  label: (key: PartKey, at: V3) => ReactNode;
}

const chrome = (props: { xray?: boolean } = {}) => (
  <meshStandardMaterial
    color={CHROME}
    metalness={1}
    roughness={0.16}
    transparent={props.xray}
    opacity={props.xray ? 0.14 : 1}
    depthWrite={!props.xray}
  />
);

/** Material of an outer shell: see-through in the X-ray mode. */
function Shell({
  color,
  xray,
  metal = 0,
  rough = 0.5,
  map,
}: {
  color: string;
  xray: boolean;
  metal?: number;
  rough?: number;
  map?: THREE.Texture | null;
}) {
  return (
    <meshStandardMaterial
      color={map ? '#ffffff' : color}
      map={map ?? null}
      metalness={metal}
      roughness={rough}
      transparent
      opacity={xray ? 0.14 : 1}
      depthWrite={!xray}
    />
  );
}

/** Cylinder along local x. */
function Rod({
  from,
  to,
  r,
  y = LEAD_H,
  z = 0,
  children,
  seg = 20,
}: {
  from: number;
  to: number;
  r: number;
  y?: number;
  z?: number;
  children: ReactNode;
  seg?: number;
}) {
  return (
    <mesh position={[(from + to) / 2, y, z]} rotation={[0, 0, Math.PI / 2]} castShadow>
      <cylinderGeometry args={[r, r, Math.abs(to - from), seg]} />
      {children}
    </mesh>
  );
}

/** Bare copper lead along a smooth path (local points). */
function Lead({ pts, r = 0.026, glow = 0 }: { pts: V3[]; r?: number; glow?: number }) {
  const key = pts.flat().join(',');
  const geo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(
      pts.map((p) => new THREE.Vector3(...p)),
      false,
      'centripetal',
    );
    return new THREE.TubeGeometry(curve, Math.max(12, pts.length * 10), r, 8, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, r]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo} castShadow>
      <meshStandardMaterial
        color={COPPER}
        metalness={0.95}
        roughness={0.22}
        emissive="#ff9a3c"
        emissiveIntensity={glow * 0.35}
      />
    </mesh>
  );
}

/** Straight lead from a binding post to the body of a device. */
const straight = (from: number, to: number, y = LEAD_H): V3[] => [
  [from, y, 0],
  [(from + to) / 2, y, 0],
  [to, y, 0],
];

/** Helix along local x (filament, resistive film, rheostat winding). */
class Helix extends THREE.Curve<THREE.Vector3> {
  constructor(
    private len: number,
    private radius: number,
    private turns: number,
  ) {
    super();
  }
  override getPoint(t: number, target = new THREE.Vector3()) {
    const a = t * this.turns * Math.PI * 2;
    return target.set((t - 0.5) * this.len, Math.sin(a) * this.radius, Math.cos(a) * this.radius);
  }
}

function Coil({
  len,
  radius,
  turns,
  tube,
  position,
  children,
  from = 0,
  to = 1,
}: {
  len: number;
  radius: number;
  turns: number;
  tube: number;
  position: V3;
  children: ReactNode;
  /** Part of the coil (a broken filament is two pieces). */
  from?: number;
  to?: number;
}) {
  const geo = useMemo(() => {
    const curve = new Helix(len, radius, turns);
    const pts = curve.getPoints(Math.max(24, turns * 14)).filter((_, i, all) => {
      const t = i / (all.length - 1);
      return t >= from && t <= to;
    });
    return new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(pts),
      Math.max(24, turns * 14),
      tube,
      6,
      false,
    );
  }, [len, radius, turns, tube, from, to]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo} position={position}>
      {children}
    </mesh>
  );
}

/** Lathe (body of revolution) from a profile of [radius, height] points. */
function useLathe(profile: [number, number][], seg = 48) {
  const key = profile.flat().join(',');
  const geo = useMemo(
    () =>
      new THREE.LatheGeometry(
        profile.map(([r, y]) => new THREE.Vector2(r, y)),
        seg,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, seg],
  );
  useEffect(() => () => geo.dispose(), [geo]);
  return geo;
}

/** Eases a value towards a target in the frame loop (assembling, the switch blade). */
export function useEased(target: number, rate: number): number {
  const [v, setV] = useState(target);
  const cur = useRef(target);
  useFrame((_, dt) => {
    const d = target - cur.current;
    if (Math.abs(d) < 1e-3) {
      if (cur.current !== target) {
        cur.current = target;
        setV(target);
      }
      return;
    }
    cur.current += d * Math.min(1, dt * rate);
    setV(cur.current);
  });
  return v;
}

/** A canvas texture made once (labels and decals on the apparatus). */
function useDecal(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, key: string) {
  const tex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) return null;
    draw(g);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}

// ---------- lamp: chrome socket, pear-shaped glass bulb, tungsten coil

const BULB: [number, number][] = [
  [0.13, 0],
  [0.135, 0.06],
  [0.16, 0.16],
  [0.24, 0.3],
  [0.34, 0.45],
  [0.4, 0.6],
  [0.41, 0.72],
  [0.38, 0.86],
  [0.3, 0.98],
  [0.17, 1.05],
  [0.001, 1.08],
];
const SOCKET: [number, number][] = (() => {
  const p: [number, number][] = [[0.001, 0]];
  p.push([0.2, 0], [0.2, 0.04]);
  for (let i = 0; i < 6; i++) p.push([0.205, 0.07 + i * 0.05], [0.188, 0.095 + i * 0.05]);
  p.push([0.18, 0.38], [0.14, 0.42], [0.001, 0.42]);
  return p;
})();
/** Socket top, filament height. */
const SOCK_TOP = 0.5;
const FIL_Y = 1.02;

/** Where the charges go through a lamp (support wires and the coil). */
export const LAMP_PATH: V3[] = [
  [-HALF, LEAD_H, 0],
  [-0.3, LEAD_H, 0],
  [-0.1, SOCK_TOP, 0],
  [-0.11, FIL_Y, 0],
  [0.11, FIL_Y, 0],
  [0.1, SOCK_TOP, 0],
  [0.3, LEAD_H, 0],
  [HALF, LEAD_H, 0],
];

function Lamp({ xray, explode: x, glow, burnt, high, label }: PartProps) {
  const bulbGeo = useLathe(BULB, 56);
  const sockGeo = useLathe(SOCKET, 40);
  const lift = 0.3 * x;
  const glass = SOCK_TOP + lift + 1.1 * x;
  const fil = FIL_Y + lift + 0.75 * x;
  const sup = lift + 0.45 * x;
  const sock = lift + 0.15 * x;
  const hot = burnt ? 0 : glow;
  const filamentColor = new THREE.Color('#5d564f').lerp(new THREE.Color('#fff1d6'), hot);
  return (
    <group>
      <Lead pts={straight(-HALF, -0.27)} />
      <Lead pts={straight(0.27, HALF)} />
      {/* Round chrome plinth with two terminal knobs. */}
      <mesh position={[0, 0.04, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.33, 0.35, 0.08, 40]} />
        {chrome()}
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.27, LEAD_H, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.055, 0.055, 0.1, 16]} />
          {chrome()}
        </mesh>
      ))}
      {/* Bottom contact (inside the socket until taken apart). */}
      <mesh position={[0, 0.1, 0.6 * x]}>
        <cylinderGeometry args={[0.06, 0.07, 0.04, 16]} />
        <meshStandardMaterial color={BRASS} metalness={0.9} roughness={0.3} />
      </mesh>
      {/* Threaded chrome socket. */}
      <mesh geometry={sockGeo} position={[0, 0.08 + sock, 0]} castShadow>
        <Shell color={CHROME} xray={xray} metal={1} rough={0.18} />
      </mesh>
      {/* Support wires that carry the current up to the filament. */}
      {[-0.11, 0.11].map((sx) => (
        <mesh key={sx} position={[sx, (SOCK_TOP + FIL_Y) / 2 + sup, 0]}>
          <cylinderGeometry args={[0.009, 0.009, FIL_Y - SOCK_TOP, 6]} />
          <meshStandardMaterial color={CHROME} metalness={0.9} roughness={0.3} />
        </mesh>
      ))}
      {/* Glass stem under the filament. */}
      <mesh position={[0, SOCK_TOP + 0.18 + sup, 0]}>
        <cylinderGeometry args={[0.035, 0.06, 0.36, 12]} />
        <meshStandardMaterial color="#e8eef0" transparent opacity={0.35} roughness={0.05} />
      </mesh>
      {/* Filament: a tungsten coil, glowing with the power from the model. */}
      {[burnt ? [0, 0.42] : [0, 1], burnt ? [0.58, 1] : null]
        .filter((p): p is number[] => p !== null)
        .map(([a, b]) => (
          <Coil
            key={a}
            len={0.22}
            radius={0.028}
            turns={11}
            tube={0.008}
            position={[0, fil, 0]}
            from={a}
            to={b}
          >
            <meshStandardMaterial
              color={filamentColor}
              emissive="#ffb35c"
              emissiveIntensity={hot * 9}
              toneMapped={hot < 0.05}
            />
          </Coil>
        ))}
      {/* Pear-shaped glass bulb. */}
      <mesh geometry={bulbGeo} position={[0, glass, 0]}>
        {high ? (
          <meshPhysicalMaterial
            color="#ffffff"
            roughness={0.02}
            metalness={0}
            clearcoat={1}
            clearcoatRoughness={0.05}
            envMapIntensity={1.4}
            transparent
            opacity={xray ? 0.06 : 0.14 + 0.08 * hot}
            emissive="#ffb060"
            emissiveIntensity={hot * 0.25}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        ) : (
          <meshStandardMaterial
            color="#ffffff"
            roughness={0.05}
            metalness={0}
            transparent
            opacity={xray ? 0.06 : 0.14 + 0.08 * hot}
            emissive="#ffb060"
            emissiveIntensity={hot * 0.25}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        )}
      </mesh>
      {/* The light stays mounted (intensity 0 when off): adding or removing a light recompiles every
          material in the scene, which froze weak devices each time the switch moved. Only in high
          quality: on weak devices the glowing coil and halo carry the effect alone. */}
      {high ? (
        <pointLight
          position={[0, fil, 0.05]}
          color="#ffb469"
          intensity={hot * 7}
          distance={5}
          decay={1.8}
        />
      ) : null}
      {hot > 0.01 ? (
        <>
          <mesh position={[0, fil, 0]}>
            <sphereGeometry args={[0.16 + 0.06 * hot, 24, 16]} />
            <meshBasicMaterial
              color="#ffc070"
              transparent
              opacity={0.3 * hot * (1 - x)}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </mesh>
        </>
      ) : null}
      {x > 0.6 ? (
        <>
          {label('bulb', [0.55, glass + 0.85, 0])}
          {label('filament', [-0.8, fil + 0.05, 0])}
          {label('supports', [0.65, (SOCK_TOP + FIL_Y) / 2 + sup, 0])}
          {label('base', [-0.7, 0.3 + sock, 0])}
          {label('contact', [0.45, 0.1, 0.6])}
        </>
      ) : null}
    </group>
  );
}

// ---------- battery: an upright cell, gold «+» half, black «−» half

/** Where the charges go through a cell: in at «−» (bottom), up the rod, out at «+» (top). */
export function batteryPath(rev: boolean | undefined): V3[] {
  // «+» (the top) is at node a unless reversed.
  const top = rev ? 1 : -1;
  const p: V3[] = [
    [top * HALF, LEAD_H, 0],
    [top * 0.62, LEAD_H + 0.12, -0.3],
    [top * 0.2, CELL_TOP * 0.7, -0.42],
    [top * 0.05, CELL_TOP + 0.24, -0.2],
    [0, CELL_TOP + 0.08, 0],
    [0, 0.12, 0],
    [-top * 0.36, 0.12, 0],
    [-top * HALF, LEAD_H, 0],
  ];
  // Paths run a → b.
  return top < 0 ? p : p.reverse();
}
const CELL_R = 0.3;
const CELL_TOP = 1.2;

function Battery({ e, xray, explode: x, label, turn }: PartProps & { turn: number }) {
  const top = e.rev ? 1 : -1;
  const decal = useDecal(
    512,
    256,
    (g) => {
      const grad = g.createLinearGradient(0, 0, 512, 0);
      grad.addColorStop(0, '#8a6420');
      grad.addColorStop(0.35, '#e4bb62');
      grad.addColorStop(0.5, '#f3d488');
      grad.addColorStop(0.65, '#e4bb62');
      grad.addColorStop(1, '#8a6420');
      g.fillStyle = grad;
      g.fillRect(0, 0, 512, 256);
      g.fillStyle = '#1a1917';
      g.fillRect(256 - 46, 128 - 12, 92, 24);
      g.fillRect(256 - 12, 128 - 46, 24, 92);
    },
    'cell-gold',
  );
  const can = 1.35 * x;
  const paste = 0.7 * x;
  const upper = CELL_TOP - 0.06 - 0.55; // gold half from here to the top
  return (
    <group>
      <Lead
        pts={[
          [top * HALF, LEAD_H, 0],
          [top * 0.62, LEAD_H + 0.12, -0.3],
          [top * 0.2, CELL_TOP * 0.7, -0.42],
          [top * 0.05, CELL_TOP + 0.24, -0.2],
          [0, CELL_TOP + 0.08, 0],
        ]}
      />
      <Lead
        pts={[
          [-top * 0.36, 0.12, 0],
          [-top * 0.62, 0.2, 0],
          [-top * HALF, LEAD_H, 0],
        ]}
      />
      {/* Holder: a black ring with the «−» contact. */}
      <mesh position={[0, 0.05, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[CELL_R + 0.07, CELL_R + 0.09, 0.1, 40]} />
        <meshStandardMaterial color={PLASTIC} roughness={0.45} metalness={0.2} />
      </mesh>
      <mesh position={[-top * 0.36, 0.12, 0]}>
        <boxGeometry args={[0.16, 0.03, 0.12]} />
        {chrome()}
      </mesh>
      {/* Carbon rod: the «+» electrode in the middle. */}
      <mesh position={[0, (0.12 + CELL_TOP) / 2, 0]}>
        <cylinderGeometry args={[0.045, 0.045, CELL_TOP - 0.14, 12]} />
        <meshStandardMaterial color="#1d1c1b" roughness={0.6} />
      </mesh>
      {/* Paste of the electrolyte around the rod. */}
      <mesh position={[0, (0.14 + CELL_TOP - 0.08) / 2 + paste, 0]}>
        <cylinderGeometry args={[CELL_R - 0.06, CELL_R - 0.06, CELL_TOP - 0.24, 32]} />
        <meshStandardMaterial
          color="#6f5d3d"
          roughness={0.9}
          transparent
          opacity={xray ? 0.45 : 1}
        />
      </mesh>
      {/* Zinc can («−») with the label: black lower half, gold «+» half facing the viewer. */}
      <group position={[0, can, 0]} rotation={[0, -turn, 0]}>
        <mesh position={[0, (0.1 + upper) / 2, 0]} castShadow>
          <cylinderGeometry args={[CELL_R, CELL_R, upper - 0.1, 48]} />
          <Shell color="#161616" xray={xray} metal={0.6} rough={0.28} />
        </mesh>
        <mesh
          position={[0, (upper + CELL_TOP - 0.04) / 2, 0]}
          rotation={[0, Math.PI, 0]}
          castShadow
        >
          <cylinderGeometry args={[CELL_R, CELL_R, CELL_TOP - 0.04 - upper, 48]} />
          <Shell color={GOLD} xray={xray} metal={0.85} rough={0.22} map={decal} />
        </mesh>
        <mesh position={[0, CELL_TOP - 0.02, 0]}>
          <cylinderGeometry args={[CELL_R - 0.02, CELL_R, 0.04, 48]} />
          {chrome({ xray })}
        </mesh>
      </group>
      {/* «+» terminal on top of the rod. */}
      <mesh position={[0, CELL_TOP + 0.04 + 0.25 * x, 0]} castShadow>
        <cylinderGeometry args={[0.1, 0.11, 0.08, 24]} />
        {chrome()}
      </mesh>
      {x > 0.6 ? (
        <>
          {label('can', [0.6, can + 0.9, 0])}
          {label('paste', [-0.62, 0.75 + paste, 0])}
          {label('rod', [0.55, 0.35, 0.3])}
          {label('cap', [-0.45, CELL_TOP + 0.3 + 0.25 * x, 0])}
        </>
      ) : null}
    </group>
  );
}

// ---------- resistor: ceramic body with colour bands on copper leads

const RES: [number, number][] = [
  [0.001, -0.5],
  [0.12, -0.5],
  [0.165, -0.47],
  [0.178, -0.39],
  [0.162, -0.29],
  [0.145, -0.2],
  [0.142, 0],
  [0.145, 0.2],
  [0.162, 0.29],
  [0.178, 0.39],
  [0.165, 0.47],
  [0.12, 0.5],
  [0.001, 0.5],
];
const BAND_AT = [-0.2, -0.08, 0.04, 0.3];

function Resistor({ e, xray, explode: x, label }: PartProps) {
  const body = useLathe(RES, 40);
  const bands = resistorBands(e.R ?? 10);
  const coat = 0.8 * x;
  const radiusAt = (y: number) => (Math.abs(y) > 0.25 ? 0.18 : 0.148);
  return (
    <group>
      <Lead pts={straight(-HALF, -0.5 - 0.3 * x)} />
      <Lead pts={straight(0.5 + 0.3 * x, HALF)} />
      {/* Ceramic core and the resistive film wound on it. */}
      <Rod from={-0.42} to={0.42} r={0.09}>
        <meshStandardMaterial color={PORCELAIN} roughness={0.7} />
      </Rod>
      <Coil len={0.7} radius={0.098} turns={11} tube={0.013} position={[0, LEAD_H, 0]}>
        <meshStandardMaterial color="#3b2e25" roughness={0.6} />
      </Coil>
      {/* Metal caps with the leads. */}
      {[-1, 1].map((s) => (
        <Rod key={s} from={s * (0.4 + 0.3 * x)} to={s * (0.5 + 0.3 * x)} r={0.12}>
          <meshStandardMaterial color={STEEL} metalness={0.9} roughness={0.3} />
        </Rod>
      ))}
      {/* Lacquer coat with the colour code of R. */}
      <group position={[0, coat, 0]}>
        <mesh geometry={body} position={[0, LEAD_H, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <Shell color={CERAMIC} xray={xray} rough={0.42} />
        </mesh>
        {[...bands, 'gold' as const].map((b, i) => (
          <Rod
            key={i}
            from={BAND_AT[i]! - 0.035}
            to={BAND_AT[i]! + 0.035}
            r={radiusAt(BAND_AT[i]!) + 0.004}
          >
            <Shell color={bandColor(b)} xray={xray} rough={0.35} metal={b === 'gold' ? 0.7 : 0} />
          </Rod>
        ))}
      </group>
      {x > 0.6 ? (
        <>
          {label('coat', [0, LEAD_H + coat + 0.3, 0])}
          {label('ceramic', [-0.15, LEAD_H - 0.25, 0.35])}
          {label('film', [0.2, LEAD_H + 0.25, 0.25])}
          {label('leads', [0.95, LEAD_H + 0.25, 0])}
        </>
      ) : null}
    </group>
  );
}

// ---------- knife switch on a steel base

function Switch({ e, xray, explode: x, label }: PartProps) {
  const angle = useEased(e.closed === false ? 0.9 : 0, 8);
  const up = 0.6 * x;
  const posts = 0.28 * x;
  return (
    <group>
      <Lead pts={straight(-HALF, -0.42)} />
      <Lead pts={straight(0.42, HALF)} />
      <RoundedBox3D
        size={[1.2, 0.07, 0.56]}
        radius={0.03}
        position={[0, 0.035, 0]}
        color={STEEL}
        metalness={0.85}
        roughness={0.32}
        shadows
      />
      {[
        [-0.5, -0.2],
        [-0.5, 0.2],
        [0.5, -0.2],
        [0.5, 0.2],
      ].map(([sx, sz]) => (
        <mesh key={`${sx},${sz}`} position={[sx!, 0.08, sz!]}>
          <cylinderGeometry args={[0.035, 0.035, 0.02, 12]} />
          {chrome()}
        </mesh>
      ))}
      {/* Fixed contacts: the hinge block and the jaws. */}
      <RoundedBox3D
        size={[0.14, 0.3, 0.2]}
        radius={0.025}
        position={[-0.42, 0.22 + posts, 0]}
        color={CHROME}
        metalness={1}
        roughness={0.18}
        shadows
      />
      {[-0.055, 0.055].map((jz) => (
        <RoundedBox3D
          key={jz}
          size={[0.12, 0.3, 0.03]}
          radius={0.01}
          position={[0.42, 0.22 + posts, jz]}
          color={CHROME}
          metalness={1}
          roughness={0.18}
          shadows
        />
      ))}
      {/* Blade on the hinge; the black handle at its free end. */}
      <group position={[-0.42, LEAD_H + 0.02 + up, 0]} rotation={[0, 0, angle]}>
        <mesh position={[0.44, 0, 0]} castShadow>
          <boxGeometry args={[0.88, 0.035, 0.07]} />
          <Shell color={CHROME} xray={xray} metal={1} rough={0.15} />
        </mesh>
        <mesh position={[0.9, 0.1, 0]} castShadow>
          <cylinderGeometry args={[0.025, 0.03, 0.16, 12]} />
          <meshStandardMaterial color={PLASTIC} roughness={0.4} />
        </mesh>
        <mesh position={[0.9, 0.2, 0]} castShadow>
          <sphereGeometry args={[0.07, 20, 14]} />
          <meshStandardMaterial color={PLASTIC} roughness={0.3} />
        </mesh>
      </group>
      {x > 0.6 ? (
        <>
          {label('blade', [0, LEAD_H + up + 0.35, 0])}
          {label('jaws', [0.7, 0.45 + posts, 0.25])}
          {label('plinth', [0, 0.05, 0.5])}
        </>
      ) : null}
    </group>
  );
}

// ---------- wires

const WIRE_COLOR: Record<string, string> = {
  ideal: COPPER,
  copper: COPPER,
  aluminium: '#c9ccd1',
  nickelin: '#9aa0a6',
  nichrome: '#8a8f94',
};

/** Arc of a wire between two posts (also the path of its charges). */
export const wireArc = new THREE.QuadraticBezierCurve3(
  new THREE.Vector3(-HALF, LEAD_H, 0),
  new THREE.Vector3(0, LEAD_H + 0.12, 0),
  new THREE.Vector3(HALF, LEAD_H, 0),
);

function Wire({ e, xray, glow }: PartProps) {
  const m = e.material ?? 'ideal';
  const geo = useMemo(
    () => new THREE.TubeGeometry(wireArc, 32, m === 'ideal' ? 0.032 : 0.022, 10, false),
    [m],
  );
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo} castShadow>
      <meshStandardMaterial
        color={WIRE_COLOR[m] ?? COPPER}
        metalness={0.95}
        roughness={0.2}
        emissive="#ff9a3c"
        emissiveIntensity={glow * 0.35}
        transparent={xray}
        opacity={xray ? 0.55 : 1}
      />
    </mesh>
  );
}

/** Dial face of a school meter: the scale of its range, numbered, and the letter. */
function useDial(letter: string, max: number) {
  const tex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#f4efe6';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#1c1a17';
    g.fillStyle = '#1c1a17';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(128, 190, 120, -Math.PI * 0.8, -Math.PI * 0.2);
    g.stroke();
    g.font = 'bold 22px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI * 0.8 + (i / 10) * Math.PI * 0.6;
      const r1 = i % 5 === 0 ? 96 : 106;
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * r1, 190 + Math.sin(a) * r1);
      g.lineTo(128 + Math.cos(a) * 120, 190 + Math.sin(a) * 120);
      g.stroke();
      if (i % 5 === 0) {
        const v = (max * i) / 10;
        const text = String(Number.isInteger(v) ? v : Number(v.toFixed(2))).replace('.', ',');
        g.fillText(text, 128 + Math.cos(a) * 80, 190 + Math.sin(a) * 80);
      }
    }
    g.font = 'bold 56px sans-serif';
    g.fillText(letter, 128, 160);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [letter, max]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}

/** Local point of the meter's turned body in the edge frame (labels are placed in that frame). */
const turned = (p: V3, turn: number): V3 => {
  const c = Math.cos(-turn);
  const sn = Math.sin(-turn);
  return [p[0] * c + p[2] * sn, p[1], -p[0] * sn + p[2] * c];
};

const MAGNET = '#b8382c';
const MANGANIN = '#b9915a';
/** Pivot of the needle and the moving coil, in the meter's own frame. */
const PIVOT: V3 = [0, 0.25, 0];

/**
 * School moving-coil meter. Assembled: a black case with the dial of its range behind glass.
 * Taken apart (owner's request 14.12.2026, «рассматривать приборы»): the case lifts, the dial
 * comes forward, and the mechanism shows: the permanent magnet, the moving coil on its axle
 * that turns with the needle, the spiral spring, and the shunt (ammeter) or the additional
 * resistor (voltmeter) between the terminals. The needle angle comes from the model reading.
 */
function Meter({ e, needle, turn, xray, explode: x, label }: PartProps & { turn: number }) {
  const amm = e.kind === 'ammeter';
  const spec = amm ? BOARD_AMMETER : BOARD_VOLTMETER;
  const max = spec.ranges[e.range ?? 1]?.max ?? spec.ranges[0]!.max;
  const dial = useDial(amm ? 'A' : 'V', max);
  const a = useEased(needle === null ? -0.6 : -0.6 + 1.2 * Math.min(1, Math.max(0, needle)), 6);
  // Taken apart: the case goes up and back, the dial with the needle rises above the mechanism.
  const lift = 1.5 * x;
  const rise = 0.78 * x;
  const show = x > 0.02 || xray;
  return (
    <group>
      <Lead pts={straight(-HALF, -0.3)} />
      <Lead pts={straight(0.3, HALF)} />
      {/* The body always faces the viewer, whichever way its edge runs. */}
      <group rotation={[0, -turn, 0]}>
        {/* Base plate with the terminals: stays on the table. */}
        <RoundedBox3D
          size={[0.8, 0.05, 0.42]}
          radius={0.02}
          position={[0, 0.03, 0]}
          color={PLASTIC}
          roughness={0.45}
        />
        {/* Case: lifts off when the meter is taken apart, see-through in the X-ray mode. */}
        <RoundedBox3D
          size={[0.8, 0.62, 0.42]}
          radius={0.06}
          position={[0, 0.37 + lift, -0.35 * x]}
          color={PLASTIC}
          opacity={xray ? 0.14 : 1}
        />
        {/* Dial with the scale and the glass in front of it. */}
        <group position={[0, rise, 0.12 * x]}>
          <mesh position={[0, 0.42, 0.212]}>
            <planeGeometry args={[0.6, 0.44]} />
            <meshStandardMaterial map={dial} roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.42, 0.222 + 0.12 * x]}>
            <planeGeometry args={[0.62, 0.46]} />
            <meshPhysicalMaterial
              color="#ffffff"
              transparent
              opacity={0.12}
              roughness={0.05}
              metalness={0}
              depthWrite={false}
            />
          </mesh>
          <group position={[PIVOT[0], PIVOT[1], 0.226]} rotation={[0, 0, -a]}>
            <mesh position={[0, 0.17, 0]}>
              <boxGeometry args={[0.012, 0.34, 0.006]} />
              <meshStandardMaterial color="#c4552a" />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.018, 0.018, 0.012, 16]} />
              <meshStandardMaterial color="#1c1a17" />
            </mesh>
          </group>
        </group>
        {show ? (
          <group>
            {/* Permanent magnet: a horseshoe with two pole pieces around the coil. */}
            <mesh position={[0, 0.09, -0.02]} castShadow>
              <boxGeometry args={[0.5, 0.06, 0.18]} />
              <meshStandardMaterial color={MAGNET} roughness={0.45} />
            </mesh>
            {[-1, 1].map((sx) => (
              <group key={sx}>
                <mesh position={[sx * 0.22, 0.17, -0.02]} castShadow>
                  <boxGeometry args={[0.06, 0.2, 0.18]} />
                  <meshStandardMaterial color={MAGNET} roughness={0.45} />
                </mesh>
                <mesh position={[sx * 0.165, PIVOT[1], -0.02]} castShadow>
                  <boxGeometry args={[0.05, 0.14, 0.18]} />
                  <meshStandardMaterial color={STEEL} metalness={0.8} roughness={0.35} />
                </mesh>
              </group>
            ))}
            {/* Fixed iron core inside the coil. */}
            <mesh position={[PIVOT[0], PIVOT[1], -0.02]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.055, 0.055, 0.16, 24]} />
              <meshStandardMaterial color={STEEL} metalness={0.7} roughness={0.4} />
            </mesh>
            {/* Axle through the coil to the needle. */}
            <mesh position={[PIVOT[0], PIVOT[1], 0.1]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.006, 0.006, 0.26, 8]} />
              {chrome()}
            </mesh>
            {/* Moving coil: a copper frame on the axle; it turns with the needle. */}
            <group position={[PIVOT[0], PIVOT[1], -0.02]} rotation={[0, 0, -a]}>
              {[-1, 1].map((sx) => (
                <mesh key={`v${sx}`} position={[sx * 0.075, 0, 0]}>
                  <boxGeometry args={[0.022, 0.03, 0.2]} />
                  <meshStandardMaterial color={COPPER} metalness={0.9} roughness={0.3} />
                </mesh>
              ))}
              {[-1, 1].map((sz) => (
                <mesh key={`h${sz}`} position={[0, 0, sz * 0.1]}>
                  <boxGeometry args={[0.172, 0.03, 0.022]} />
                  <meshStandardMaterial color={COPPER} metalness={0.9} roughness={0.3} />
                </mesh>
              ))}
            </group>
            {/* Spiral spring that returns the coil to zero. */}
            <group position={[PIVOT[0], PIVOT[1], 0.13]} rotation={[0, Math.PI / 2, 0]}>
              <Coil len={0.04} radius={0.028} turns={5} tube={0.004} position={[0, 0, 0]}>
                <meshStandardMaterial color={BRASS} metalness={0.9} roughness={0.3} />
              </Coil>
            </group>
            {amm ? (
              /* Shunt: a thick manganin strip in parallel with the coil, it carries most current. */
              <mesh position={[0, 0.09, 0.15]} castShadow>
                <boxGeometry args={[0.56, 0.035, 0.05]} />
                <meshStandardMaterial color={MANGANIN} metalness={0.85} roughness={0.3} />
              </mesh>
            ) : (
              /* Additional resistor: thin wire wound on a ceramic rod, in series with the coil. */
              <group>
                <Rod from={-0.26} to={0.26} r={0.035} y={0.09} z={0.15}>
                  <meshStandardMaterial color={PORCELAIN} roughness={0.7} />
                </Rod>
                <Coil len={0.44} radius={0.039} turns={22} tube={0.005} position={[0, 0.09, 0.15]}>
                  <meshStandardMaterial color="#8a8f94" metalness={0.8} roughness={0.35} />
                </Coil>
              </group>
            )}
          </group>
        ) : null}
      </group>
      {x > 0.6 ? (
        <>
          {label('scale', turned([0.5, 0.62 + rise, 0.2], turn))}
          {label('needle', turned([-0.45, 0.5 + rise, 0.2], turn))}
          {label('magnet', turned([-0.55, 0.2, 0], turn))}
          {label('coil', turned([0.5, 0.36, 0], turn))}
          {label('spring', turned([0.2, 0.42, 0.3], turn))}
          {label(amm ? 'shunt' : 'addR', turned([0, -0.04, 0.34], turn))}
          {label('case', turned([0.55, 0.5 + lift, -0.35 * x], turn))}
        </>
      ) : null}
    </group>
  );
}

function Rheostat({ e, xray }: PartProps) {
  const pos = e.pos ?? 0.5;
  return (
    <group>
      <Lead pts={straight(-HALF, -0.7)} />
      <Lead pts={straight(0.7, HALF)} />
      {[-0.72, 0.72].map((cx) => (
        <RoundedBox3D
          key={cx}
          size={[0.1, 0.62, 0.36]}
          radius={0.02}
          position={[cx, 0.31, 0]}
          color={PLASTIC}
        />
      ))}
      <Rod from={-0.66} to={0.66} r={0.15} y={0.36}>
        <Shell color={PORCELAIN} xray={xray} rough={0.6} />
      </Rod>
      <Coil len={1.2} radius={0.155} turns={34} tube={0.01} position={[0, 0.36, 0]}>
        <meshStandardMaterial color="#9aa0a6" metalness={0.8} roughness={0.35} />
      </Coil>
      <Rod from={-0.7} to={0.7} r={0.025} y={0.62}>
        <meshStandardMaterial color={CHROME} metalness={0.9} roughness={0.25} />
      </Rod>
      <RoundedBox3D
        size={[0.12, 0.16, 0.2]}
        radius={0.03}
        position={[-0.6 + 1.2 * pos, 0.56, 0]}
        color="#c4552a"
      />
    </group>
  );
}

function Heater({ glow, burnt }: PartProps) {
  const hot = burnt ? 0 : glow;
  const pts = useMemo(() => {
    const p: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++)
      p.push(new THREE.Vector3(-0.42 + i * 0.07, 0.3, i % 2 ? 0.15 : -0.15));
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 64, 0.015, 6, false);
  }, []);
  useEffect(() => () => pts.dispose(), [pts]);
  const c = new THREE.Color('#8a8f94').lerp(new THREE.Color('#ff6a2a'), hot);
  return (
    <group>
      <Lead pts={straight(-HALF, -0.45)} />
      <Lead pts={straight(0.45, HALF)} />
      <RoundedBox3D
        size={[1.0, 0.06, 0.5]}
        radius={0.02}
        position={[0, 0.25, 0]}
        color={PORCELAIN}
      />
      <RoundedBox3D size={[0.9, 0.2, 0.4]} radius={0.03} position={[0, 0.1, 0]} color={PLASTIC} />
      <mesh geometry={pts}>
        <meshStandardMaterial color={c} emissive="#ff5a1f" emissiveIntensity={hot * 3} />
      </mesh>
    </group>
  );
}

function Fuse({ burnt }: PartProps) {
  return (
    <group>
      <Lead pts={straight(-HALF, -0.32)} />
      <Lead pts={straight(0.32, HALF)} />
      <Rod from={-0.26} to={0.26} r={0.09}>
        <meshPhysicalMaterial
          color="#ffffff"
          roughness={0.05}
          transparent
          opacity={0.25}
          depthWrite={false}
        />
      </Rod>
      {[-1, 1].map((s) => (
        <Rod key={s} from={s * 0.24} to={s * 0.34} r={0.095}>
          <meshStandardMaterial color={CHROME} metalness={0.9} roughness={0.25} />
        </Rod>
      ))}
      {burnt ? null : (
        <Rod from={-0.25} to={0.25} r={0.008}>
          <meshStandardMaterial color={CHROME} metalness={0.9} roughness={0.3} />
        </Rod>
      )}
    </group>
  );
}

/**
 * Electrolytic capacitor: a blue can on two leads, the grey stripe on the «−» lead's side. In the
 * X-ray its two plates show, with charges on them: their number grows with the voltage (`glow`,
 * 0…1 of the strongest source), «+» on the plate at the higher potential.
 */
function Capacitor({ e, xray, glow }: PartProps) {
  const uc = e.uc ?? 0;
  // Plate at node a (local −x) is «+» when U_C = Va − Vb > 0.
  const plus = uc >= 0 ? -1 : 1;
  const n = Math.round(9 * Math.min(1, glow));
  const dots: [number, number][] = [];
  for (let k = 0; k < n; k++) dots.push([0.42 + 0.1 * Math.floor(k / 3), -0.08 + 0.08 * (k % 3)]);
  return (
    <group>
      <Lead pts={straight(-HALF, -0.08)} />
      <Lead pts={straight(0.08, HALF)} />
      <mesh position={[0, 0.55, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.2, 0.5, 24]} />
        <Shell color="#2f5fa8" xray={xray} rough={0.4} />
      </mesh>
      {/* «−» stripe on the side of node b. */}
      <mesh position={[0, 0.55, 0]}>
        <cylinderGeometry args={[0.202, 0.202, 0.48, 24, 1, true, Math.PI / 2 - 0.35, 0.7]} />
        <meshStandardMaterial
          color="#cfd4da"
          roughness={0.5}
          transparent={xray}
          opacity={xray ? 0.14 : 1}
          depthWrite={!xray}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh position={[0, 0.81, 0]}>
        <cylinderGeometry args={[0.19, 0.19, 0.02, 24]} />
        <meshStandardMaterial color={CHROME} metalness={0.9} roughness={0.25} />
      </mesh>
      {xray ? (
        <group>
          {[-1, 1].map((sx) => (
            <mesh key={sx} position={[sx * 0.07, 0.6, 0]}>
              <boxGeometry args={[0.015, 0.36, 0.26]} />
              <meshStandardMaterial color={STEEL} metalness={0.9} roughness={0.3} />
            </mesh>
          ))}
          {/* The dielectric between the plates. */}
          <mesh position={[0, 0.6, 0]}>
            <boxGeometry args={[0.12, 0.34, 0.24]} />
            <meshBasicMaterial color="#f4e3b0" transparent opacity={0.35} depthWrite={false} />
          </mesh>
          {[-1, 1].flatMap((sx) =>
            dots.map(([y, z], k) => (
              <mesh key={`${sx},${k}`} position={[sx * 0.1, y + 0.02, z]}>
                <sphereGeometry args={[0.022, 10, 8]} />
                <meshBasicMaterial color={sx === plus ? '#ff5a4a' : '#5aa2ff'} toneMapped={false} />
              </mesh>
            )),
          )}
        </group>
      ) : null}
    </group>
  );
}

/**
 * LED on a small holder: a 5 mm lens on two legs. The anode («+», red dot) faces node a unless
 * rev. Its light is the model's current over the rated 20 mA.
 */
function Led({ e, xray, glow, burnt, high }: PartProps) {
  const c = LED_COLOR[e.color ?? 'red'];
  const anode = e.rev ? 1 : -1;
  const lit = burnt ? 0 : glow;
  return (
    <group>
      <Lead pts={straight(-HALF, -0.26)} />
      <Lead pts={straight(0.26, HALF)} />
      <RoundedBox3D
        size={[0.62, 0.24, 0.42]}
        radius={0.04}
        position={[0, 0.12, 0]}
        color={PLASTIC}
        roughness={0.55}
        shadows
      />
      {/* Polarity dots on the holder: red «+» (anode), black «−». */}
      {[anode, -anode].map((sx, i) => (
        <mesh key={i} position={[sx * 0.2, 0.245, 0.12]}>
          <cylinderGeometry args={[0.04, 0.04, 0.01, 16]} />
          <meshStandardMaterial color={i === 0 ? '#d63a2c' : '#0e0e0e'} roughness={0.4} />
        </mesh>
      ))}
      {/* Legs: the anode's is longer, as on a real LED. */}
      {[anode, -anode].map((sx, i) => (
        <mesh key={`l${i}`} position={[sx * 0.04, 0.3 + (i === 0 ? 0.03 : 0), 0]}>
          <cylinderGeometry args={[0.008, 0.008, i === 0 ? 0.18 : 0.12, 6]} />
          <meshStandardMaterial color={STEEL} metalness={0.9} roughness={0.3} />
        </mesh>
      ))}
      <group position={[0, 0.44, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.1, 0.11, 0.18, 24]} />
          <meshPhysicalMaterial
            color={burnt ? '#3a3633' : c}
            emissive={c}
            emissiveIntensity={lit * 2.4}
            roughness={0.15}
            transmission={xray ? 0 : 0.2}
            transparent
            opacity={xray ? 0.3 : 0.85}
            toneMapped={lit < 0.05}
          />
        </mesh>
        <mesh position={[0, 0.09, 0]}>
          <sphereGeometry args={[0.1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshPhysicalMaterial
            color={burnt ? '#3a3633' : c}
            emissive={c}
            emissiveIntensity={lit * 2.4}
            roughness={0.15}
            transparent
            opacity={xray ? 0.3 : 0.85}
            toneMapped={lit < 0.05}
          />
        </mesh>
        {lit > 0.02 ? (
          <>
            {/* Soft halo and real light on the table. */}
            <mesh position={[0, 0.06, 0]}>
              <sphereGeometry args={[0.18 + 0.12 * lit, 20, 12]} />
              <meshBasicMaterial
                color={c}
                transparent
                opacity={0.18 * lit}
                depthWrite={false}
                blending={THREE.AdditiveBlending}
                toneMapped={false}
              />
            </mesh>
            {high ? <pointLight color={c} intensity={1.6 * lit} distance={2.2} decay={2} /> : null}
          </>
        ) : null}
      </group>
    </group>
  );
}

/** Push button: a red cap in a black housing; it goes down while pressed. */
function Button({ e, xray }: PartProps) {
  const down = useEased(e.closed ? 1 : 0, 18);
  return (
    <group>
      <Lead pts={straight(-HALF, -0.3)} />
      <Lead pts={straight(0.3, HALF)} />
      <RoundedBox3D
        size={[0.66, 0.2, 0.5]}
        radius={0.05}
        position={[0, 0.1, 0]}
        color={PLASTIC}
        roughness={0.55}
        shadows
      />
      <mesh position={[0, 0.25, 0]} castShadow>
        <cylinderGeometry args={[0.17, 0.19, 0.1, 28]} />
        <Shell color="#2a2826" xray={xray} rough={0.45} />
      </mesh>
      <mesh position={[0, 0.36 - 0.07 * down, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.13, 0.12, 28]} />
        <meshStandardMaterial color="#c8302a" roughness={0.35} />
      </mesh>
      {/* Contact bridge under the cap: touches both contacts when pressed. */}
      {xray ? (
        <Rod from={-0.16} to={0.16} r={0.015} y={0.2 - 0.05 * down}>
          <meshStandardMaterial color={COPPER} metalness={0.9} roughness={0.25} />
        </Rod>
      ) : null}
    </group>
  );
}

/** The apparatus of one board element, in its edge frame. */
export function Part(props: PartProps & { turn: number }) {
  switch (props.e.kind) {
    case 'lamp':
      return <Lamp {...props} />;
    case 'battery':
      return <Battery {...props} />;
    case 'resistor':
      return <Resistor {...props} />;
    case 'switch':
      return <Switch {...props} />;
    case 'wire':
      return <Wire {...props} />;
    case 'ammeter':
    case 'voltmeter':
      return <Meter {...props} />;
    case 'rheostat':
      return <Rheostat {...props} />;
    case 'heater':
      return <Heater {...props} />;
    case 'fuse':
      return <Fuse {...props} />;
    case 'capacitor':
      return <Capacitor {...props} />;
    case 'led':
      return <Led {...props} />;
    case 'button':
      return <Button {...props} />;
  }
}

/** Chrome binding post at a used node; a small flush stud at a free one. */
export function Post({ at, used }: { at: V3; used: boolean }) {
  const tk = useTokens();
  if (!used)
    return (
      <mesh position={[at[0], at[1] + 0.006, at[2]]}>
        <cylinderGeometry args={[0.07, 0.07, 0.012, 20]} />
        <meshStandardMaterial
          color={tk.dark ? '#5a5650' : '#9c958a'}
          metalness={0.8}
          roughness={0.35}
        />
      </mesh>
    );
  return (
    <group position={at}>
      {/* Hex nut, knurled shaft and the round cap. */}
      <mesh position={[0, 0.035, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.14, 0.14, 0.07, 6]} />
        {chrome()}
      </mesh>
      <mesh position={[0, 0.22, 0]} castShadow>
        <cylinderGeometry args={[0.095, 0.095, 0.3, 18]} />
        <meshStandardMaterial color={CHROME} metalness={1} roughness={0.28} flatShading />
      </mesh>
      <mesh position={[0, 0.41, 0]} castShadow>
        <cylinderGeometry args={[0.105, 0.115, 0.08, 28]} />
        {chrome()}
      </mesh>
      <mesh position={[0, 0.455, 0]}>
        <sphereGeometry args={[0.104, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
        {chrome()}
      </mesh>
    </group>
  );
}
