"use client";

import { Suspense, memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { MutableRefObject, ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { InnerStage } from "@/components/visualizer/inner-stage";
import { FrameCradles, MotionDeck } from "@/components/visualizer/motion-deck";
import { CRADLE_PAD_Y, RUBBER_CRUSH } from "@/lib/mxb/exc-mount";
import { MxRider } from "@/components/visualizer/mx-rider";
import { FRAME_CENTER_Y } from "@/components/visualizer/motocross-bike";
import { garageTextures } from "@/components/visualizer/garage-textures";
import {
  EXC_ASSEMBLIES,
  MODEL_URL,
  STEER_PART_IDS,
  chassisSquat,
  partMeta,
} from "@/lib/mxb/exc-parts";
import { NARDO } from "@/lib/mxb/finish";
import { frameAt } from "@/lib/mxb/reveal";
import {
  CRF_STEERING_RAKE_RAD,
  FORK_LOWER_SET,
  computeSteeringLinkage,
  measureForkRakeRad,
} from "@/lib/mxb/steering";
import type { Telemetry } from "@/lib/mxb/types";
import type { FrameTravel, Pose6 } from "@/lib/mxb/motion";

export type ExcPartInfo = {
  id: string;
  label: string;
  assembly: string;
};

type RigPart = ExcPartInfo & { objects: THREE.Object3D[] };

type ExcRig = {
  root: THREE.Object3D;
  parts: RigPart[];
  seals: THREE.Object3D[];
  chain: THREE.Object3D[];
  frameMat: THREE.MeshPhysicalMaterial | null;
  carbonMix: { value: number };
  steer: THREE.Group;
  /** Unsprung lower-fork + front-wheel group telescoping along the raked fork axis. */
  forkLower: THREE.Group;
  /** Measured head-tube / fork rake angle (rad). */
  rakeRad: number;
  /** Yaw that squares the bars to the bike at plugin steer 0. */
  restYaw: number;
  clutch: THREE.Group;
  frontBrake: THREE.Group;
  rearBrake: THREE.Group;
  shifter: THREE.Group;
  throttle: THREE.Group;
  tubes: { id: string; group: THREE.Group }[];
  bulbs: { mat: THREE.MeshStandardMaterial; light: THREE.PointLight; mesh: THREE.Mesh }[];
};

const TRIM_SWAP = new Set(["rear_fender", "mud_flap"]);

function applyFinishes(root: THREE.Object3D, carbonMix: { value: number }) {
  const textures = typeof document === "undefined" ? null : garageTextures();
  const nardo = new THREE.MeshPhysicalMaterial({
    color: NARDO,
    metalness: 0.08,
    roughness: 0.16,
    clearcoat: 0.92,
    clearcoatRoughness: 0.07,
    side: THREE.DoubleSide,
  });
  const black = new THREE.MeshStandardMaterial({
    color: "#141414",
    metalness: 0.06,
    roughness: 0.42,
    side: THREE.DoubleSide,
  });
  const metal = new THREE.MeshStandardMaterial({
    color: "#8d8a86",
    metalness: 0.78,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: "#c5c8cc",
    metalness: 1,
    roughness: 0.16,
    side: THREE.DoubleSide,
  });
  const rubber = new THREE.MeshStandardMaterial({
    color: "#141414",
    metalness: 0,
    roughness: 0.96,
    side: THREE.DoubleSide,
  });
  const seat = new THREE.MeshStandardMaterial({
    color: "#101010",
    metalness: 0.02,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const exhaust = new THREE.MeshStandardMaterial({
    color: "#8a5a3c",
    metalness: 0.72,
    roughness: 0.32,
    side: THREE.DoubleSide,
  });
  const spring = new THREE.MeshStandardMaterial({
    color: "#9a2c24",
    metalness: 0.55,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });
  const chain = new THREE.MeshStandardMaterial({
    color: "#2a2a2e",
    metalness: 0.82,
    roughness: 0.36,
    side: THREE.DoubleSide,
  });
  const grip = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    map: textures?.grip ?? null,
    roughness: 0.94,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  grip.customProgramCacheKey = () => "crf-grip-waffle";
  grip.onBeforeCompile = (shader) => {
    shader.uniforms.gripScale = { value: 6 };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "varying vec3 vGripPos;\nvarying vec3 vGripNormal;\n#include <common>")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n\tvGripPos = position;\n\tvGripNormal = normalize(normal);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "uniform float gripScale;\nvarying vec3 vGripPos;\nvarying vec3 vGripNormal;\n#include <common>",
      )
      .replace(
        "#include <map_fragment>",
        `vec3 gripBlend = abs(normalize(vGripNormal));
        gripBlend = pow(gripBlend, vec3(4.0));
        gripBlend /= gripBlend.x + gripBlend.y + gripBlend.z;
        vec3 gripP = vGripPos * gripScale;
        vec4 sampledDiffuseColor = texture2D(map, gripP.yz) * gripBlend.x
          + texture2D(map, gripP.xz) * gripBlend.y
          + texture2D(map, gripP.xy) * gripBlend.z;
        diffuseColor *= sampledDiffuseColor;`,
      );
  };
  const frame = new THREE.MeshPhysicalMaterial({
    color: "#8a8784",
    map: textures?.polishedCarbon ?? null,
    metalness: 0.84,
    roughness: 0.36,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.35,
    side: THREE.DoubleSide,
  });
  frame.customProgramCacheKey = () => "crf-frame-carbon-triplanar";
  frame.onBeforeCompile = (shader) => {
    shader.uniforms.carbonMix = carbonMix;
    shader.uniforms.carbonScale = { value: 70 };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "varying vec3 vCarbonPos;\nvarying vec3 vCarbonNormal;\n#include <common>")
      .replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\n\tvCarbonNormal = normalize(mat3(modelMatrix) * objectNormal);",
      )
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n\tvCarbonPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "uniform float carbonMix;\nuniform float carbonScale;\nvarying vec3 vCarbonPos;\nvarying vec3 vCarbonNormal;\n#include <common>",
      )
      .replace(
        "#include <map_fragment>",
        `vec3 carbonBlend = abs(normalize(vCarbonNormal));
        carbonBlend = pow(carbonBlend, vec3(4.0));
        carbonBlend /= carbonBlend.x + carbonBlend.y + carbonBlend.z;
        vec3 carbonP = vCarbonPos * carbonScale;
        vec4 sampledDiffuseColor = texture2D(map, carbonP.yz) * carbonBlend.x
          + texture2D(map, carbonP.xz) * carbonBlend.y
          + texture2D(map, carbonP.xy) * carbonBlend.z;
        sampledDiffuseColor = mix(vec4(1.0), sampledDiffuseColor, carbonMix);
        diffuseColor *= sampledDiffuseColor;`,
      );
  };

  const byFinish = {
    nardo,
    frame,
    metal,
    chrome,
    rubber,
    seat,
    black,
    exhaust,
    spring,
    chain,
  };

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const id = String(mesh.userData.partId || "");
    if (id === "grip_l" || id === "grip_r") {
      mesh.material = grip;
      return;
    }
    const finish = mesh.userData.finish as keyof typeof byFinish | undefined;
    mesh.material = byFinish[finish ?? "metal"];
  });
  return frame;
}

function paintFrame(mat: THREE.MeshPhysicalMaterial, mix: number) {
  const steel = new THREE.Color("#8a8784");
  const coated = new THREE.Color("#e6e6e6");
  mat.color.copy(steel).lerp(coated, mix);
  mat.metalness = THREE.MathUtils.lerp(0.86, 0.22, mix);
  mat.roughness = THREE.MathUtils.lerp(0.34, 0.45, mix);
  mat.clearcoat = mix;
  mat.clearcoatRoughness = 0.06;
}

function rememberRest(root: THREE.Object3D) {
  root.traverse((object) => {
    if (!object.userData.partId) return;
    object.userData.rest = object.position.clone();
    object.userData.restQuat = object.quaternion.clone();
  });
}

function hingeAt(mesh: THREE.Mesh, pivotWorld: THREE.Vector3) {
  const parent = mesh.parent;
  if (!parent) return new THREE.Group();
  const hinge = new THREE.Group();
  hinge.name = `${mesh.name || "part"}_hinge`;
  parent.add(hinge);
  parent.updateMatrixWorld(true);
  hinge.position.copy(parent.worldToLocal(pivotWorld.clone()));
  hinge.updateMatrixWorld(true);
  hinge.attach(mesh);
  return hinge;
}

function inboardPoint(mesh: THREE.Mesh) {
  mesh.updateWorldMatrix(true, false);
  const box = new THREE.Box3().setFromObject(mesh);
  const center = box.getCenter(new THREE.Vector3());
  return box.clampPoint(new THREE.Vector3(0, center.y, center.z), new THREE.Vector3());
}

function firstMesh(byId: Map<string, RigPart>, id: string) {
  const mesh = byId.get(id)?.objects.find((object): object is THREE.Mesh => (object as THREE.Mesh).isMesh);
  return mesh ?? null;
}

function worldCenter(objects: THREE.Object3D[]) {
  const box = new THREE.Box3();
  for (const object of objects) box.expandByObject(object);
  return box.isEmpty() ? null : box.getCenter(new THREE.Vector3());
}

function partCenter(byId: Map<string, RigPart>, ids: string[]) {
  return worldCenter(ids.flatMap((id) => byId.get(id)?.objects ?? []));
}

function nearestVertex(mesh: THREE.Mesh, target: THREE.Vector3) {
  const pos = mesh.geometry.getAttribute("position");
  const v = new THREE.Vector3();
  const best = new THREE.Vector3();
  let bestD = Infinity;
  mesh.updateWorldMatrix(true, false);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    const d = v.distanceToSquared(target);
    if (d < bestD) {
      bestD = d;
      best.copy(v);
    }
  }
  return best;
}

/** Parent the tube on the fitting it plugs into, so scaling it retracts into that root. */
function anchorTube(id: string, meshes: THREE.Object3D[], anchor: THREE.Vector3) {
  const first = meshes[0];
  const parent = first.parent;
  if (!parent) return null;
  let rootPoint = anchor;
  const mesh = meshes.find((object): object is THREE.Mesh => (object as THREE.Mesh).isMesh);
  if (mesh) rootPoint = nearestVertex(mesh, anchor);
  const group = new THREE.Group();
  group.name = `${id}_root`;
  parent.add(group);
  parent.updateMatrixWorld(true);
  group.position.copy(parent.worldToLocal(rootPoint.clone()));
  group.updateMatrixWorld(true);
  for (const object of meshes) group.attach(object);
  return group;
}

const TUBE_ANCHORS: Record<string, string[]> = {
  front_brake_line: ["handlebar", "brake_lever"],
  rear_brake_line: ["rear_brake_pedal", "footpegs"],
  radiator_hose: ["radiator_l", "radiator_r", "engine"],
  header: ["engine", "engine_cover"],
};

/**
 * Carbon shell that follows the frame spars around the engine bay.
 * It stays inside the rails and closes the top, instead of a box wider than the chassis.
 */
function buildEngineBay(root: THREE.Object3D, byId: Map<string, RigPart>, material: THREE.Material) {
  const engine = [...(byId.get("engine")?.objects ?? []), ...(byId.get("engine_cover")?.objects ?? [])];
  const box = new THREE.Box3();
  for (const object of engine) box.expandByObject(object);
  if (box.isEmpty()) return;
  const points: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  for (const id of ["frame_main"]) {
    for (const object of byId.get(id)?.objects ?? []) {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) continue;
      const pos = mesh.geometry.getAttribute("position");
      mesh.updateWorldMatrix(true, false);
      for (let i = 0; i < pos.count; i += 2) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        if (v.y > 0.02 && v.y < 0.58) points.push(v.clone());
      }
    }
  }
  const z0 = box.min.z - 0.015;
  const z1 = box.max.z + 0.03;
  const stations: { z: number; half: number; top: number; bot: number }[] = [];
  const slices = 9;
  for (let i = 0; i <= slices; i++) {
    const z = z0 + ((z1 - z0) * i) / slices;
    const band = points.filter((point) => Math.abs(point.z - z) < 0.045 && Math.abs(point.x) > 0.02);
    if (band.length < 6) continue;
    const top = Math.max(...band.map((point) => point.y));
    const bot = Math.min(...band.map((point) => point.y));
    const xs = band.map((point) => Math.abs(point.x)).sort((a, b) => a - b);
    const outer = xs[Math.min(xs.length - 1, Math.floor(xs.length * 0.72))];
    stations.push({
      z,
      half: Math.min(0.086, Math.max(0.045, outer * 0.78)),
      top: Math.min(top - 0.004, 0.52),
      bot: Math.max(bot + 0.004, 0.03),
    });
  }
  if (stations.length < 2) return;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const corner = (station: (typeof stations)[number], x: number, y: number) =>
    new THREE.Vector3(x * station.half, y === 1 ? station.top : station.bot, station.z);
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    const start = positions.length / 3;
    const n = new THREE.Vector3().crossVectors(b.clone().sub(a), d.clone().sub(a)).normalize();
    if (!Number.isFinite(n.x)) return;
    for (const p of [a, b, c, d]) positions.push(p.x, p.y, p.z);
    for (let i = 0; i < 4; i++) normals.push(n.x, n.y, n.z);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  };
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i];
    const b = stations[i + 1];
    quad(corner(a, -1, 0), corner(b, -1, 0), corner(b, -1, 1), corner(a, -1, 1));
    quad(corner(a, 1, 1), corner(b, 1, 1), corner(b, 1, 0), corner(a, 1, 0));
    quad(corner(a, -1, 1), corner(b, -1, 1), corner(b, 1, 1), corner(a, 1, 1));
    quad(corner(a, 1, 0), corner(b, 1, 0), corner(b, -1, 0), corner(a, -1, 0));
  }
  const cap = (station: (typeof stations)[number], sign: 1 | -1) => {
    const bl = corner(station, -1, 0);
    const br = corner(station, 1, 0);
    const tr = corner(station, 1, 1);
    const tl = corner(station, -1, 1);
    if (sign > 0) quad(bl, br, tr, tl);
    else quad(br, bl, tl, tr);
  };
  cap(stations[0], -1);
  cap(stations[stations.length - 1], 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  const bayCenter = geo.boundingBox?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3();
  geo.translate(-bayCenter.x, -bayCenter.y, -bayCenter.z);
  const shell = new THREE.Mesh(geo, material);
  shell.position.copy(bayCenter);
  shell.castShadow = true;
  shell.receiveShadow = true;
  root.add(shell);
  byId.set("engine_bay", {
    id: "engine_bay",
    label: "Engine bay",
    assembly: "Chassis",
    objects: [shell],
  });
}

function barEnds(mesh: THREE.Mesh, space: THREE.Object3D) {
  const pos = mesh.geometry.getAttribute("position");
  const v = new THREE.Vector3();
  const left = new THREE.Vector3();
  const right = new THREE.Vector3();
  let minX = Infinity;
  let maxX = -Infinity;
  mesh.updateWorldMatrix(true, false);
  space.updateWorldMatrix(true, false);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    const local = space.worldToLocal(v.clone());
    if (local.x < minX) {
      minX = local.x;
      left.copy(local);
    }
    if (local.x > maxX) {
      maxX = local.x;
      right.copy(local);
    }
  }
  return { left, right };
}

function widestBar(byId: Map<string, RigPart>) {
  let best: THREE.Mesh | null = null;
  let span = 0;
  for (const object of byId.get("handlebar")?.objects ?? []) {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) continue;
    const box = new THREE.Box3().setFromObject(mesh);
    const width = box.max.x - box.min.x;
    if (width > span) {
      span = width;
      best = mesh;
    }
  }
  return best;
}

function mountControls(
  root: THREE.Object3D,
  byId: Map<string, RigPart>,
  frameMat: THREE.Material | null,
) {
  const pivot = new THREE.Group();
  pivot.name = "steerPivot";
  const steer = new THREE.Group();
  steer.name = "steer";
  const forkLower = new THREE.Group();
  forkLower.name = "forkLower";
  root.add(pivot);
  pivot.add(steer);
  steer.add(forkLower);
  root.updateMatrixWorld(true);

  const head =
    partCenter(byId, ["steering_head", "triple_clamp", "lower_clamp"]) ??
    new THREE.Vector3(0, 0.78, 0.38);
  const upperFork = partCenter(byId, ["fork_l", "fork_r"]);
  const lowerFork = partCenter(byId, ["fork_lower_l", "fork_lower_r"]);
  const rakeRad = measureForkRakeRad(upperFork, lowerFork, CRF_STEERING_RAKE_RAD);

  // Tilt the steering pivot to the real CRF head-tube rake BEFORE attaching parts
  // so every mesh keeps its exact zero-offset rest pose and steers around the true stem.
  head.x = 0;
  pivot.position.copy(root.worldToLocal(head.clone()));
  pivot.rotation.set(-rakeRad, 0, 0);
  pivot.updateMatrixWorld(true);

  for (const id of STEER_PART_IDS) {
    const objects = byId.get(id)?.objects ?? [];
    const target = FORK_LOWER_SET.has(id) ? forkLower : steer;
    for (const object of objects) target.attach(object);
  }

  let restYaw = 0;
  const bar = widestBar(byId);
  steer.updateMatrixWorld(true);
  if (bar) {
    const ends = barEnds(bar, steer);
    restYaw = -Math.atan2(ends.right.z - ends.left.z, ends.right.x - ends.left.x);
  }
  steer.rotation.y = restYaw;
  steer.updateMatrixWorld(true);

  const clutchMesh = firstMesh(byId, "clutch_lever");
  const brakeMesh = firstMesh(byId, "brake_lever");
  const grip = firstMesh(byId, "grip_r");
  const clutch = clutchMesh ? hingeAt(clutchMesh, inboardPoint(clutchMesh)) : new THREE.Group();
  const frontBrake = brakeMesh ? hingeAt(brakeMesh, inboardPoint(brakeMesh)) : new THREE.Group();
  const throttle = grip ? hingeAt(grip, inboardPoint(grip)) : new THREE.Group();
  if (!clutchMesh) steer.add(clutch);
  if (!brakeMesh) steer.add(frontBrake);
  if (!grip) steer.add(throttle);

  buildEngineBay(root, byId, frameMat ?? new THREE.MeshStandardMaterial({ color: "#1a1a1a" }));
  const shiftMesh = firstMesh(byId, "shift_lever");
  const pedalMesh = firstMesh(byId, "rear_brake_pedal");
  const shifter = shiftMesh ? hingeAt(shiftMesh, inboardPoint(shiftMesh)) : new THREE.Group();
  const rearBrake = pedalMesh ? hingeAt(pedalMesh, inboardPoint(pedalMesh)) : new THREE.Group();

  const tubes: { id: string; group: THREE.Group }[] = [];
  for (const [id, anchors] of Object.entries(TUBE_ANCHORS)) {
    const meshes = byId.get(id)?.objects ?? [];
    const anchor = partCenter(byId, anchors);
    if (!meshes.length || !anchor) continue;
    const group = anchorTube(id, meshes, anchor);
    if (group) tubes.push({ id, group });
  }

  return { steer, forkLower, rakeRad, restYaw, clutch, frontBrake, rearBrake, shifter, throttle, tubes };
}

function prepareExcBike(source: THREE.Object3D): ExcRig {
  const root = source.clone(true);
  const carbonMix = { value: 1 };
  const frameMat = applyFinishes(root, carbonMix);

  const byId = new Map<string, RigPart>();
  const seals: THREE.Object3D[] = [];
  const chain: THREE.Object3D[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const id = String(mesh.userData.partId || mesh.name || "");
    if (!id) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (id === "fuel_seal") {
      seals.push(mesh);
      mesh.visible = false;
      return;
    }
    if (id === "clutch_line" || id === "bar_cable" || id === "loom" || id === "chain_guide") {
      mesh.parent?.remove(mesh);
      return;
    }
    if (id === "chain") chain.push(mesh);
    const meta = partMeta(id);
    const part = byId.get(id);
    if (part) part.objects.push(mesh);
    else byId.set(id, { id, label: meta.label, assembly: meta.assembly, objects: [mesh] });
  });

  const controls = mountControls(root, byId, frameMat);
  const order = new Map(EXC_ASSEMBLIES.map((name, index) => [name, index]));
  const parts = [...byId.values()].sort((a, b) => {
    const ao = order.get(a.assembly as (typeof EXC_ASSEMBLIES)[number]) ?? 99;
    const bo = order.get(b.assembly as (typeof EXC_ASSEMBLIES)[number]) ?? 99;
    if (ao !== bo) return ao - bo;
    return a.label.localeCompare(b.label);
  });
  rememberRest(root);
  if (frameMat) paintFrame(frameMat, 1);
  const bulbs = placeBulbs(root, byId);
  return { root, parts, seals, chain, frameMat, carbonMix, bulbs, ...controls };
}

function placeBulbs(root: THREE.Object3D, byId: Map<string, RigPart>) {
  const front = partCenter(byId, ["front_plate"]) ?? new THREE.Vector3(0, 0.85, 0.55);
  front.z += 0.035;
  const tail = partCenter(byId, ["rear_fender"]) ?? new THREE.Vector3(0, 0.62, -0.85);
  tail.y -= 0.04;
  tail.z -= 0.02;
  return [front, tail].map((position) => {
    const mat = new THREE.MeshStandardMaterial({
      color: "#1a1a1a",
      emissive: "#fff1cc",
      emissiveIntensity: 0,
      roughness: 0.2,
    });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.015, 16, 12), mat);
    bulb.position.copy(position);
    bulb.visible = false;
    const light = new THREE.PointLight("#fff1cc", 0, 2.6, 2);
    light.position.copy(position);
    root.add(bulb, light);
    return { mat, light, mesh: bulb };
  });
}

function showObject(object: THREE.Object3D, id: string, hidden: boolean, trimmed: boolean) {
  const variant = String(object.userData.variant || "full");
  if (variant === "cut") {
    object.visible = trimmed && !hidden;
    return;
  }
  if (variant === "full" && TRIM_SWAP.has(id)) {
    object.visible = !trimmed && !hidden;
    return;
  }
  object.visible = !hidden;
}

function ExcMesh({
  telemetryRef,
  liveRef,
  hiddenIds,
  onParts,
  revealing,
  revealStartRef,
  trimmed,
  pov,
  onRevealDone,
  lightsOn,
  lightDim,
  lightTemp,
  filmTimeRef,
}: {
  telemetryRef: MutableRefObject<Telemetry>;
  liveRef: MutableRefObject<boolean>;
  hiddenIds: string[];
  onParts: (parts: ExcPartInfo[]) => void;
  revealing: boolean;
  revealStartRef: MutableRefObject<number>;
  trimmed: boolean;
  pov: boolean;
  onRevealDone: (hidden: string[]) => void;
  lightsOn: boolean;
  lightDim: number;
  lightTemp: number;
  filmTimeRef?: MutableRefObject<number | null>;
}) {
  const gltf = useGLTF(MODEL_URL);
  const rig = useMemo(() => prepareExcBike(gltf.scene), [gltf.scene]);
  const chassis = useRef<THREE.Group>(null);
  const reported = useRef(false);
  const done = useRef(false);
  const invalidate = useThree((state) => state.invalidate);
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls as { target: THREE.Vector3; update?: () => void } | null);
  const hidden = useMemo(() => new Set(hiddenIds), [hiddenIds]);
  const eye = useRef(new THREE.Vector3());
  const look = useRef(new THREE.Vector3());
  const nudge = useRef(new THREE.Vector3());
  const gear = useRef(0);
  const kick = useRef(0);
  const lightCold = useRef(new THREE.Color("#b7d4ff"));
  const lightWarm = useRef(new THREE.Color("#ffc14a"));

  const paintBulbs = () => {
    lightCold.current.set("#b7d4ff");
    lightWarm.current.set("#ffc14a");
    lightCold.current.lerp(lightWarm.current, lightTemp);
    for (const bulb of rig.bulbs) {
      bulb.mat.emissive.copy(lightCold.current);
      bulb.mat.emissiveIntensity = lightsOn ? 0.4 + lightDim * 2.6 : 0;
      bulb.mesh.visible = lightsOn;
      bulb.light.color.copy(lightCold.current);
      bulb.light.intensity = lightsOn ? lightDim * 7 : 0;
    }
  };

  useEffect(() => {
    if (reported.current) return;
    reported.current = true;
    onParts(rig.parts.map(({ id, label, assembly }) => ({ id, label, assembly })));
  }, [onParts, rig.parts]);

  useEffect(() => {
    return () => {
      for (const bulb of rig.bulbs) {
        bulb.mesh.geometry.dispose();
        bulb.mat.dispose();
      }
    };
  }, [rig]);

  useEffect(() => {
    if (revealing) done.current = false;
  }, [revealing]);

  useLayoutEffect(() => {
    if (revealing) return;
    for (const part of rig.parts) {
      const hide = hidden.has(part.id);
      for (const object of part.objects) showObject(object, part.id, hide, trimmed);
    }
    for (const seal of rig.seals) seal.visible = trimmed && !hidden.has("fuel_tank");
    if (rig.frameMat) {
      rig.carbonMix.value = 1;
      paintFrame(rig.frameMat, 1);
    }
    paintBulbs();
    invalidate();
  }, [hidden, invalidate, revealing, rig, trimmed, lightsOn, lightDim, lightTemp]);

  useFrame((state, dt) => {
    const node = chassis.current;
    if (!node) {
      state.gl.render(state.scene, state.camera);
      return;
    }
    try {
    const tel = telemetryRef.current;
    const filmT = filmTimeRef?.current;
    const elapsed = filmT != null ? filmT : (performance.now() - revealStartRef.current) / 1000;
    const shot = revealing ? frameAt(elapsed) : null;
    if (!shot) {
      const { squat, pitch } = chassisSquat(tel.suspLength[0], tel.suspLength[1], liveRef.current);
      node.position.y = -squat;
      node.rotation.x = pitch;
    } else {
      node.position.y = 0;
      node.rotation.x = 0;
    }
    const linkage = computeSteeringLinkage(shot ? 0 : tel.steer, tel.suspLength[0], {
      rakeRad: rig.rakeRad,
    });
    rig.steer.rotation.y = rig.restYaw + linkage.steerRad;
    rig.forkLower.position.y = shot || !liveRef.current ? 0 : linkage.forkStrokeM * 0.65;
    if (tel.gear !== gear.current) {
      kick.current = Math.sign(tel.gear - gear.current) * 0.55;
      gear.current = tel.gear;
    }
    kick.current *= Math.exp(-Math.min(0.05, dt) * 10);

    const hiddenNow = shot ? new Set(shot.hidden) : hidden;
    const trimmedNow = shot ? shot.trimmed : trimmed;
    for (const part of rig.parts) {
      const off = shot?.motion[part.id];
      const hide = hiddenNow.has(part.id);
      for (const object of part.objects) {
        const rest = object.userData.rest as THREE.Vector3 | undefined;
        const restQuat = object.userData.restQuat as THREE.Quaternion | undefined;
        if (rest) object.position.copy(rest);
        if (restQuat) object.quaternion.copy(restQuat);
        if (off) {
          nudge.current.set(off.x, off.y, off.z);
          object.position.add(nudge.current);
        }
        if (part.id === "engine_bay") {
          const bay = shot ? shot.bay : hiddenNow.has("engine") ? 1 : 0;
          object.visible = bay > 0.02 && hiddenNow.has("engine");
          object.scale.setScalar(bay > 0.02 ? bay : 1);
          continue;
        }
        showObject(object, part.id, hide, trimmedNow);
      }
    }
    for (const tube of rig.tubes) {
      const scale = shot?.peel[tube.id] ?? 1;
      tube.group.scale.setScalar(scale);
    }
    // Hands and feet track the input directly, in the same frame it arrives.
    rig.clutch.rotation.x = tel.clutch * 0.7;
    rig.frontBrake.rotation.x = tel.frontBrake * 0.7;
    rig.throttle.rotation.x = -tel.throttle * 1.15;
    rig.rearBrake.rotation.x = tel.rearBrake * 0.5;
    rig.shifter.rotation.x = -kick.current;
    paintBulbs();
    if (shot) {
      for (const object of rig.chain) {
        nudge.current.set(shot.chain.x, shot.chain.y, shot.chain.z);
        object.position.add(nudge.current);
        object.rotateZ(shot.chain.roll);
      }
    }
    for (const seal of rig.seals) seal.visible = trimmedNow && !hiddenNow.has("fuel_tank");

    const mix = shot ? shot.carbon : 1;
    if (rig.frameMat && rig.carbonMix.value !== mix) {
      rig.carbonMix.value = mix;
      paintFrame(rig.frameMat, mix);
    }

    if (shot && !pov) {
      rig.root.updateWorldMatrix(true, false);
      eye.current.fromArray(shot.shot.eye).applyMatrix4(rig.root.matrixWorld);
      look.current.fromArray(shot.shot.target).applyMatrix4(rig.root.matrixWorld);
      camera.position.copy(eye.current);
      if (controls) {
        controls.target.copy(look.current);
        controls.update?.();
      }
      camera.lookAt(look.current);
      if (shot.done && !done.current) {
        done.current = true;
        controls?.update?.();
        onRevealDone(shot.hidden);
      }
    }
    } catch (err) {
      console.error(err);
    }
    // A positive useFrame priority skips the default draw, so this callback has to render.
    state.gl.render(state.scene, state.camera);
  }, 1);

  return (
    <group ref={chassis}>
      <primitive object={rig.root} />
    </group>
  );
}

useGLTF.preload(MODEL_URL);

function YOffset({
  base,
  extraRef,
  children,
}: {
  base: number;
  extraRef?: MutableRefObject<number>;
  children: ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const node = ref.current;
    if (!node) return;
    node.position.y = base + (extraRef?.current ?? 0);
  });
  return <group ref={ref}>{children}</group>;
}

export const ExcBike = memo(function ExcBike({
  telemetryRef,
  liveRef,
  padActiveRef,
  poseRef,
  travelRef,
  hiddenIds,
  onParts,
  showRider = true,
  pov = false,
  revealing = false,
  revealStartRef,
  trimmed = false,
  onRevealDone,
  lightsOn = false,
  lightDim = 0.7,
  lightTemp = 0.55,
  bare = false,
  liftRef,
  capsRef,
  filmTimeRef,
}: {
  telemetryRef: MutableRefObject<Telemetry>;
  liveRef: MutableRefObject<boolean>;
  padActiveRef: MutableRefObject<boolean>;
  poseRef: MutableRefObject<Pose6>;
  travelRef: MutableRefObject<FrameTravel>;
  hiddenIds: string[];
  onParts: (parts: ExcPartInfo[]) => void;
  showRider?: boolean;
  pov?: boolean;
  revealing?: boolean;
  revealStartRef: MutableRefObject<number>;
  trimmed?: boolean;
  onRevealDone: (hidden: string[]) => void;
  lightsOn?: boolean;
  lightDim?: number;
  lightTemp?: number;
  /** Bike only, with no cradle or motion stage under it. */
  bare?: boolean;
  liftRef?: MutableRefObject<number>;
  capsRef?: MutableRefObject<number>;
  filmTimeRef?: MutableRefObject<number | null>;
}) {
  const idleStart = useRef(0);
  const mesh = (
    <Suspense fallback={null}>
      <ExcMesh
        telemetryRef={telemetryRef}
        liveRef={liveRef}
        hiddenIds={hiddenIds}
        onParts={onParts}
        revealing={revealing}
        revealStartRef={revealStartRef ?? idleStart}
        trimmed={trimmed}
        pov={pov}
        onRevealDone={onRevealDone}
        lightsOn={lightsOn}
        lightDim={lightDim}
        lightTemp={lightTemp}
        filmTimeRef={filmTimeRef}
      />
    </Suspense>
  );
  if (bare) {
    return (
      <YOffset base={0} extraRef={liftRef}>
        {mesh}
      </YOffset>
    );
  }
  return (
    <group position={[0, FRAME_CENTER_Y, 0]}>
      {revealing ? null : <MotionDeck />}
      <InnerStage poseRef={poseRef} travelRef={travelRef}>
        <group>
          {revealing ? null : <FrameCradles openRef={capsRef} />}
          <YOffset base={CRADLE_PAD_Y - RUBBER_CRUSH} extraRef={liftRef}>
            {mesh}
            {showRider && !revealing ? (
              <MxRider
                telemetryRef={telemetryRef}
                liveRef={liveRef}
                padActiveRef={padActiveRef}
                hideHelmet={pov}
              />
            ) : null}
          </YOffset>
        </group>
      </InnerStage>
    </group>
  );
});
