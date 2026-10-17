"use client";

import { Suspense, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { Telemetry } from "@/lib/mxb/types";
import { RiderBody } from "@/components/visualizer/motocross-bike";
import type { RiderPose } from "@/lib/mxb/rider";
import { MODEL_URL } from "@/components/inspect/parts";
import { DECK_TOP_Y } from "@/lib/mxb/bike";

const WHEEL_MATERIALS = new Set(["Tyres", "Rims"]);

function materialName(mesh: THREE.Mesh): string {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return (mat && "name" in mat && mat.name) || mesh.name || "";
}

/**
 * Center XZ, face +Z, undo kickstand lean, then seat the chassis underside on
 * the narrow motion deck. Tires hang beside the plate — the deck is too narrow
 * for wheel contact.
 */
function prepareBike(source: THREE.Object3D): THREE.Object3D {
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
  if (Number.isFinite(chassisMinY)) {
    root.position.y -= chassisMinY - DECK_TOP_Y;
    root.updateMatrixWorld(true);
  }

  return root;
}

function ExcMesh() {
  const { scene } = useGLTF(MODEL_URL);
  const root = useMemo(() => prepareBike(scene), [scene]);
  return <primitive object={root} />;
}

useGLTF.preload(MODEL_URL);

export function ExcBike({
  telemetry,
  rider,
  engaged,
}: {
  telemetry: Telemetry;
  rider: RiderPose;
  engaged: boolean;
}) {
  const suspFront = engaged ? telemetry.suspLength[0] : 0.205;
  const suspRear = engaged ? telemetry.suspLength[1] : 0.208;
  const forkTravel = Math.max(0, 0.31 - suspFront);
  const shockTravel = Math.max(0, 0.315 - suspRear);
  // Whole-chassis squash — this GLB has no separable fork/swingarm.
  const squat = (forkTravel * 0.35 + shockTravel * 0.4) * 0.55;
  const chassisPitch = (shockTravel - forkTravel) * 0.35;

  return (
    <group position={[0, -squat, 0]} rotation={[chassisPitch, 0, 0]}>
      <Suspense fallback={null}>
        <ExcMesh />
      </Suspense>
      <RiderBody rider={rider} />
    </group>
  );
}
