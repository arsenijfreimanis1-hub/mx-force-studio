"use client";

import type { ReactNode } from "react";
import * as THREE from "three";
import type { RigPose } from "@/lib/mxb/motion";
import { DECK_CENTER_Y, DECK_THICKNESS } from "@/lib/mxb/bike";
import { rigPitchToThreeX, rigRollToThreeZ } from "@/lib/mxb/steering";

const DEG = Math.PI / 180;

function rotateX(p: [number, number, number], angle: number): [number, number, number] {
  const [x, y, z] = p;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x, y * c - z * s, y * s + z * c];
}

function rotateZ(p: [number, number, number], angle: number): [number, number, number] {
  const [x, y, z] = p;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x * c - y * s, x * s + y * c, z];
}

/** Ways the carriage slides on. Not an actuator. */
function Rail({
  a,
  b,
  visible = true,
}: {
  a: [number, number, number];
  b: [number, number, number];
  visible?: boolean;
}) {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const delta = end.clone().sub(start);
  const length = Math.max(delta.length(), 0.02);
  const mid = start.clone().add(end).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    delta.normalize(),
  );
  return (
    <mesh position={mid} quaternion={quat} castShadow visible={visible}>
      <cylinderGeometry args={[0.003, 0.003, length, 8]} />
      <meshStandardMaterial color="#a8a29e" metalness={0.8} roughness={0.25} />
    </mesh>
  );
}

/**
 * A real piston: a fixed-length outer barrel at the mount, and a chrome rod
 * whose exposed length is whatever stroke is left. The barrel never grows
 * with the extension.
 */
function Piston({
  a,
  b,
  barrel,
  bore = 0.014,
  rod = 0.007,
  visible = true,
}: {
  a: [number, number, number];
  b: [number, number, number];
  barrel: number;
  bore?: number;
  rod?: number;
  visible?: boolean;
}) {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const delta = end.clone().sub(start);
  const length = delta.length();
  if (length < 1e-4) return null;
  const dir = delta.multiplyScalar(1 / length);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const barrelLen = Math.min(barrel, length * 0.72);
  const overlap = Math.min(0.028, barrelLen * 0.4);
  const rodLen = Math.max(length - barrelLen + overlap, overlap + 0.01);
  const barrelMid = start.clone().add(dir.clone().multiplyScalar(barrelLen * 0.5));
  const rodMid = start.clone().add(dir.clone().multiplyScalar(length - rodLen * 0.5));
  const shell = "#44403c";
  const chrome = "#f5f5f4";
  const cap = "#292524";

  return (
    <group visible={visible}>
      <mesh position={barrelMid} quaternion={quat} castShadow>
        <cylinderGeometry args={[bore, bore * 1.05, barrelLen, 14]} />
        <meshStandardMaterial color={shell} metalness={0.62} roughness={0.38} />
      </mesh>
      <mesh position={rodMid} quaternion={quat} castShadow>
        <cylinderGeometry args={[rod, rod, rodLen, 12]} />
        <meshStandardMaterial color={chrome} metalness={0.92} roughness={0.12} />
      </mesh>
      <mesh position={start}>
        <sphereGeometry args={[bore * 1.25, 10, 10]} />
        <meshStandardMaterial color={cap} metalness={0.55} roughness={0.4} />
      </mesh>
      <mesh position={end}>
        <sphereGeometry args={[bore * 1.05, 10, 10]} />
        <meshStandardMaterial color={cap} metalness={0.55} roughness={0.4} />
      </mesh>
    </group>
  );
}

export function MotionRig({
  pose,
  children,
  structureVisible = true,
}: {
  pose: RigPose;
  children: ReactNode;
  /** When false, hide every rig mesh; bike/forces/children stay. */
  structureVisible?: boolean;
}) {
  const yaw = pose.yaw * DEG;
  // +pitch = nose up -> -Rx lifts +Z; -roll = right lean -> +Rz leans top toward -X (right).
  // Both front and rear bike segments are children of this single shared roll group.
  const pitch = rigPitchToThreeX(pose.pitch);
  const roll = rigRollToThreeZ(pose.roll);
  const pitchPin = rotateX([0, -0.02, -0.15], pitch);
  const rollPin = rotateZ([0.11, -0.015, 0.1], roll);
  const show = structureVisible;

  return (
    <group>
      <mesh position={[0, -0.385, 0]} receiveShadow visible={show}>
        <cylinderGeometry args={[0.15, 0.17, 0.028, 28]} />
        <meshStandardMaterial color="#1c1917" metalness={0.35} roughness={0.72} />
      </mesh>

      <group rotation={[0, yaw, 0]}>
        <mesh position={[0, -0.348, 0]} visible={show}>
          <cylinderGeometry args={[0.032, 0.036, 0.04, 16]} />
          <meshStandardMaterial color="#f59e0b" metalness={0.62} roughness={0.34} />
        </mesh>
        <mesh position={[0, -0.322, 0]} receiveShadow visible={show}>
          <cylinderGeometry args={[0.11, 0.11, 0.012, 24]} />
          <meshStandardMaterial color="#44403c" metalness={0.62} roughness={0.42} />
        </mesh>

        <Rail a={[-0.06, -0.308, -0.14]} b={[-0.06, -0.308, 0.14]} visible={show} />
        <Rail a={[0.06, -0.308, -0.14]} b={[0.06, -0.308, 0.14]} visible={show} />
        <Piston a={[0.078, -0.298, -0.26]} b={[0.078, -0.298, pose.surge]} barrel={0.11} visible={show} />

        <group position={[0, 0, pose.surge]}>
          <mesh position={[0, -0.298, 0]} castShadow visible={show}>
            <boxGeometry args={[0.16, 0.014, 0.1]} />
            <meshStandardMaterial color="#292524" metalness={0.55} roughness={0.46} />
          </mesh>
          <Rail a={[-0.12, -0.284, -0.035]} b={[0.12, -0.284, -0.035]} visible={show} />
          <Rail a={[-0.12, -0.284, 0.035]} b={[0.12, -0.284, 0.035]} visible={show} />
          <Piston a={[-0.2, -0.274, 0]} b={[pose.sway, -0.274, 0]} barrel={0.08} visible={show} />

          <group position={[pose.sway, 0, 0]}>
            <mesh position={[0, -0.274, 0]} visible={show}>
              <boxGeometry args={[0.09, 0.012, 0.12]} />
              <meshStandardMaterial color="#1c1917" metalness={0.55} roughness={0.46} />
            </mesh>
            <Piston
              a={[0, -0.355, 0]}
              b={[0, -0.135 + pose.heave, 0]}
              barrel={0.09}
              bore={0.016}
              rod={0.008}
              visible={show}
            />

            <group position={[0, pose.heave, 0]}>
              <mesh position={[0, -0.135, 0]} visible={show}>
                <boxGeometry args={[0.07, 0.016, 0.08]} />
                <meshStandardMaterial color="#44403c" metalness={0.6} roughness={0.4} />
              </mesh>
              <Piston
                a={[0, -0.18, -0.04]}
                b={pitchPin}
                barrel={0.06}
                bore={0.012}
                rod={0.006}
                visible={show}
              />

              <group rotation={[pitch, 0, 0]}>
                <mesh position={[0, -0.045, 0]} visible={show}>
                  <boxGeometry args={[0.05, 0.012, 0.2]} />
                  <meshStandardMaterial color="#292524" metalness={0.58} roughness={0.42} />
                </mesh>
                <Piston
                  a={[0.045, -0.09, 0.06]}
                  b={rollPin}
                  barrel={0.05}
                  bore={0.011}
                  rod={0.0055}
                  visible={show}
                />

                <group rotation={[0, 0, roll]}>
                  <mesh position={[0, DECK_CENTER_Y, 0.02]} receiveShadow visible={show}>
                    <boxGeometry args={[0.28, DECK_THICKNESS, 0.5]} />
                    <meshStandardMaterial color="#0c0a09" metalness={0.3} roughness={0.78} />
                  </mesh>
                  <group name="rider-eye" position={[0, 1.5, 0.16]} />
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
