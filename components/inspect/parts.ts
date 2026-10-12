import * as THREE from "three";

export const MODEL_URL = "/models/ktm-sx-250.glb";

/** Exported by `blender/ktm_sx250.py`; extras land on each node's userData. */
export type PartInfo = {
  id: string;
  label: string;
  assembly: string;
  material: string;
  spec: string;
  /** Width (left-right), height, length in millimeters. */
  sizeMm: [number, number, number];
};

export type PartNode = PartInfo & {
  object: THREE.Object3D;
  base: THREE.Vector3;
  offset: THREE.Vector3;
  materials: THREE.MeshStandardMaterial[];
};

export const ASSEMBLY_ORDER = [
  "Frame",
  "Subframe",
  "Bodywork",
  "Engine",
  "Front end",
  "Front wheel",
  "Rear suspension",
  "Drive",
  "Rear wheel",
];

export const BIKE_SPECS: { label: string; value: string }[] = [
  { label: "Wheelbase", value: "1493 mm" },
  { label: "Seat height", value: "958 mm" },
  { label: "Ground clearance", value: "359 mm" },
  { label: "Rake / trail", value: "26.1° / 116 mm" },
  { label: "Clamp offset", value: "22 mm" },
  { label: "Travel F / R", value: "310 / 300 mm" },
  { label: "Tires", value: "80/100-21, 110/90-19" },
  { label: "Dry weight", value: "99.4 kg" },
];

function readVec3(value: unknown): THREE.Vector3 {
  if (Array.isArray(value) && value.length === 3) {
    return new THREE.Vector3(Number(value[0]), Number(value[1]), Number(value[2]));
  }
  return new THREE.Vector3();
}

export function collectParts(root: THREE.Object3D): PartNode[] {
  const parts: PartNode[] = [];
  root.traverse((object) => {
    const data = object.userData as Record<string, unknown>;
    if (typeof data.part_id !== "string") return;
    const materials: THREE.MeshStandardMaterial[] = [];
    object.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const source = child.material as THREE.MeshStandardMaterial;
      const own = source.clone();
      own.side = THREE.DoubleSide;
      child.material = own;
      materials.push(own);
    });
    const size = Array.isArray(data.size_mm) ? data.size_mm.map(Number) : [0, 0, 0];
    parts.push({
      id: data.part_id,
      label: String(data.label ?? data.part_id),
      assembly: String(data.assembly ?? "Other"),
      material: String(data.material ?? ""),
      spec: String(data.spec ?? ""),
      sizeMm: [size[0] ?? 0, size[1] ?? 0, size[2] ?? 0],
      object,
      base: object.position.clone(),
      offset: readVec3(data.explode),
      materials,
    });
  });
  return parts;
}

const SELECT_COLOR = new THREE.Color("#38bdf8");
const NO_GLOW = new THREE.Color(0, 0, 0);

export function applyLook(
  parts: PartNode[],
  look: { selected: string | null; hovered: string | null; hidden: Set<string>; ghost: boolean },
) {
  for (const part of parts) {
    part.object.visible = !look.hidden.has(part.assembly);
    const isSelected = part.id === look.selected;
    const isHovered = part.id === look.hovered;
    const faded = look.ghost && look.selected !== null && !isSelected;
    for (const mat of part.materials) {
      mat.emissive.copy(isSelected || isHovered ? SELECT_COLOR : NO_GLOW);
      mat.emissiveIntensity = isSelected ? 0.55 : isHovered ? 0.22 : 0;
      mat.transparent = faded;
      mat.opacity = faded ? 0.14 : 1;
      mat.depthWrite = !faded;
      mat.needsUpdate = true;
    }
  }
}

export function applyExplode(parts: PartNode[], amount: number) {
  for (const part of parts) {
    part.object.position.copy(part.base).addScaledVector(part.offset, amount);
  }
}

export function partIdFor(object: THREE.Object3D | null): string | null {
  let node: THREE.Object3D | null = object;
  while (node) {
    const id = (node.userData as Record<string, unknown>).part_id;
    if (typeof id === "string") return id;
    node = node.parent;
  }
  return null;
}
