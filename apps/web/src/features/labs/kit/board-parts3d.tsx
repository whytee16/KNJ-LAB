'use client';

import type { BoardElement } from '@knj/physics';
import { RoundedBox3D, THREE, useFrame, useTokens } from '@knj/ui/game3d';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { bandColor, EDGE, resistorBands, type V3 } from './board-geometry';

/**
 * 3D apparatus of the circuit studio. Each part is drawn in its edge's frame: local x runs from
 * node a (−EDGE/2) to node b (+EDGE/2), y up from the board's top. `xray` makes the shells
 * see-through, `explode` (0…1) takes the device apart so its inner parts can be named.
 * Drawing only: brightness and readings come from the board model.
 */

const HALF = EDGE / 2;
/** Height of the leads above the board, where they meet the terminals. */
export const LEAD_H = 0.3;

const METAL = '#b9b4aa';
const BRASS = '#c9a45a';
const COPPER = '#c77b47';
const PLASTIC = '#2b2826';
const PORCELAIN = '#ebe5da';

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
  | 'plinth';

export const EXPLODABLE = new Set(['lamp', 'battery', 'resistor', 'switch']);

export interface PartProps {
  e: BoardElement;
  xray: boolean;
  /** 0 assembled … 1 taken apart. */
  explode: number;
  /** Lamp / heater brightness 0…1 from the model. */
  glow: number;
  burnt: boolean;
  /** Meter needle 0…1 of the scale (from the model reading), null when off. */
  needle: number | null;
  high: boolean;
  /** Names a part in the exploded view at a local point. */
  label: (key: PartKey, at: V3) => ReactNode;
}

/** Material of an outer shell: see-through in the X-ray mode. */
function Shell({
  color,
  xray,
  metal = 0,
  rough = 0.5,
}: {
  color: string;
  xray: boolean;
  metal?: number;
  rough?: number;
}) {
  return (
    <meshStandardMaterial
      color={color}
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

/** Bare metal lead from a node to the body of a device. */
function Lead({ from, to, y = LEAD_H }: { from: number; to: number; y?: number }) {
  return (
    <Rod from={from} to={to} r={0.022} y={y} seg={8}>
      <meshStandardMaterial color={METAL} metalness={0.85} roughness={0.3} />
    </Rod>
  );
}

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
    const part = new THREE.CurvePath<THREE.Vector3>();
    const pts = curve.getPoints(Math.max(24, turns * 14)).filter((_, i, all) => {
      const t = i / (all.length - 1);
      return t >= from && t <= to;
    });
    part.add(new THREE.CatmullRomCurve3(pts));
    return new THREE.TubeGeometry(part, Math.max(24, turns * 14), tube, 6, false);
  }, [len, radius, turns, tube, from, to]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo} position={position}>
      {children}
    </mesh>
  );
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

// ---------- lamp

function Lamp({ xray, explode: x, glow, burnt, high, label }: PartProps) {
  const lift = 0.35 * x;
  const glass = 0.62 + lift + 1.15 * x;
  const fil = 0.88 + lift + 0.7 * x;
  const sup = lift + 0.42 * x;
  const sock = lift + 0.18 * x;
  const hot = burnt ? 0 : glow;
  const filamentColor = new THREE.Color('#6b625a').lerp(new THREE.Color('#ffd7a1'), hot);
  return (
    <group>
      <Lead from={-HALF} to={-0.27} />
      <Lead from={0.27} to={HALF} />
      {/* Holder with two terminal screws. */}
      <RoundedBox3D size={[0.66, 0.2, 0.5]} radius={0.05} position={[0, 0.1, 0]} color={PLASTIC} />
      {[-0.27, 0.27].map((sx) => (
        <mesh key={sx} position={[sx, LEAD_H - 0.06, 0]}>
          <cylinderGeometry args={[0.06, 0.06, 0.12, 12]} />
          <meshStandardMaterial color={BRASS} metalness={0.8} roughness={0.35} />
        </mesh>
      ))}
      {/* Bottom contact (inside the holder until taken apart). */}
      <mesh position={[0, 0.2 + lift * 0.4, 0.55 * x]}>
        <cylinderGeometry args={[0.06, 0.07, 0.05, 14]} />
        <meshStandardMaterial color={BRASS} metalness={0.85} roughness={0.3} />
      </mesh>
      {/* Screw base. */}
      <group position={[0, 0.2 + sock, 0]}>
        <mesh position={[0, 0.16, 0]} castShadow>
          <cylinderGeometry args={[0.16, 0.15, 0.32, 24]} />
          <Shell color={METAL} xray={xray} metal={0.85} rough={0.3} />
        </mesh>
        {[0.06, 0.14, 0.22].map((ty) => (
          <mesh key={ty} position={[0, ty, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.162, 0.014, 6, 24]} />
            <Shell color={METAL} xray={xray} metal={0.85} rough={0.3} />
          </mesh>
        ))}
      </group>
      {/* Support wires that carry the current up to the filament. */}
      {[-0.11, 0.11].map((sx) => (
        <mesh key={sx} position={[sx, 0.7 + sup, 0]}>
          <cylinderGeometry args={[0.01, 0.01, 0.36, 6]} />
          <meshStandardMaterial color={METAL} metalness={0.8} roughness={0.35} />
        </mesh>
      ))}
      {/* Filament: a tungsten coil, glowing with the power from the model. */}
      {[burnt ? [0, 0.42] : [0, 1], burnt ? [0.58, 1] : null]
        .filter((p): p is number[] => p !== null)
        .map(([a, b]) => (
          <Coil
            key={a}
            len={0.22}
            radius={0.03}
            turns={10}
            tube={0.011}
            position={[0, fil, 0]}
            from={a}
            to={b}
          >
            <meshStandardMaterial
              color={filamentColor}
              emissive={'#ffae55'}
              emissiveIntensity={hot * 7}
              toneMapped={hot < 0.05}
            />
          </Coil>
        ))}
      {/* Glass bulb. */}
      <group position={[0, glass, 0]}>
        <mesh>
          <sphereGeometry args={[0.36, 32, 24]} />
          <meshPhysicalMaterial
            color="#fff8ee"
            roughness={0.05}
            metalness={0}
            transparent
            opacity={xray ? 0.08 : 0.22 + 0.25 * hot}
            emissive="#ffb060"
            emissiveIntensity={hot * 0.9}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, -0.33, 0]}>
          <cylinderGeometry args={[0.15, 0.17, 0.16, 24, 1, true]} />
          <meshPhysicalMaterial
            color="#fff8ee"
            roughness={0.05}
            transparent
            opacity={xray ? 0.08 : 0.25}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
      {hot > 0.01 ? (
        <>
          <pointLight
            position={[0, fil, 0.05]}
            color="#ffb469"
            intensity={hot * (high ? 6 : 4)}
            distance={6}
            decay={1.6}
          />
          <mesh position={[0, fil, 0]}>
            <sphereGeometry args={[0.3 + 0.15 * hot, 24, 16]} />
            <meshBasicMaterial
              color="#ffb060"
              transparent
              opacity={0.12 * hot * (1 - x)}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </mesh>
        </>
      ) : null}
      {x > 0.6 ? (
        <>
          {label('bulb', [0.45, glass + 0.25, 0])}
          {label('filament', [-0.8, fil + 0.05, 0])}
          {label('supports', [0.65, 0.7 + sup, 0])}
          {label('base', [-0.65, 0.36 + sock, 0])}
          {label('contact', [0.4, 0.2 + lift * 0.4, 0.55])}
        </>
      ) : null}
    </group>
  );
}

// ---------- battery (a cell in a holder)

function Battery({ e, xray, explode: x, label }: PartProps) {
  // «+» at node a (local −x) unless reversed.
  const plus = e.rev ? 1 : -1;
  const y = 0.38;
  return (
    <group>
      <Lead from={-HALF} to={-0.72} />
      <Lead from={0.72} to={HALF} />
      <RoundedBox3D size={[1.6, 0.1, 0.56]} radius={0.04} position={[0, 0.05, 0]} color={PLASTIC} />
      {[-0.75, 0.75].map((cx) => (
        <RoundedBox3D
          key={cx}
          size={[0.06, 0.5, 0.34]}
          radius={0.02}
          position={[cx, 0.3, 0]}
          color={BRASS}
          metalness={0.8}
          roughness={0.35}
        />
      ))}
      {/* Carbon rod: the «+» electrode. */}
      <Rod from={-0.66} to={0.66} r={0.05} y={y + 0.0 * x}>
        <meshStandardMaterial color="#1d1c1b" roughness={0.6} />
      </Rod>
      {/* Paste of the electrolyte around the rod. */}
      <Rod from={-0.6} to={0.6} r={0.2} y={y + 0.42 * x}>
        <meshStandardMaterial
          color="#6f5d3d"
          roughness={0.9}
          transparent
          opacity={xray ? 0.45 : 1}
        />
      </Rod>
      {/* Zinc can (the «−» electrode) with the label. */}
      <group position={[0, y + 0.95 * x, 0]}>
        <Rod from={-0.64} to={0.64} r={0.26} y={0} seg={32}>
          <Shell color="#2d2c2f" xray={xray} metal={0.5} rough={0.35} />
        </Rod>
        <Rod from={plus * 0.64} to={plus * 0.1} r={0.262} y={0} seg={32}>
          <Shell color="#c4552a" xray={xray} metal={0.2} rough={0.4} />
        </Rod>
        {/* «+» mark on the label. */}
        {xray ? null : (
          <group position={[plus * 0.4, 0.265, 0]}>
            <mesh>
              <boxGeometry args={[0.16, 0.012, 0.04]} />
              <meshStandardMaterial color="#f3eee6" />
            </mesh>
            <mesh>
              <boxGeometry args={[0.04, 0.012, 0.16]} />
              <meshStandardMaterial color="#f3eee6" />
            </mesh>
          </group>
        )}
      </group>
      {/* «+» cap on the rod. */}
      <Rod from={plus * 0.64} to={plus * (0.72 + 0.3 * x)} r={0.08} y={y}>
        <meshStandardMaterial color={METAL} metalness={0.9} roughness={0.25} />
      </Rod>
      {x > 0.6 ? (
        <>
          {label('can', [0, y + 0.95 * x + 0.4, 0])}
          {label('paste', [-0.25, y + 0.42 * x + 0.05, 0.4])}
          {label('rod', [0.25, y - 0.05, 0.45])}
          {label('cap', [plus * 1.05, y + 0.2, 0])}
        </>
      ) : null}
    </group>
  );
}

// ---------- resistor

function Resistor({ e, xray, explode: x, label }: PartProps) {
  const bands = resistorBands(e.R ?? 10);
  const coat = 0.7 * x;
  return (
    <group>
      <Lead from={-HALF} to={-0.38 - 0.3 * x} />
      <Lead from={0.38 + 0.3 * x} to={HALF} />
      {/* Ceramic core and the resistive film wound on it. */}
      <Rod from={-0.3} to={0.3} r={0.08}>
        <meshStandardMaterial color={PORCELAIN} roughness={0.7} />
      </Rod>
      <Coil len={0.56} radius={0.088} turns={9} tube={0.012} position={[0, LEAD_H, 0]}>
        <meshStandardMaterial color="#3b2e25" roughness={0.6} />
      </Coil>
      {/* Metal caps with the leads. */}
      {[-1, 1].map((s) => (
        <Rod key={s} from={s * 0.27 + s * 0.3 * x} to={s * 0.4 + s * 0.3 * x} r={0.135}>
          <Shell color="#d3bd94" xray={xray} metal={0.3} rough={0.45} />
        </Rod>
      ))}
      {/* Lacquer coat with the colour code of R. */}
      <group position={[0, coat, 0]}>
        <Rod from={-0.28} to={0.28} r={0.125}>
          <Shell color="#d8c29d" xray={xray} rough={0.5} />
        </Rod>
        {[...bands, 'gold' as const].map((b, i) => (
          <Rod
            key={i}
            from={[-0.2, -0.1, 0, 0.18][i]! - 0.03}
            to={[-0.2, -0.1, 0, 0.18][i]! + 0.03}
            r={0.128}
          >
            <Shell color={bandColor(b)} xray={xray} rough={0.4} metal={b === 'gold' ? 0.6 : 0} />
          </Rod>
        ))}
      </group>
      {x > 0.6 ? (
        <>
          {label('coat', [0, LEAD_H + coat + 0.25, 0])}
          {label('ceramic', [-0.1, LEAD_H - 0.25, 0.35])}
          {label('film', [0.15, LEAD_H + 0.22, 0.2])}
          {label('leads', [0.75, LEAD_H + 0.25, 0])}
        </>
      ) : null}
    </group>
  );
}

// ---------- knife switch

function Switch({ e, xray, explode: x, label }: PartProps) {
  const angle = useEased(e.closed === false ? 0.95 : 0, 8);
  const up = 0.55 * x;
  return (
    <group>
      <Lead from={-HALF} to={-0.42} />
      <Lead from={0.42} to={HALF} />
      <RoundedBox3D
        size={[1.15, 0.08, 0.46]}
        radius={0.03}
        position={[0, 0.04, 0]}
        color={PORCELAIN}
        roughness={0.35}
      />
      {/* Fixed contacts: the hinge and the jaws. */}
      {[-0.42, 0.42].map((cx) => (
        <RoundedBox3D
          key={cx}
          size={[0.1, 0.26, 0.16]}
          radius={0.02}
          position={[cx, 0.2 + 0.25 * x, 0]}
          color={BRASS}
          metalness={0.8}
          roughness={0.35}
        />
      ))}
      {/* Blade on the hinge; the handle at its free end. */}
      <group position={[-0.42, LEAD_H + up, 0]} rotation={[0, 0, angle]}>
        <mesh position={[0.43, 0, 0]} castShadow>
          <boxGeometry args={[0.86, 0.03, 0.07]} />
          <Shell color={COPPER} xray={xray} metal={0.85} rough={0.3} />
        </mesh>
        <mesh position={[0.86, 0.12, 0]} castShadow>
          <cylinderGeometry args={[0.045, 0.045, 0.24, 12]} />
          <meshStandardMaterial color={PLASTIC} roughness={0.5} />
        </mesh>
      </group>
      {x > 0.6 ? (
        <>
          {label('blade', [0, LEAD_H + up + 0.3, 0])}
          {label('jaws', [0.6, 0.45 + 0.25 * x, 0.2])}
          {label('plinth', [0, 0.05, 0.45])}
        </>
      ) : null}
    </group>
  );
}

// ---------- wires and the rest of the kit

const WIRE_COLOR: Record<string, string> = {
  ideal: '#b3412a',
  copper: COPPER,
  aluminium: '#c9ccd1',
  nickelin: '#9aa0a6',
  nichrome: '#8a8f94',
};

/** Arc of a wire between two terminals (also the path of its charges). */
export const wireArc = new THREE.QuadraticBezierCurve3(
  new THREE.Vector3(-HALF, LEAD_H, 0),
  new THREE.Vector3(0, LEAD_H + 0.32, 0),
  new THREE.Vector3(HALF, LEAD_H, 0),
);

function Wire({ e, xray }: PartProps) {
  const geo = useMemo(() => new THREE.TubeGeometry(wireArc, 32, 0.05, 10, false), []);
  const core = useMemo(() => new THREE.TubeGeometry(wireArc, 32, 0.018, 6, false), []);
  useEffect(
    () => () => {
      geo.dispose();
      core.dispose();
    },
    [geo, core],
  );
  const m = e.material ?? 'ideal';
  return (
    <group>
      <mesh geometry={geo} castShadow>
        <Shell
          color={WIRE_COLOR[m] ?? WIRE_COLOR.ideal!}
          xray={xray && m === 'ideal'}
          metal={m === 'ideal' ? 0.05 : 0.8}
          rough={m === 'ideal' ? 0.45 : 0.3}
        />
      </mesh>
      {xray && m === 'ideal' ? (
        <mesh geometry={core}>
          <meshStandardMaterial color={COPPER} metalness={0.85} roughness={0.3} />
        </mesh>
      ) : null}
    </group>
  );
}

/** Dial face of a school meter, drawn once per letter. */
function useDial(letter: string) {
  const tex = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#f4efe6';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#1c1a17';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(128, 190, 120, -Math.PI * 0.8, -Math.PI * 0.2);
    g.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI * 0.8 + (i / 10) * Math.PI * 0.6;
      const r1 = i % 5 === 0 ? 96 : 106;
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * r1, 190 + Math.sin(a) * r1);
      g.lineTo(128 + Math.cos(a) * 120, 190 + Math.sin(a) * 120);
      g.stroke();
    }
    g.fillStyle = '#1c1a17';
    g.font = 'bold 64px sans-serif';
    g.textAlign = 'center';
    g.fillText(letter, 128, 172);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [letter]);
  useEffect(() => () => tex?.dispose(), [tex]);
  return tex;
}

function Meter({ e, needle, turn }: PartProps & { turn: number }) {
  const dial = useDial(e.kind === 'ammeter' ? 'A' : 'V');
  const a = useEased(needle === null ? -0.6 : -0.6 + 1.2 * Math.min(1, Math.max(0, needle)), 6);
  return (
    <group>
      <Lead from={-HALF} to={-0.3} />
      <Lead from={0.3} to={HALF} />
      {/* The body always faces the viewer, whichever way its edge runs. */}
      <group rotation={[0, -turn, 0]}>
        <RoundedBox3D
          size={[0.8, 0.66, 0.42]}
          radius={0.06}
          position={[0, 0.36, 0]}
          color={PLASTIC}
        />
        <mesh position={[0, 0.42, 0.215]}>
          <planeGeometry args={[0.6, 0.44]} />
          <meshStandardMaterial map={dial} roughness={0.6} />
        </mesh>
        <group position={[0, 0.25, 0.225]} rotation={[0, 0, -a]}>
          <mesh position={[0, 0.17, 0]}>
            <boxGeometry args={[0.012, 0.34, 0.006]} />
            <meshStandardMaterial color="#c4552a" />
          </mesh>
        </group>
      </group>
    </group>
  );
}

function Rheostat({ e, xray }: PartProps) {
  const pos = e.pos ?? 0.5;
  return (
    <group>
      <Lead from={-HALF} to={-0.7} />
      <Lead from={0.7} to={HALF} />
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
        <meshStandardMaterial color={METAL} metalness={0.9} roughness={0.25} />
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
      <Lead from={-HALF} to={-0.45} />
      <Lead from={0.45} to={HALF} />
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
      <Lead from={-HALF} to={-0.32} />
      <Lead from={0.32} to={HALF} />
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
          <meshStandardMaterial color={METAL} metalness={0.9} roughness={0.25} />
        </Rod>
      ))}
      {burnt ? null : (
        <Rod from={-0.25} to={0.25} r={0.008}>
          <meshStandardMaterial color={METAL} metalness={0.9} roughness={0.3} />
        </Rod>
      )}
    </group>
  );
}

function Capacitor() {
  return (
    <group>
      <Lead from={-HALF} to={-0.08} />
      <Lead from={0.08} to={HALF} />
      <mesh position={[0, 0.55, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.2, 0.5, 24]} />
        <meshStandardMaterial color="#2f5fa8" roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.81, 0]}>
        <cylinderGeometry args={[0.19, 0.19, 0.02, 24]} />
        <meshStandardMaterial color={METAL} metalness={0.9} roughness={0.25} />
      </mesh>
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
      return <Capacitor />;
  }
}

/** Brass terminal post at a node of the board. */
export function Post({ at, used }: { at: V3; used: boolean }) {
  const tk = useTokens();
  return (
    <group position={at}>
      <mesh position={[0, 0.15, 0]} castShadow>
        <cylinderGeometry args={[0.1, 0.12, 0.3, 16]} />
        <meshStandardMaterial
          color={used ? BRASS : tk.dark ? '#5d564c' : '#a39a8c'}
          metalness={used ? 0.8 : 0.4}
          roughness={0.35}
        />
      </mesh>
      <mesh position={[0, 0.31, 0]}>
        <cylinderGeometry args={[0.13, 0.13, 0.04, 6]} />
        <meshStandardMaterial
          color={used ? BRASS : tk.dark ? '#4a443c' : '#b5ac9e'}
          metalness={0.7}
          roughness={0.35}
        />
      </mesh>
    </group>
  );
}
