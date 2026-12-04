"use client";

import { useLayoutEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, OrbitControls, PerspectiveCamera } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { ExcBike } from "@/components/visualizer/exc-bike";
import { ForceArrows } from "@/components/visualizer/force-arrows";
import { MotionRig } from "@/components/visualizer/motion-rig";
import type { RigPose } from "@/lib/mxb/motion";
import type { RiderPose } from "@/lib/mxb/rider";
import { rigPitchToThreeX, rigRollToThreeZ } from "@/lib/mxb/steering";
import type { ForceId, ForceModel, Telemetry } from "@/lib/mxb/types";

const ORBIT_FOV = 38;
const POV_FOV = 68;
const HOME_POS: [number, number, number] = [2.8, 1.35, 3.1];
const HOME_TARGET: [number, number, number] = [0, 0.55, 0];

export type CameraMode = "orbit" | "pov";

function setFov(camera: THREE.Camera, fov: number) {
  if (camera instanceof THREE.PerspectiveCamera && camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

/**
 * Orbit remembers the exact camera pose. POV follows the rider eye.
 * Switching back restores that saved pose — OrbitControls must not keep a
 * React `target` prop, or it would snap the look-at back to home / the bars.
 */
function RigCamera({ mode }: { mode: CameraMode }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const modeRef = useRef(mode);
  const saved = useRef({
    position: new THREE.Vector3(...HOME_POS),
    target: new THREE.Vector3(...HOME_TARGET),
  });
  const restoring = useRef(0);
  const seeded = useRef(false);
  const { camera, scene } = useThree();
  const look = useRef(new THREE.Quaternion());
  const eyePos = useRef(new THREE.Vector3());
  const eyeQuat = useRef(new THREE.Quaternion());
  const yawFlip = useRef(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));

  useLayoutEffect(() => {
    if (seeded.current || !controls.current) return;
    controls.current.target.set(...HOME_TARGET);
    controls.current.update();
    seeded.current = true;
  }, []);

  useLayoutEffect(() => {
    const previous = modeRef.current;
    modeRef.current = mode;
    if (previous === mode) return;

    if (mode === "pov") {
      saved.current.position.copy(camera.position);
      if (controls.current) {
        saved.current.target.copy(controls.current.target);
        controls.current.enabled = false;
      }
      return;
    }

    // Back to orbit: put the camera exactly where it was before POV.
    restoring.current = 8;
    camera.position.copy(saved.current.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(saved.current.target);
    setFov(camera, ORBIT_FOV);
    if (controls.current) {
      controls.current.enabled = false;
      controls.current.target.copy(saved.current.target);
      controls.current.update();
      controls.current.enabled = true;
      controls.current.update();
    }
  }, [mode, camera]);

  useFrame(() => {
    if (modeRef.current === "orbit") {
      if (restoring.current > 0) {
        camera.position.copy(saved.current.position);
        camera.up.set(0, 1, 0);
        setFov(camera, ORBIT_FOV);
        if (controls.current) {
          controls.current.target.copy(saved.current.target);
          controls.current.update();
        }
        restoring.current -= 1;
        return;
      }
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
        enableDamping={false}
        maxPolarAngle={Math.PI / 2 - 0.02}
        minDistance={1.35}
        maxDistance={8}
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
  reveal = false,
}: {
  telemetry: Telemetry;
  model: ForceModel;
  hidden: Set<ForceId>;
  cameraMode: CameraMode;
  pose: RigPose;
  rider: RiderPose;
  engaged: boolean;
  /** Hide the motion rig + garage pad; leave only the bike and forces. */
  reveal?: boolean;
}) {
  const showPad = !reveal;
  return (
    <Canvas dpr={[1, 1.5]} gl={{ antialias: true }}>
      <color attach="background" args={["#120e0b"]} />
      <fog attach="fog" args={["#120e0b", 6, 16]} />
      <RigCamera mode={cameraMode} />
      <ambientLight intensity={0.5} />
      <hemisphereLight args={["#f5ebe0", "#2a2118", 0.4]} />
      <directionalLight position={[4, 8, 3]} intensity={1.7} />
      <spotLight position={[-3, 5, 2]} intensity={0.9} angle={0.6} penumbra={0.5} color="#fdba74" />

      <group position={[0, 0, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.4, 0]} receiveShadow visible={showPad}>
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
          visible={showPad}
        />
        <MotionRig pose={pose} structureVisible={showPad}>
          <ExcBike telemetry={telemetry} pose={pose} rider={rider} engaged={engaged} />
          <ForceArrows
            forces={model.forces}
            massKg={model.massKg}
            hidden={hidden}
            pitch={rigPitchToThreeX(pose.pitch)}
            roll={rigRollToThreeZ(pose.roll)}
          />
        </MotionRig>
      </group>
    </Canvas>
  );
}
