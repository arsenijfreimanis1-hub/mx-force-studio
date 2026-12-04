"use client";

import { Suspense, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { Telemetry } from "@/lib/mxb/types";
import type { RigPose } from "@/lib/mxb/motion";
import { RiderBody } from "@/components/visualizer/motocross-bike";
import type { RiderPose } from "@/lib/mxb/rider";
import { MODEL_URL } from "@/components/inspect/parts";
import { DECK_TOP_Y } from "@/lib/mxb/bike";
import {
  computeBikeFrameHierarchy,
  EXC_STEERING_RAKE_RAD,
  FORK_HALF_SPACING_M,
  TRIPLE_CLAMP_OFFSET_M,
  TRIPLE_CLAMP_SPAN_M,
} from "@/lib/mxb/steering";

const WHEEL_MATERIALS = new Set(["Tyres", "Rims"]);
const CHASSIS_ONLY_MATERIALS = new Set([
  "Radiator",
  "Fuel_Tank",
  "Black_Seat",
  "Chain",
  "Exhaust",
  "Red_Reflector",
  "Steel",
]);
const FRONT_ONLY_MATERIALS = new Set(["Glass"]);

/** Nominal steering-head location in grounded EXC coordinates (meters). */
const EXC_HEAD_GROUND_Y = 0.96;
const EXC_HEAD_Z = 0.444;
const EXC_LOWER_FORK_GROUND_Y = 0.68;

type SplitBike = {
  chassis: THREE.Group;
  upperFront: THREE.Group;
  lowerFront: THREE.Group;
  headPivot: [number, number, number];
};

function materialName(mesh: THREE.Mesh): string {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return (mat && "name" in mat && mat.name) || mesh.name || "";
}

function buildSubMesh(
  source: THREE.Mesh,
  indices: number[],
  bakeMatrix: THREE.Matrix4,
): THREE.Mesh {
  const geom = source.geometry.clone();
  geom.setIndex(indices);
  geom.applyMatrix4(bakeMatrix);
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  const out = new THREE.Mesh(geom, source.material);
  out.castShadow = source.castShadow;
  out.receiveShadow = source.receiveShadow;
  return out;
}

/**
 * Center XZ, face +Z, undo kickstand lean, seat the chassis underside on the
 * narrow motion deck, and partition the GLB into:
 * - chassis (rear wheel, swingarm, frame, engine, tank, seat — rigidly coupled
 *   to the shared rig pivot so rear and front roll stay locked together),
 * - upperFront (triple clamps, bars, headlight, upper fork tubes), and
 * - lowerFront (front wheel, lower fork sliders)
 * both mounted in the real raked steering-head frame so steering yaws around
 * the inclined steering stem axis via the two-arm triple-clamp linkage.
 */
function prepareBike(source: THREE.Object3D): SplitBike {
  const root = source.clone(true);

  // Kickstand lean in the download (~6° toward -X when facing +Z).
  root.rotation.z = 0.11;

  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });

  const glass = meshes.find((m) => materialName(m) === "Glass");
  const seat = meshes.find((m) => materialName(m) === "Black_Seat");
  if (glass && seat) {
    root.updateMatrixWorld(true);
    const g = new THREE.Box3().setFromObject(glass).getCenter(new THREE.Vector3());
    const s = new THREE.Box3().setFromObject(seat).getCenter(new THREE.Vector3());
    const dir = new THREE.Vector3(g.x - s.x, 0, g.z - s.z);
    if (dir.lengthSq() > 1e-6) {
      root.rotation.y = -Math.atan2(dir.x, dir.z);
    }
  }

  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  // Ground tire bottoms at y=0 first so the chassis offset is measured cleanly.
  root.position.set(-center.x, -box.min.y, -center.z);
  root.updateMatrixWorld(true);

  let chassisMinY = Infinity;
  for (const mesh of meshes) {
    if (WHEEL_MATERIALS.has(materialName(mesh))) continue;
    const part = new THREE.Box3().setFromObject(mesh);
    if (part.min.y < chassisMinY) chassisMinY = part.min.y;
  }
  const yShift = Number.isFinite(chassisMinY) ? chassisMinY - DECK_TOP_Y : 0;
  if (yShift !== 0) {
    root.position.y -= yShift;
    root.updateMatrixWorld(true);
  }

  const headPivot: [number, number, number] = [0, EXC_HEAD_GROUND_Y - yShift, EXC_HEAD_Z];
  // Inverse of the steering-head transform (translate headPivot, then Rx(-rake))
  // so front meshes sit identically at steer=0 and yaw cleanly around the stem axis.
  const headMatrix = new THREE.Matrix4()
    .makeTranslation(headPivot[0], headPivot[1], headPivot[2])
    .multiply(new THREE.Matrix4().makeRotationX(-EXC_STEERING_RAKE_RAD));
  const invHeadMatrix = headMatrix.clone().invert();

  const chassis = new THREE.Group();
  const upperFront = new THREE.Group();
  const lowerFront = new THREE.Group();

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const centroid = new THREE.Vector3();

  for (const mesh of meshes) {
    const matName = materialName(mesh);
    const geom = mesh.geometry;
    const pos = geom.getAttribute("position");
    if (!pos) continue;

    const indexAttr = geom.getIndex();
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(pos.count / 3);
    const worldMat = mesh.matrixWorld;
    const frontMat = invHeadMatrix.clone().multiply(worldMat);

    if (CHASSIS_ONLY_MATERIALS.has(matName)) {
      const baked = geom.clone();
      baked.applyMatrix4(worldMat);
      const copy = new THREE.Mesh(baked, mesh.material);
      copy.castShadow = mesh.castShadow;
      copy.receiveShadow = mesh.receiveShadow;
      chassis.add(copy);
      continue;
    }

    if (FRONT_ONLY_MATERIALS.has(matName)) {
      const baked = geom.clone();
      baked.applyMatrix4(frontMat);
      const copy = new THREE.Mesh(baked, mesh.material);
      copy.castShadow = mesh.castShadow;
      copy.receiveShadow = mesh.receiveShadow;
      upperFront.add(copy);
      continue;
    }

    const rearIdx: number[] = [];
    const upperFrontIdx: number[] = [];
    const lowerFrontIdx: number[] = [];
    const isWheel = WHEEL_MATERIALS.has(matName);

    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      v0.fromBufferAttribute(pos, i0).applyMatrix4(worldMat);
      v1.fromBufferAttribute(pos, i1).applyMatrix4(worldMat);
      v2.fromBufferAttribute(pos, i2).applyMatrix4(worldMat);
      centroid.copy(v0).add(v1).add(v2).multiplyScalar(1 / 3);

      const yGround = centroid.y + yShift;
      const isFront = isWheel
        ? centroid.z > 0
        : centroid.z > 0.36 || (yGround > 1.03 && centroid.z > 0.14);

      if (!isFront) {
        rearIdx.push(i0, i1, i2);
      } else if (isWheel || yGround < EXC_LOWER_FORK_GROUND_Y) {
        lowerFrontIdx.push(i0, i1, i2);
      } else {
        upperFrontIdx.push(i0, i1, i2);
      }
    }

    if (rearIdx.length > 0) chassis.add(buildSubMesh(mesh, rearIdx, worldMat));
    if (upperFrontIdx.length > 0) upperFront.add(buildSubMesh(mesh, upperFrontIdx, frontMat));
    if (lowerFrontIdx.length > 0) lowerFront.add(buildSubMesh(mesh, lowerFrontIdx, frontMat));
  }

  return { chassis, upperFront, lowerFront, headPivot };
}

function TripleClampLinkage() {
  const halfSpan = TRIPLE_CLAMP_SPAN_M * 0.5;
  const xFork = FORK_HALF_SPACING_M;
  const zOffset = TRIPLE_CLAMP_OFFSET_M;
  const armLen = Math.hypot(xFork, zOffset);
  const armAngle = Math.atan2(zOffset, xFork);

  return (
    <group name="triple-clamp-linkage">
      {/* Steering stem along the real raked head-tube axis */}
      <mesh position={[0, 0, 0]}>
        <cylinderGeometry args={[0.014, 0.014, TRIPLE_CLAMP_SPAN_M + 0.03, 12]} />
        <meshStandardMaterial color="#d6d3d1" metalness={0.85} roughness={0.22} />
      </mesh>
      {/* Upper and lower two-arm triple-clamp bridges to left/right fork legs */}
      {[halfSpan, -halfSpan].map((y, idx) => (
        <group key={idx} position={[0, y, 0]}>
          <mesh position={[0, 0, 0]}>
            <cylinderGeometry args={[0.022, 0.022, 0.024, 14]} />
            <meshStandardMaterial color="#ea580c" metalness={0.7} roughness={0.28} />
          </mesh>
          <mesh position={[xFork * 0.5, 0, zOffset * 0.5]} rotation={[0, -armAngle, 0]}>
            <boxGeometry args={[armLen, 0.022, 0.028]} />
            <meshStandardMaterial color="#ea580c" metalness={0.7} roughness={0.28} />
          </mesh>
          <mesh position={[-xFork * 0.5, 0, zOffset * 0.5]} rotation={[0, armAngle, 0]}>
            <boxGeometry args={[armLen, 0.022, 0.028]} />
            <meshStandardMaterial color="#ea580c" metalness={0.7} roughness={0.28} />
          </mesh>
          <mesh position={[xFork, 0, zOffset]}>
            <cylinderGeometry args={[0.029, 0.029, 0.026, 14]} />
            <meshStandardMaterial color="#ea580c" metalness={0.7} roughness={0.28} />
          </mesh>
          <mesh position={[-xFork, 0, zOffset]}>
            <cylinderGeometry args={[0.029, 0.029, 0.026, 14]} />
            <meshStandardMaterial color="#ea580c" metalness={0.7} roughness={0.28} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function ExcMesh({
  steerRad,
  forkStrokeM,
}: {
  steerRad: number;
  forkStrokeM: number;
}) {
  const { scene } = useGLTF(MODEL_URL);
  const split = useMemo(() => prepareBike(scene), [scene]);

  return (
    <group name="bike-unified-frame">
      {/* Rear + main chassis rigidly attached to shared roll/pitch pivot */}
      <group name="bike-rear-chassis">
        <primitive object={split.chassis} />
      </group>
      {/* Raked steering head + two-arm triple-clamp linkage */}
      <group
        name="bike-front-steering-head"
        position={split.headPivot}
        rotation={[-EXC_STEERING_RAKE_RAD, 0, 0]}
      >
        <group name="bike-front-triple-clamps" rotation={[0, steerRad, 0]}>
          <TripleClampLinkage />
          <primitive object={split.upperFront} />
          {/* Lower fork sliders + front wheel telescope up along the real fork axis */}
          <group position={[0, forkStrokeM * 0.65, 0]}>
            <primitive object={split.lowerFront} />
          </group>
        </group>
      </group>
    </group>
  );
}

useGLTF.preload(MODEL_URL);

export function ExcBike({
  telemetry,
  pose,
  rider,
  engaged,
}: {
  telemetry: Telemetry;
  pose?: Pick<RigPose, "pitch" | "roll">;
  rider: RiderPose;
  engaged: boolean;
}) {
  const hierarchy = computeBikeFrameHierarchy(
    telemetry,
    pose ?? { pitch: telemetry.pitch, roll: telemetry.roll },
    engaged,
    EXC_STEERING_RAKE_RAD,
  );

  return (
    <group
      position={[0, -hierarchy.chassisSquatM, 0]}
      rotation={[hierarchy.chassisPitchTrimRad, 0, 0]}
    >
      <Suspense fallback={null}>
        <ExcMesh
          steerRad={hierarchy.steering.steerRad}
          forkStrokeM={hierarchy.forkStrokeM}
        />
      </Suspense>
      <RiderBody rider={rider} />
    </group>
  );
}
