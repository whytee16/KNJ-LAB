'use client';

import type { InclinedPlaneParams } from '@knj/physics';
import {
  AngleArc3D,
  Arrow3D,
  Dimension3D,
  GameScene3D,
  Label3D,
  mixColor,
  Polyline3D,
  RoundedBox3D,
  useTokens,
  useWoodTexture,
  Wedge3D,
  type SceneCamera,
} from '@knj/ui/game3d';
import type { ReactNode, RefObject } from 'react';
import { inclineFrame } from './incline-geometry';
import type { ForceLabels } from './incline-side2d';

type V3 = [number, number, number];

/** What the student chose to see (tool rail of the workbench). */
export interface InclineShow {
  forces: boolean;
  dimensions: boolean;
  angles: boolean;
  axes: boolean;
}

/** Thickness of the base plate the slope stands on (scene units). */
const PLATE = 0.08;

function Slope({
  params,
  tau,
  scale,
  low,
  angleLabel,
  forceLabels,
  decompose,
  show,
  dimText,
}: {
  params: InclinedPlaneParams;
  tau: number;
  scale: number;
  low: boolean;
  angleLabel: string;
  forceLabels: ForceLabels;
  decompose: boolean;
  show: InclineShow;
  dimText: { h: string; b: string };
}) {
  const tk = useTokens();
  const wood = useWoodTexture(tk.wood);
  const f = inclineFrame(params, tau);
  const X0 = -(f.b * scale) / 2;
  const B = f.b * scale;
  const H = f.h * scale;
  const depth = 2;
  const size = 0.6;
  const c = f.at(f.s);
  const centre: V3 = [
    X0 + c.x * scale + (f.normal.x * size) / 2,
    c.y * scale + (f.normal.y * size) / 2,
    0,
  ];
  const k = 3 / Math.max(f.r.Fg, 1e-9); // scene units per newton
  const tip = (dx: number, dy: number): V3 => [centre[0] + dx * k, centre[1] + dy * k, 0];
  const mg = tip(0, -f.r.Fg);
  const N = tip(f.normal.x * f.r.N, f.normal.y * f.r.N);
  const Ffr = tip(f.up.x * f.r.Ffr, f.up.y * f.r.Ffr);
  const ma = tip(f.down.x * params.m * f.r.a, f.down.y * params.m * f.r.a);
  const label = (p: V3, dx: number, dy: number): V3 => [p[0] + dx, p[1] + dy, 0];
  const par = tip(f.down.x * f.r.Fpar, f.down.y * f.r.Fpar);
  const perp = tip(-f.normal.x * f.r.Fperp, -f.normal.y * f.r.Fperp);
  const axis = (d: { x: number; y: number }, a: number, b: number): V3[] => [
    [centre[0] + d.x * a, centre[1] + d.y * a, 0],
    [centre[0] + d.x * b, centre[1] + d.y * b, 0],
  ];
  const front = depth / 2;
  const dimColor = tk.muted;
  return (
    <>
      {/* Base plate of the apparatus: the slope stands on it. */}
      <RoundedBox3D
        size={[B + 1, PLATE, depth + 0.6]}
        radius={0.03}
        color={mixColor(tk.metal, tk.text, 0.35)}
        roughness={0.4}
        metalness={0.6}
        position={[X0 + B / 2, PLATE / 2, 0]}
        shadows={!low}
      />
      <group position={[0, PLATE, 0]}>
        {/* Brushed metal wedge with a drawn outline; a wooden block. */}
        <Wedge3D
          base={B}
          height={H}
          depth={depth}
          color={tk.metal}
          roughness={0.42}
          metalness={0.35}
          outline={tk.text}
          position={[X0, 0, 0]}
          shadows={!low}
        />
        <RoundedBox3D
          size={[size, size, size * 1.4]}
          radius={0.05}
          color={tk.wood}
          map={wood}
          roughness={0.7}
          position={centre}
          rotation={[0, 0, (-params.angle * Math.PI) / 180]}
          shadows={!low}
        />
        {show.dimensions ? (
          <>
            <Dimension3D
              from={[X0, 0, front]}
              to={[X0, H, front]}
              offset={[-0.7, 0, 0]}
              text={dimText.h}
              color={dimColor}
            />
            <Dimension3D
              from={[X0, 0, front]}
              to={[X0 + B, 0, front]}
              offset={[0, 0, 0.9]}
              text={dimText.b}
              color={dimColor}
            />
          </>
        ) : null}
        {show.angles && params.angle > 0 ? (
          <AngleArc3D
            centre={[X0 + B, 0.02, front + 0.02]}
            radius={Math.min(1.8, Math.max(0.8, B * 0.22))}
            fromDeg={180 - params.angle}
            sweepDeg={params.angle}
            text={angleLabel}
            color={tk.accent}
          />
        ) : null}
        {show.forces ? (
          <>
            {decompose ? (
              <>
                <Polyline3D points={axis(f.down, -3.5, 3.5)} color={tk.border} dashed />
                <Polyline3D points={axis(f.normal, -3.2, 1.5)} color={tk.border} dashed />
                <Polyline3D points={[par, mg, perp]} color={tk.muted} dashed />
                <Arrow3D from={centre} to={par} color={tk.muted} radius={0.03} />
                <Arrow3D from={centre} to={perp} color={tk.muted} radius={0.03} />
                <Label3D position={label(par, -0.2, -0.35)} text={forceLabels.mgSin} />
                <Label3D position={label(perp, 0.5, -0.1)} text={forceLabels.mgCos} />
              </>
            ) : null}
            <Arrow3D from={centre} to={mg} color={tk.text} radius={0.045} />
            <Arrow3D from={centre} to={N} color={tk.info} radius={0.045} />
            <Arrow3D from={centre} to={Ffr} color={tk.danger} radius={0.045} />
            {f.r.moves ? <Arrow3D from={centre} to={ma} color={tk.success} radius={0.045} /> : null}
            <Label3D
              position={label(mg, 0.3, -0.2)}
              text={forceLabels.mg}
              className="font-semibold"
            />
            <Label3D
              position={label(N, 0.2, 0.25)}
              text={forceLabels.N}
              className="font-semibold text-info"
            />
            {f.r.Ffr > 1e-9 ? (
              <Label3D
                position={label(Ffr, -0.3, 0.2)}
                text={forceLabels.Ffr}
                className="font-semibold text-danger"
              />
            ) : null}
            {f.r.moves ? (
              <Label3D
                position={label(ma, 0.3, -0.25)}
                text={forceLabels.ma}
                className="font-semibold text-success"
              />
            ) : null}
          </>
        ) : null}
      </group>
    </>
  );
}

/** 3D scene of the block on the inclined plane with force vectors. Drawing only. */
export default function InclineScene3D(props: {
  params: InclinedPlaneParams;
  tau: number;
  quality: 'high' | 'low';
  label: string;
  resetLabel: string;
  angleLabel: string;
  forceLabels: ForceLabels;
  decompose: boolean;
  show: InclineShow;
  dimText: { h: string; b: string };
  navigation: 'rotate' | 'pan';
  cameraRef: RefObject<SceneCamera | null>;
  hud?: ReactNode;
  onFps: (fps: number) => void;
  onContextLost: () => void;
}) {
  const f = inclineFrame(props.params, 0);
  const scale = 8 / Math.max(f.b, f.h, 1);
  const cy = (f.h * scale) / 2;
  return (
    <GameScene3D
      quality={props.quality}
      label={props.label}
      resetLabel={props.resetLabel}
      camera={[-1.8, cy + 3, 13]}
      target={[0, cy + 0.4, 0.4]}
      fitWidth={f.b * scale + 5}
      fitHeight={f.h * scale + 5}
      look="lab"
      gridUnit={scale}
      shadowExtent={9}
      axes={props.show.axes}
      navigation={props.navigation}
      cameraRef={props.cameraRef}
      resetButton={false}
      height="clamp(300px, min(60svh, 75vw), 560px)"
      hud={props.hud}
      onFps={props.onFps}
      onContextLost={props.onContextLost}
    >
      <Slope
        params={props.params}
        tau={props.tau}
        scale={scale}
        low={props.quality === 'low'}
        angleLabel={props.angleLabel}
        forceLabels={props.forceLabels}
        decompose={props.decompose}
        show={props.show}
        dimText={props.dimText}
      />
    </GameScene3D>
  );
}
