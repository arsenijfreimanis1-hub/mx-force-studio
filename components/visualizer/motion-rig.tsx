"use client";

import type { ReactNode } from "react";
import * as THREE from "three";
import type { RigPose } from "@/lib/mxb/motion";

const DEG = Math.PI / 180;

function Rod({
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
  const length = Math.max(delta.length(), 0.025);
  const mid = start.clone().add(end).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    delta.normalize(),
  );
  return (
    <mesh position={mid} quaternion={quat} castShadow>
      <cylinderGeometry args={[radius, radius, length, 12]} />
      <meshStandardMaterial color={color} metalness={0.68} roughness={0.32} />
    </mesh>
  );
}

function PitchRam({ pitch }: { pitch: number }) {
  const ly = -0.2;
  const lz = -0.48;
  const y = ly * Math.cos(pitch) - lz * Math.sin(pitch);
  const z = ly * Math.sin(pitch) + lz * Math.cos(pitch);
  return <Rod a={[0, -0.34, -0.16]} b={[0, y, z]} radius={0.026} color="#f59e0b" />;
}

function RollRam({ roll }: { roll: number }) {
  const x = 0.24;
  const y = -0.04;
  const xr = x * Math.cos(roll) - y * Math.sin(roll);
  const yr = x * Math.sin(roll) + y * Math.cos(roll);
  return <Rod a={[0.16, -0.24, 0.2]} b={[xr, yr, 0.2]} radius={0.024} color="#f59e0b" />;
}

export function MotionRig({ pose, children }: { pose: RigPose; children: ReactNode }) {
  const yaw = pose.yaw * DEG;
  const pitch = pose.pitch * DEG;
  const roll = pose.roll * DEG;

  return (
    <group>
      <mesh position={[0, -1.02, 0]} receiveShadow>
        <cylinderGeometry args={[0.78, 0.86, 0.08, 36]} />
        <meshStandardMaterial color="#1c1917" metalness={0.35} roughness={0.72} />
      </mesh>

      <group rotation={[0, yaw, 0]}>
        <mesh position={[0, -0.94, 0]}>
          <cylinderGeometry args={[0.11, 0.13, 0.1, 20]} />
          <meshStandardMaterial color="#f59e0b" metalness={0.62} roughness={0.34} />
        </mesh>
        <mesh position={[0, -0.86, 0]} receiveShadow>
          <cylinderGeometry args={[0.66, 0.66, 0.05, 36]} />
          <meshStandardMaterial color="#44403c" metalness={0.62} roughness={0.42} />
        </mesh>
        <mesh position={[0, -0.825, 0.52]}>
          <boxGeometry args={[0.05, 0.02, 0.14]} />
          <meshStandardMaterial color="#f59e0b" metalness={0.5} roughness={0.35} />
        </mesh>

        <Rod a={[-0.34, -0.74, -0.46]} b={[-0.34, -0.74, 0.46]} radius={0.014} color="#a8a29e" />
        <Rod a={[0.34, -0.74, -0.46]} b={[0.34, -0.74, 0.46]} radius={0.014} color="#a8a29e" />
        <Rod a={[0.34, -0.67, -0.46]} b={[0.34, -0.67, pose.surge]} radius={0.028} color="#f59e0b" />

        <group position={[0, 0, pose.surge]}>
          <mesh position={[0, -0.7, 0]} castShadow>
            <boxGeometry args={[0.82, 0.045, 0.38]} />
            <meshStandardMaterial color="#292524" metalness={0.55} roughness={0.46} />
          </mesh>
          <Rod a={[-0.42, -0.6, -0.12]} b={[0.42, -0.6, -0.12]} radius={0.014} color="#a8a29e" />
          <Rod a={[-0.42, -0.6, 0.12]} b={[0.42, -0.6, 0.12]} radius={0.014} color="#a8a29e" />
          <Rod a={[-0.42, -0.54, 0]} b={[pose.sway, -0.54, 0]} radius={0.026} color="#f59e0b" />

          <group position={[pose.sway, 0, 0]}>
            <mesh position={[0, -0.56, 0]}>
              <boxGeometry args={[0.42, 0.04, 0.48]} />
              <meshStandardMaterial color="#1c1917" metalness={0.55} roughness={0.46} />
            </mesh>
            <mesh position={[0, -0.38, 0]}>
              <cylinderGeometry args={[0.075, 0.085, 0.3, 16]} />
              <meshStandardMaterial color="#57534e" metalness={0.7} roughness={0.34} />
            </mesh>
            <group position={[0, pose.heave, 0]}>
              <mesh position={[0, -0.28, 0]}>
                <cylinderGeometry args={[0.04, 0.045, 0.26, 14]} />
                <meshStandardMaterial color="#f59e0b" metalness={0.64} roughness={0.32} />
              </mesh>
              <mesh position={[0, -0.14, 0]}>
                <boxGeometry args={[0.24, 0.07, 0.16]} />
                <meshStandardMaterial color="#44403c" metalness={0.6} roughness={0.4} />
              </mesh>
              <PitchRam pitch={pitch} />
              <group rotation={[pitch, 0, 0]}>
                <mesh position={[0, -0.06, 0]}>
                  <boxGeometry args={[0.14, 0.045, 0.95]} />
                  <meshStandardMaterial color="#292524" metalness={0.58} roughness={0.42} />
                </mesh>
                <RollRam roll={roll} />
                <group rotation={[0, 0, roll]}>
                  <mesh position={[0, -0.015, 0]} receiveShadow>
                    <boxGeometry args={[0.56, 0.028, 1.72]} />
                    <meshStandardMaterial color="#0c0a09" metalness={0.3} roughness={0.78} />
                  </mesh>
                  {children}
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
