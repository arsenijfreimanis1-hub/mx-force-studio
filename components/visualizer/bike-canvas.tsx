"use client";

import { useLayoutEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, OrbitControls, PerspectiveCamera } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { MotocrossBike } from "@/components/visualizer/motocross-bike";
import { ForceArrows } from "@/components/visualizer/force-arrows";
import { MotionRig } from "@/components/visualizer/motion-rig";
import type { RigPose } from "@/lib/mxb/motion";
import type { RiderPose } from "@/lib/mxb/rider";
import type { ForceId, ForceModel, Telemetry } from "@/lib/mxb/types";

const DEG = Math.PI / 180;
const ORBIT_FOV = 38;
const POV_FOV = 68;
const HOME_POS: [number, number, number] = [2.35, 1.2, 2.65];
const HOME_TARGET: [number, number, number] = [0, 0.62, 0];

export type CameraMode = "orbit" | "pov";

function setFov(camera: THREE.Camera, fov: number) {
  if (camera instanceof THREE.PerspectiveCamera && camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

/**
 * Orbit remembers where the user left the camera. POV sits at the rider's
 * eye and follows the rig, including a replay. Switching back restores the
 * saved orbit pose instead of leaving the camera inside the helmet.
 */
function RigCamera({ mode }: { mode: CameraMode }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const modeRef = useRef(mode);
  const saved = useRef({
    position: new THREE.Vector3(...HOME_POS),
    target: new THREE.Vector3(...HOME_TARGET),
  });
  const { camera, scene } = useThree();
  const look = useRef(new THREE.Quaternion());
  const eyePos = useRef(new THREE.Vector3());
  const eyeQuat = useRef(new THREE.Quaternion());
  const yawFlip = useRef(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));

  useLayoutEffect(() => {
    const previous = modeRef.current;
    modeRef.current = mode;
    if (previous === mode) return;
    if (mode === "pov") {
      saved.current.position.copy(camera.position);
      if (controls.current) saved.current.target.copy(controls.current.target);
      return;
    }
    camera.position.copy(saved.current.position);
    camera.up.set(0, 1, 0);
    setFov(camera, ORBIT_FOV);
    if (controls.current) {
      controls.current.target.copy(saved.current.target);
      controls.current.update();
    }
  }, [mode, camera]);

  useFrame(() => {
    if (modeRef.current === "orbit") {
      saved.current.position.copy(camera.position);
      if (controls.current) saved.current.target.copy(controls.current.target);
      return;
    }
    const eye = scene.getObjectByName("rider-eye");
    if (!eye) return;
    eye.updateWorldMatrix(true, false);
    eye.getWorldPosition(eyePos.current);
    eye.getWorldQuaternion(eyeQuat.current);
    look.current.copy(eyeQuat.current).multiply(yawFlip.current);
    camera.position.copy(eyePos.current);
    camera.quaternion.copy(look.current);
    setFov(camera, POV_FOV);
  });

  return (
    <>
      <PerspectiveCamera makeDefault position={HOME_POS} fov={ORBIT_FOV} />
      <OrbitControls
        ref={controls}
        enabled={mode === "orbit"}
        enablePan
        enableZoom
        enableRotate
        maxPolarAngle={Math.PI / 2 - 0.02}
        minDistance={1.35}
        maxDistance={8}
        target={HOME_TARGET}
      />
    </>
  );
}

export function BikeCanvas({
  telemetry,
  model,
  hidden,
  cameraMode,
  pose,
  rider,
  engaged,
}: {
  telemetry: Telemetry;
  model: ForceModel;
  hidden: Set<ForceId>;
  cameraMode: CameraMode;
  pose: RigPose;
  rider: RiderPose;
  engaged: boolean;
}) {
  return (
    <Canvas shadows dpr={[1, 2]} gl={{ antialias: true }}>
      <color attach="background" args={["#120e0b"]} />
      <fog attach="fog" args={["#120e0b", 6, 16]} />
      <RigCamera mode={cameraMode} />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[4, 8, 3]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
      <spotLight position={[-3, 5, 2]} intensity={0.8} angle={0.6} penumbra={0.5} color="#fdba74" />
      <Environment preset="warehouse" environmentIntensity={0.35} />

      <group position={[0, 0, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.4, 0]} receiveShadow>
          <circleGeometry args={[6, 48]} />
          <meshStandardMaterial color="#292018" roughness={0.95} />
        </mesh>
        <Grid
          args={[10, 10]}
          cellSize={0.5}
          cellThickness={0.6}
          cellColor="#3f2e22"
          sectionSize={2}
          sectionThickness={1.1}
          sectionColor="#7c4a1e"
          fadeDistance={10}
          fadeStrength={1.4}
          position={[0, -0.398, 0]}
        />
        <MotionRig pose={pose}>
          <MotocrossBike telemetry={telemetry} rider={rider} engaged={engaged} />
          <ForceArrows
            forces={model.forces}
            massKg={model.massKg}
            hidden={hidden}
            pitch={pose.pitch * DEG}
            roll={pose.roll * DEG}
          />
        </MotionRig>
        <ContactShadows opacity={0.4} scale={8} blur={2.2} far={2.2} position={[0, -0.397, 0]} />
      </group>
    </Canvas>
  );
}
