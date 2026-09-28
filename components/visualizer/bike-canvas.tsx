"use client";

import { Canvas } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, OrbitControls, PerspectiveCamera } from "@react-three/drei";
import { MotocrossBike } from "@/components/visualizer/motocross-bike";
import { ForceArrows } from "@/components/visualizer/force-arrows";
import { MotionRig } from "@/components/visualizer/motion-rig";
import type { RigPose } from "@/lib/mxb/motion";
import type { RiderPose } from "@/lib/mxb/rider";
import type { ForceId, ForceModel, Telemetry } from "@/lib/mxb/types";

const DEG = Math.PI / 180;

export function BikeCanvas({
  telemetry,
  model,
  hidden,
  inspect,
  pose,
  rider,
  engaged,
}: {
  telemetry: Telemetry;
  model: ForceModel;
  hidden: Set<ForceId>;
  inspect: boolean;
  pose: RigPose;
  rider: RiderPose;
  engaged: boolean;
}) {
  return (
    <Canvas shadows dpr={[1, 2]} gl={{ antialias: true }}>
      <color attach="background" args={["#120e0b"]} />
      <fog attach="fog" args={["#120e0b", 8, 22]} />
      <PerspectiveCamera makeDefault position={[4.8, 2.15, 5.2]} fov={38} />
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
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.08, 0]} receiveShadow>
          <circleGeometry args={[7, 48]} />
          <meshStandardMaterial color="#292018" roughness={0.95} />
        </mesh>
        <Grid
          args={[12, 12]}
          cellSize={0.5}
          cellThickness={0.6}
          cellColor="#3f2e22"
          sectionSize={2}
          sectionThickness={1.1}
          sectionColor="#7c4a1e"
          fadeDistance={12}
          fadeStrength={1.4}
          position={[0, -1.07, 0]}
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
        <ContactShadows opacity={0.4} scale={10} blur={2.4} far={3} position={[0, -1.06, 0]} />
      </group>

      <OrbitControls
        enablePan={inspect}
        enableZoom
        enableRotate={inspect}
        maxPolarAngle={Math.PI / 2 - 0.04}
        minDistance={2.6}
        maxDistance={14}
        target={[0, 0.35, 0]}
      />
    </Canvas>
  );
}
