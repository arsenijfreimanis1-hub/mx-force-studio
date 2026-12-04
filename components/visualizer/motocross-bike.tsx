"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Text } from "@react-three/drei";
import type { Telemetry } from "@/lib/mxb/types";
import { FRONT_R, REAR_R, REAR_Z, REST_SUSP } from "@/lib/mxb/defaults";
import { gripLocal, type RiderPose } from "@/lib/mxb/rider";
import {
  AXLE_LUG_OFFSET_M,
  FORK_HALF_SPACING_M,
  FORK_SAG_LENGTH_M,
  STEERING_RAKE_RAD,
  suspensionStrokeM,
  TRIPLE_CLAMP_OFFSET_M,
  TRIPLE_CLAMP_SPAN_M,
} from "@/lib/mxb/steering";

function metal(color: string, extras: THREE.MeshStandardMaterialParameters = {}) {
  return <meshStandardMaterial color={color} metalness={0.72} roughness={0.32} {...extras} />;
}

function KnobbyTire({
  radius,
  width,
  spinRef,
}: {
  radius: number;
  width: number;
  spinRef: React.RefObject<THREE.Group | null>;
}) {
  const knobs = useMemo(() => {
    const items: { rot: number; y: number }[] = [];
    for (let i = 0; i < 18; i++) items.push({ rot: (i / 18) * Math.PI * 2, y: 0 });
    return items;
  }, []);

  return (
    <group ref={spinRef}>
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
        <torusGeometry args={[radius - 0.045, 0.055, 10, 28]} />
        {metal("#1c1917", { metalness: 0.1, roughness: 0.78 })}
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[radius - 0.09, radius - 0.09, width * 0.7, 24]} />
        {metal("#d6d3d1")}
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <torusGeometry args={[0.11, 0.018, 8, 18]} />
        {metal("#a8a29e")}
      </mesh>
      {knobs.map((knob, i) => (
        <mesh
          key={i}
          position={[
            Math.cos(knob.rot) * (radius - 0.012),
            Math.sin(knob.rot) * (radius - 0.012),
            0,
          ]}
          rotation={[0, 0, knob.rot]}
        >
          <boxGeometry args={[0.05, 0.028, width * 0.85]} />
          {metal("#292524", { metalness: 0.05, roughness: 0.9 })}
        </mesh>
      ))}
    </group>
  );
}

export function MotocrossBike({
  telemetry,
  rider,
  engaged,
}: {
  telemetry: Telemetry;
  rider: RiderPose;
  engaged: boolean;
}) {
  const frontSpin = useRef<THREE.Group>(null);
  const rearSpin = useRef<THREE.Group>(null);
  const angle = useRef({ f: 0, r: 0 });

  const suspFront = engaged ? telemetry.suspLength[0] : REST_SUSP[0];
  const suspRear = engaged ? telemetry.suspLength[1] : REST_SUSP[1];
  const forkStroke = suspensionStrokeM(suspFront, REST_SUSP[0], 0.31);
  const shockStroke = suspensionStrokeM(suspRear, REST_SUSP[1], 0.315);
  const shockTravel = Math.max(0, 0.315 - suspRear);
  const steer = rider.steer;
  const halfSpan = TRIPLE_CLAMP_SPAN_M * 0.5;
  const xFork = FORK_HALF_SPACING_M;
  const zOffset = TRIPLE_CLAMP_OFFSET_M;
  const armLen = Math.hypot(xFork, zOffset);
  const armAngle = Math.atan2(zOffset, xFork);

  useFrame((_, dt) => {
    if (!engaged) return;
    angle.current.f += (telemetry.wheelSpeed[0] / FRONT_R) * dt;
    angle.current.r += (telemetry.wheelSpeed[1] / REAR_R) * dt;
    if (frontSpin.current) frontSpin.current.rotation.x = angle.current.f;
    if (rearSpin.current) rearSpin.current.rotation.x = angle.current.r;
  });

  const swing = shockStroke * 0.55;

  return (
    <group>
      <group position={[0, FRONT_R - (forkStroke * 0.35 + shockStroke * 0.35), 0]}>
        {/* rear wheel */}
        <group position={[0, 0, REAR_Z]}>
          <KnobbyTire radius={REAR_R} width={0.12} spinRef={rearSpin} />
          <mesh position={[0.07, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.09, 0.09, 0.04, 16]} />
            {metal("#e11d48")}
          </mesh>
        </group>

        {/* swingarm */}
        <mesh
          position={[0.04, 0.02 - swing * 0.15, REAR_Z + 0.32]}
          rotation={[0.18 + swing, 0, 0]}
        >
          <boxGeometry args={[0.045, 0.035, 0.62]} />
          {metal("#d6d3d1")}
        </mesh>
        <mesh
          position={[-0.04, 0.02 - swing * 0.15, REAR_Z + 0.32]}
          rotation={[0.18 + swing, 0, 0]}
        >
          <boxGeometry args={[0.045, 0.035, 0.62]} />
          {metal("#d6d3d1")}
        </mesh>

        {/* shock */}
        <mesh
          position={[0.07, 0.38 - shockTravel * 0.4, -0.22]}
          rotation={[0.55, 0, 0.12]}
        >
          <cylinderGeometry args={[0.028, 0.032, 0.32 - shockTravel * 0.25, 10]} />
          {metal("#f97316")}
        </mesh>
        <mesh position={[0.07, 0.5 - shockTravel * 0.35, -0.16]} rotation={[0.55, 0, 0.12]}>
          <cylinderGeometry args={[0.018, 0.018, 0.14, 8]} />
          {metal("#e5e7eb")}
        </mesh>

        {/* frame backbone */}
        <mesh position={[0, 0.48, -0.08]} rotation={[0.55, 0, 0]}>
          <boxGeometry args={[0.05, 0.04, 0.72]} />
          {metal("#f8fafc")}
        </mesh>
        <mesh position={[0, 0.42, 0.18]} rotation={[-0.9, 0, 0]}>
          <boxGeometry args={[0.045, 0.035, 0.42]} />
          {metal("#f8fafc")}
        </mesh>
        <mesh position={[0, 0.28, -0.08]} rotation={[1.15, 0, 0]}>
          <boxGeometry args={[0.04, 0.03, 0.38]} />
          {metal("#e2e8f0")}
        </mesh>

        {/* engine */}
        <mesh position={[0, 0.31, 0.02]} castShadow>
          <boxGeometry args={[0.2, 0.26, 0.28]} />
          {metal("#3f3f46")}
        </mesh>
        <mesh position={[0.12, 0.34, 0.02]}>
          <cylinderGeometry args={[0.07, 0.07, 0.08, 12]} />
          {metal("#a1a1aa")}
        </mesh>
        <mesh position={[-0.02, 0.18, 0.18]} rotation={[0.4, 0, 0]}>
          <boxGeometry args={[0.16, 0.08, 0.18]} />
          {metal("#27272a")}
        </mesh>
        <mesh position={[0.02, 0.55, 0.08]}>
          <cylinderGeometry args={[0.045, 0.05, 0.16, 10]} />
          {metal("#d4d4d8")}
        </mesh>
        <mesh position={[0.04, 0.62, 0.22]} rotation={[1.1, 0, 0]}>
          <cylinderGeometry args={[0.022, 0.028, 0.28, 8]} />
          {metal("#78716c")}
        </mesh>

        {/* radiator / shrouds */}
        <mesh position={[0.13, 0.58, 0.28]} rotation={[0.1, 0.15, 0]}>
          <boxGeometry args={[0.04, 0.28, 0.22]} />
          {metal("#2563eb", { metalness: 0.35, roughness: 0.45 })}
        </mesh>
        <mesh position={[-0.13, 0.58, 0.28]} rotation={[0.1, -0.15, 0]}>
          <boxGeometry args={[0.04, 0.28, 0.22]} />
          {metal("#2563eb", { metalness: 0.35, roughness: 0.45 })}
        </mesh>
        <mesh position={[0, 0.7, 0.32]}>
          <boxGeometry args={[0.18, 0.12, 0.08]} />
          {metal("#f8fafc")}
        </mesh>
        <mesh position={[0, 0.7, 0.365]}>
          <boxGeometry args={[0.14, 0.1, 0.01]} />
          {metal("#f8fafc", { metalness: 0.08, roughness: 0.55 })}
        </mesh>
        <Text
          position={[0, 0.7, 0.375]}
          fontSize={0.07}
          color="#1e3a8a"
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.004}
          outlineColor="#ffffff"
        >
          250
        </Text>

        {/* tank / seat */}
        <mesh position={[0, 0.78, 0.08]}>
          <boxGeometry args={[0.2, 0.12, 0.38]} />
          {metal("#fff7ed", { metalness: 0.2, roughness: 0.5 })}
        </mesh>
        <mesh position={[0, 0.8, -0.28]}>
          <boxGeometry args={[0.16, 0.1, 0.42]} />
          {metal("#1c1917", { metalness: 0.15, roughness: 0.7 })}
        </mesh>
        <mesh position={[0, 0.74, -0.52]}>
          <boxGeometry args={[0.14, 0.08, 0.16]} />
          {metal("#292524")}
        </mesh>

        {/* rear fender */}
        <mesh position={[0, 0.62, -0.7]} rotation={[-0.35, 0, 0]}>
          <boxGeometry args={[0.18, 0.03, 0.28]} />
          {metal("#1d4ed8", { metalness: 0.3 })}
        </mesh>

        {/* pegs */}
        <mesh position={[0.14, 0.22, -0.12]}>
          <boxGeometry args={[0.1, 0.02, 0.05]} />
          {metal("#a8a29e")}
        </mesh>
        <mesh position={[-0.14, 0.22, -0.12]}>
          <boxGeometry args={[0.1, 0.02, 0.05]} />
          {metal("#a8a29e")}
        </mesh>

        {/* steering head + two-arm triple-clamp linkage + twin forks */}
        <group position={[0, 0.78, 0.48]} rotation={[-STEERING_RAKE_RAD, 0, 0]}>
          <group rotation={[0, steer, 0]}>
            {/* steering stem on real raked axis */}
            <mesh position={[0, 0, 0]}>
              <cylinderGeometry args={[0.015, 0.015, TRIPLE_CLAMP_SPAN_M + 0.04, 12]} />
              {metal("#d4d4d8")}
            </mesh>
            {/* upper & lower two-arm triple clamps offset forward to twin fork tubes */}
            {[halfSpan, -halfSpan].map((y, idx) => (
              <group key={idx} position={[0, y, 0]}>
                <mesh position={[0, 0, 0]}>
                  <cylinderGeometry args={[0.022, 0.022, 0.026, 12]} />
                  {metal("#a1a1aa")}
                </mesh>
                <mesh position={[xFork * 0.5, 0, zOffset * 0.5]} rotation={[0, -armAngle, 0]}>
                  <boxGeometry args={[armLen, 0.022, 0.032]} />
                  {metal("#d4d4d8")}
                </mesh>
                <mesh position={[-xFork * 0.5, 0, zOffset * 0.5]} rotation={[0, armAngle, 0]}>
                  <boxGeometry args={[armLen, 0.022, 0.032]} />
                  {metal("#d4d4d8")}
                </mesh>
                <mesh position={[xFork, 0, zOffset]}>
                  <cylinderGeometry args={[0.032, 0.032, 0.028, 12]} />
                  {metal("#a1a1aa")}
                </mesh>
                <mesh position={[-xFork, 0, zOffset]}>
                  <cylinderGeometry args={[0.032, 0.032, 0.028, 12]} />
                  {metal("#a1a1aa")}
                </mesh>
              </group>
            ))}
            {/* twin upper outer fork tubes */}
            <mesh position={[xFork, -0.14, zOffset]}>
              <cylinderGeometry args={[0.028, 0.028, 0.44, 12]} />
              {metal("#a1a1aa")}
            </mesh>
            <mesh position={[-xFork, -0.14, zOffset]}>
              <cylinderGeometry args={[0.028, 0.028, 0.44, 12]} />
              {metal("#a1a1aa")}
            </mesh>
            {/* handlebars + grips + number plate */}
            <mesh position={[0, halfSpan + 0.09, -0.01]}>
              <boxGeometry args={[0.72, 0.03, 0.03]} />
              {metal("#e5e7eb")}
            </mesh>
            <mesh position={[0.36, halfSpan + 0.09, -0.01]}>
              <boxGeometry args={[0.04, 0.08, 0.09]} />
              {metal("#111827")}
            </mesh>
            <mesh position={[-0.36, halfSpan + 0.09, -0.01]}>
              <boxGeometry args={[0.04, 0.08, 0.09]} />
              {metal("#111827")}
            </mesh>
            <mesh position={[0, halfSpan + 0.13, zOffset + 0.04]}>
              <boxGeometry args={[0.16, 0.08, 0.08]} />
              {metal("#1d4ed8")}
            </mesh>
            <mesh position={[0, -halfSpan - 0.04, zOffset + 0.18]} rotation={[0.35, 0, 0]}>
              <boxGeometry args={[0.2, 0.03, 0.28]} />
              {metal("#fff7ed", { metalness: 0.25 })}
            </mesh>
            {/* lower sliding fork legs + leading axle + front wheel (compress UP along fork axis) */}
            <group position={[0, forkStroke, 0]}>
              <mesh position={[xFork, -0.48, zOffset]}>
                <cylinderGeometry args={[0.021, 0.021, 0.42, 10]} />
                {metal("#e5e7eb")}
              </mesh>
              <mesh position={[-xFork, -0.48, zOffset]}>
                <cylinderGeometry args={[0.021, 0.021, 0.42, 10]} />
                {metal("#e5e7eb")}
              </mesh>
              {/* front axle clamped between both fork lugs */}
              <mesh
                position={[0, -FORK_SAG_LENGTH_M, zOffset + AXLE_LUG_OFFSET_M]}
                rotation={[0, 0, Math.PI / 2]}
              >
                <cylinderGeometry args={[0.014, 0.014, xFork * 2 + 0.03, 10]} />
                {metal("#78716c")}
              </mesh>
              <group position={[0, -FORK_SAG_LENGTH_M, zOffset + AXLE_LUG_OFFSET_M]}>
                <KnobbyTire radius={FRONT_R} width={0.1} spinRef={frontSpin} />
              </group>
            </group>
          </group>
        </group>

        <RiderBody rider={rider} />
      </group>
    </group>
  );
}

function Limb({
  a,
  b,
  radius,
  color,
}: {
  a: [number, number, number];
  b: [number, number, number];
  radius: number;
  color: string;
}) {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const delta = end.clone().sub(start);
  const length = Math.max(delta.length(), 0.04);
  const mid = start.clone().add(end).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    delta.normalize(),
  );
  return (
    <mesh position={mid} quaternion={quat} castShadow>
      <cylinderGeometry args={[radius, radius * 0.86, length, 8]} />
      {metal(color, { metalness: 0.18, roughness: 0.58 })}
    </mesh>
  );
}

function shoulderAt(
  hip: [number, number, number],
  rider: RiderPose,
  side: -1 | 1,
): [number, number, number] {
  const x = side * 0.16;
  const y = 0.34;
  const z = 0.04;
  const cp = Math.cos(rider.torsoPitch);
  const sp = Math.sin(rider.torsoPitch);
  const y1 = y * cp - z * sp;
  const z1 = y * sp + z * cp;
  const cr = Math.cos(-rider.torsoRoll);
  const sr = Math.sin(-rider.torsoRoll);
  return [hip[0] + x * cr - y1 * sr, hip[1] + x * sr + y1 * cr, hip[2] + z1];
}

export function RiderBody({ rider }: { rider: RiderPose }) {
  // Negate lateral X/roll relative to rider.ts so rider counter-lean and level
  // head align with MotionRig's shared Rz = -pose.roll*DEG convention.
  const hip: [number, number, number] = [
    -rider.hip[0] + rider.throwOffset[0],
    0.78 + rider.hip[1] + rider.throwOffset[1],
    -0.08 + rider.hip[2] + rider.throwOffset[2],
  ];
  const lock = 1 - rider.separation;

  return (
    <group>
      {([-1, 1] as const).map((side) => {
        const grip = gripLocal(side, rider.steer);
        const shoulder = shoulderAt(hip, rider, side);
        const elbow: [number, number, number] = [
          (shoulder[0] + grip[0]) / 2 + side * 0.04,
          (shoulder[1] + grip[1]) / 2 - 0.11 * rider.elbowBend,
          (shoulder[2] + grip[2]) / 2 - 0.03,
        ];
        const socket: [number, number, number] = [hip[0] + side * 0.08, hip[1] - 0.04, hip[2]];
        const peg: [number, number, number] = [
          side * 0.14 * lock + socket[0] * (1 - lock),
          0.2 * lock + (socket[1] - 0.42) * (1 - lock),
          -0.08 * lock + socket[2] * (1 - lock),
        ];
        // side = +1 is rider left (+X), side = -1 is rider right (-X).
        const kneeX = side > 0 ? -rider.leftKneeX : -rider.rightKneeX;
        const knee: [number, number, number] = [
          kneeX * lock + (socket[0] + side * 0.06) * (1 - lock),
          (socket[1] + peg[1]) / 2 + 0.02,
          (socket[2] + peg[2]) / 2 + 0.06 + rider.kneeBend * 0.45,
        ];
        return (
          <group key={side}>
            <Limb a={shoulder} b={elbow} radius={0.04} color="#1d4ed8" />
            <Limb a={elbow} b={grip} radius={0.035} color="#1e3a8a" />
            <Limb a={socket} b={knee} radius={0.048} color="#1e3a5f" />
            <Limb a={knee} b={peg} radius={0.04} color="#172554" />
            <mesh position={peg}>
              <boxGeometry args={[0.09, 0.06, 0.18]} />
              {metal("#111827", { metalness: 0.2, roughness: 0.6 })}
            </mesh>
          </group>
        );
      })}
      <group
        position={hip}
        rotation={[
          rider.torsoPitch + rider.tumble * 1.15,
          rider.tumble * 0.7,
          -rider.torsoRoll + rider.throwOffset[0] * rider.tumble,
        ]}
      >
        <mesh position={[0, 0.2, 0.02]} castShadow>
          <boxGeometry args={[0.24, 0.32, 0.16]} />
          {metal("#0f172a", { metalness: 0.12, roughness: 0.62 })}
        </mesh>
        <group position={[0, 0.44, 0.04]} rotation={[-0.15, 0, -rider.headRoll]}>
          <mesh castShadow>
            <sphereGeometry args={[0.11, 16, 16]} />
            {metal("#e2e8f0", { metalness: 0.4, roughness: 0.35 })}
          </mesh>
          <mesh position={[0, 0.01, 0.09]}>
            <boxGeometry args={[0.15, 0.055, 0.04]} />
            {metal("#082f49", { roughness: 0.2, metalness: 0.3, transparent: true, opacity: 0.55 })}
          </mesh>
        </group>
      </group>
    </group>
  );
}
