import * as THREE from "three";

/** Sketchfab KTM 450 EXC by Motocross 3D (@mx-3d), CC BY. */
export const MODEL_URL = "/models/ktm-450-exc.glb";

export const MODEL_CREDIT = {
  title: "KTM 450 EXC",
  author: "Motocross 3D (@mx-3d)",
  url: "https://sketchfab.com/3d-models/ktm-450-exc-d4a99a39c0ff48378ba47af8f8b74dea",
  license: "CC Attribution",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
};

export type PartInfo = {
  id: string;
  label: string;
  assembly: string;
  material: string;
  spec: string;
  /** Width, height, length in millimeters. */
  sizeMm: [number, number, number];
};

export type PartNode = PartInfo & {
  object: THREE.Object3D;
  base: THREE.Vector3;
  offset: THREE.Vector3;
  materials: THREE.MeshStandardMaterial[];
};

type PartMeta = {
  label: string;
  assembly: string;
  material: string;
  spec: string;
};

/** Sketchfab export is one mesh per material. Friendly names + assemblies. */
const MATERIAL_META: Record<string, PartMeta> = {
  Glass: {
    label: "Lens glass",
    assembly: "Bodywork",
    material: "Clear plastic / glass",
    spec: "Headlight / indicator lens",
  },
  Orange_Plastics: {
    label: "Orange plastics",
    assembly: "Bodywork",
    material: "Orange polypropylene",
    spec: "Fenders, shrouds, and side panels",
  },
  Dark_Plastics: {
    label: "Dark plastics",
    assembly: "Bodywork",
    material: "Black polypropylene",
    spec: "Airbox covers, guards, and dark body panels",
  },
  Fuel_Tank: {
    label: "Fuel tank",
    assembly: "Bodywork",
    material: "Polyethylene tank",
    spec: "Fuel tank shell",
  },
  Black_Seat: {
    label: "Seat",
    assembly: "Bodywork",
    material: "Seat foam and cover",
    spec: "Rider seat",
  },
  Red_Reflector: {
    label: "Reflector",
    assembly: "Bodywork",
    material: "Red reflector",
    spec: "Rear reflector",
  },
  Radiator: {
    label: "Radiators",
    assembly: "Cooling",
    material: "Aluminum radiator",
    spec: "Cooling cores beside the frame",
  },
  Tyres: {
    label: "Tires",
    assembly: "Wheels",
    material: "Rubber",
    spec: "Front and rear knobby tires",
  },
  Rims: {
    label: "Rims and spokes",
    assembly: "Wheels",
    material: "Aluminum rim",
    spec: "Wheels, hubs, and spokes",
  },
  Orange_Metal: {
    label: "Orange metal",
    assembly: "Chassis",
    material: "Powder-coated / anodized orange metal",
    spec: "Frame and orange metal hardware",
  },
  Steel: {
    label: "Steel parts",
    assembly: "Chassis",
    material: "Steel",
    spec: "Steel brackets and hardware",
  },
  Dull_Aluminium: {
    label: "Dull aluminum",
    assembly: "Chassis",
    material: "Dull aluminum",
    spec: "Cast and milled aluminum parts",
  },
  Shiny_Aluminium: {
    label: "Shiny aluminum",
    assembly: "Chassis",
    material: "Polished aluminum",
    spec: "Bright aluminum parts and fasteners",
  },
  Dark_Metal: {
    label: "Dark metal",
    assembly: "Chassis",
    material: "Dark coated metal",
    spec: "Engine cases and dark metal housings",
  },
  Shock_Metal: {
    label: "Shock and linkage",
    assembly: "Suspension",
    material: "Shock body metal",
    spec: "Rear shock, spring and linkage metal",
  },
  Exhaust: {
    label: "Exhaust",
    assembly: "Exhaust",
    material: "Exhaust steel / aluminum",
    spec: "Header and silencer",
  },
  Chain: {
    label: "Chain",
    assembly: "Drive",
    material: "Steel chain",
    spec: "Drive chain",
  },
  Black: {
    label: "Black trim",
    assembly: "Controls",
    material: "Black plastic / rubber",
    spec: "Grips, boots, and small black trim",
  },
};

export const ASSEMBLY_ORDER = [
  "Bodywork",
  "Chassis",
  "Cooling",
  "Suspension",
  "Wheels",
  "Drive",
  "Exhaust",
  "Controls",
];

/** Published-class numbers for a KTM 450 EXC–class bike. This art model is roughly that size. */
export const BIKE_SPECS: { label: string; value: string }[] = [
  { label: "Model", value: "KTM 450 EXC" },
  { label: "Source", value: "Sketchfab · mx-3d" },
  { label: "License", value: "CC BY" },
  { label: "Meshes", value: "18 material groups" },
  { label: "Triangles", value: "~125k" },
];

function slug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function materialName(mesh: THREE.Mesh): string {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return (mat && "name" in mat && mat.name) || mesh.name || "Part";
}

function metaFor(name: string): PartMeta {
  if (MATERIAL_META[name]) return MATERIAL_META[name];
  return {
    label: name.replace(/_/g, " "),
    assembly: "Other",
    material: name.replace(/_/g, " "),
    spec: "Imported mesh group",
  };
}

/** Sit the bike on y=0 and center it in XZ. Returns the grounded root. */
export function groundAndCenter(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= box.min.y;
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root);
}

/**
 * Collect selectable parts. Prefers Blender `part_id` extras when present;
 * otherwise treats each mesh (Sketchfab material group) as one part.
 */
export function collectParts(root: THREE.Object3D): PartNode[] {
  const box = groundAndCenter(root);
  const bikeCenter = box.getCenter(new THREE.Vector3());
  const tagged: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (typeof (object.userData as { part_id?: unknown }).part_id === "string") tagged.push(object);
  });

  const sources: THREE.Object3D[] =
    tagged.length > 0
      ? tagged
      : (() => {
          const meshes: THREE.Mesh[] = [];
          root.traverse((object) => {
            if (object instanceof THREE.Mesh) meshes.push(object);
          });
          return meshes;
        })();

  const parts: PartNode[] = [];
  for (const object of sources) {
    const data = object.userData as Record<string, unknown>;
    const matName =
      typeof data.part_id === "string"
        ? String(data.label ?? data.part_id)
        : materialName(object as THREE.Mesh);
    const key = typeof data.part_id === "string" ? String(data.part_id) : slug(materialName(object as THREE.Mesh));
    const meta =
      typeof data.part_id === "string"
        ? {
            label: String(data.label ?? key),
            assembly: String(data.assembly ?? "Other"),
            material: String(data.material ?? ""),
            spec: String(data.spec ?? ""),
          }
        : metaFor(materialName(object as THREE.Mesh));

    const materials: THREE.MeshStandardMaterial[] = [];
    const visit = object instanceof THREE.Mesh ? [object] : [];
    if (!(object instanceof THREE.Mesh)) {
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) visit.push(child);
      });
    }
    for (const child of visit) {
      child.castShadow = true;
      child.receiveShadow = true;
      const source = child.material as THREE.MeshStandardMaterial;
      const own = source.clone();
      if ("side" in own) own.side = THREE.DoubleSide;
      child.material = own;
      materials.push(own);
    }

    object.updateWorldMatrix(true, false);
    const partBox = new THREE.Box3().setFromObject(object);
    const size = partBox.getSize(new THREE.Vector3());
    const center = partBox.getCenter(new THREE.Vector3());
    let offset: THREE.Vector3;
    if (Array.isArray(data.explode) && data.explode.length === 3) {
      offset = new THREE.Vector3(Number(data.explode[0]), Number(data.explode[1]), Number(data.explode[2]));
    } else {
      offset = center.clone().sub(bikeCenter);
      if (offset.lengthSq() < 1e-6) offset.set(0, 0.35, 0);
      offset.normalize().multiplyScalar(0.55 + Math.min(0.45, size.length() * 0.15));
      // Bias a little upward so grounded parts lift off the floor.
      offset.y += 0.12;
    }

    data.part_id = key;
    data.label = meta.label;
    data.assembly = meta.assembly;

    parts.push({
      id: key,
      label: meta.label,
      assembly: meta.assembly,
      material: meta.material || matName,
      spec: meta.spec,
      sizeMm: [Math.round(size.x * 1000), Math.round(size.y * 1000), Math.round(size.z * 1000)],
      object,
      base: object.position.clone(),
      offset,
      materials,
    });
  }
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
