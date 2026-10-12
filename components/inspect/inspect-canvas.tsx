"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, type ThreeEvent } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, Lightformer, OrbitControls, useGLTF } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import {
  applyExplode,
  applyLook,
  collectParts,
  MODEL_URL,
  partIdFor,
  type PartInfo,
  type PartNode,
} from "@/components/inspect/parts";

const HOME_TARGET = new THREE.Vector3(0, 0.55, 0);

export type FocusRequest = { id: string | null; nonce: number };

type ModelProps = {
  explode: number;
  selected: string | null;
  hovered: string | null;
  hidden: Set<string>;
  ghost: boolean;
  focus: FocusRequest;
  controls: React.RefObject<OrbitControlsImpl | null>;
  onParts: (parts: PartInfo[]) => void;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
};

function SxModel({ explode, selected, hovered, hidden, ghost, focus, controls, onParts, onSelect, onHover }: ModelProps) {
  const { scene } = useGLTF(MODEL_URL);
  const { root, parts, byId } = useMemo(() => {
    const clone = scene.clone(true);
    const list = collectParts(clone);
    return { root: clone, parts: list, byId: new Map(list.map((part) => [part.id, part])) };
  }, [scene]);
  const shown = useRef(explode);
  const target = useRef<THREE.Vector3 | null>(null);

  useEffect(() => {
    onParts(parts.map(({ id, label, assembly, material, spec, sizeMm }) => ({ id, label, assembly, material, spec, sizeMm })));
  }, [parts, onParts]);

  useEffect(() => {
    applyLook(parts, { selected, hovered, hidden, ghost });
  }, [parts, selected, hovered, hidden, ghost]);

  useEffect(() => {
    if (focus.nonce === 0) return;
    const part = focus.id ? byId.get(focus.id) : null;
    if (!part) {
      target.current = HOME_TARGET.clone();
      return;
    }
    const box = new THREE.Box3().setFromObject(part.object);
    target.current = box.getCenter(new THREE.Vector3());
  }, [focus, byId]);

  useFrame((_, dt) => {
    shown.current += (explode - shown.current) * Math.min(1, dt * 7);
    applyExplode(parts, shown.current);
    const orbit = controls.current;
    if (orbit && target.current) {
      orbit.target.lerp(target.current, Math.min(1, dt * 6));
      orbit.update();
      if (orbit.target.distanceTo(target.current) < 0.002) target.current = null;
    }
  });

  const pick = (event: ThreeEvent<PointerEvent | MouseEvent>) => {
    const id = partIdFor(event.object);
    if (!id) return null;
    const part = byId.get(id) as PartNode | undefined;
    if (!part || !part.object.visible) return null;
    if (ghost && selected !== null && id !== selected) return null;
    event.stopPropagation();
    return id;
  };

  return (
    <primitive
      object={root}
      onPointerMove={(event: ThreeEvent<PointerEvent>) => {
        const id = pick(event);
        if (id && id !== hovered) onHover(id);
      }}
      onPointerOut={() => onHover(null)}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        const id = pick(event);
        if (id) onSelect(id === selected ? null : id);
      }}
    />
  );
}

useGLTF.preload(MODEL_URL);

/** A React `target` prop on OrbitControls would be re-applied every render and undo focus moves. */
function OrbitHome({ controls }: { controls: React.RefObject<OrbitControlsImpl | null> }) {
  useEffect(() => {
    const orbit = controls.current;
    if (!orbit) return;
    orbit.target.copy(HOME_TARGET);
    orbit.update();
  }, [controls]);
  return null;
}

export function InspectCanvas(props: Omit<ModelProps, "controls">) {
  const controls = useRef<OrbitControlsImpl>(null);
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 2]}
      camera={{ position: [3.1, 1.6, 3.3], fov: 36, near: 0.05, far: 60 }}
      gl={{ antialias: true }}
      onPointerMissed={() => props.onSelect(null)}
      style={{ cursor: props.hovered ? "pointer" : "grab" }}
    >
      <color attach="background" args={["#100d0b"]} />
      <fog attach="fog" args={["#100d0b", 7, 18]} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[3, 6, 3]} intensity={1.7} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}>
        <orthographicCamera attach="shadow-camera" args={[-2.5, 2.5, 2.5, -2.5, 0.5, 16]} />
      </directionalLight>
      <spotLight position={[-3, 4, -2]} intensity={0.9} angle={0.7} penumbra={0.6} color="#fdba74" />
      <Environment resolution={64} environmentIntensity={0.6}>
        <Lightformer form="rect" intensity={3} position={[0, 4, 0]} rotation-x={Math.PI / 2} scale={[6, 6, 1]} />
        <Lightformer form="rect" intensity={1.5} position={[4, 1.5, 2]} rotation-y={-Math.PI / 3} scale={[4, 2, 1]} />
        <Lightformer form="rect" intensity={1.2} color="#fdba74" position={[-4, 1.5, -2]} rotation-y={Math.PI / 3} scale={[4, 2, 1]} />
      </Environment>
      <SxModel {...props} controls={controls} />
      <Grid
        args={[12, 12]}
        cellSize={0.1}
        cellThickness={0.5}
        cellColor="#2e2219"
        sectionSize={0.5}
        sectionThickness={1}
        sectionColor="#6b3f1a"
        fadeDistance={11}
        fadeStrength={1.5}
        position={[0, 0.001, 0]}
      />
      <ContactShadows opacity={0.45} scale={6} blur={2.4} far={1.6} position={[0, 0.002, 0]} />
      <OrbitControls
        ref={controls}
        makeDefault
        enableDamping
        dampingFactor={0.12}
        minDistance={0.25}
        maxDistance={9}
        maxPolarAngle={Math.PI / 2 - 0.02}
      />
      <OrbitHome controls={controls} />
    </Canvas>
  );
}
