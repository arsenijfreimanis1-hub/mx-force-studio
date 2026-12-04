/**
 * Honda CRF 450 by Jacobdesigns, CC BY.
 * The GLB is one named mesh group per part — see scripts/prepare-crf.mjs.
 */

export const MODEL_URL = "/models/honda-crf-450.glb?v=crf-4";

export const MODEL_CREDIT = {
  title: "Honda CRF 450",
  author: "Jacobdesigns",
  url: "https://sketchfab.com/3d-models/free-honda-crf-450-c80f0e732e844580af412958c9d67315",
  license: "CC Attribution",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
} as const;

export const EXC_ASSEMBLIES = [
  "Bodywork",
  "Chassis",
  "Cooling",
  "Suspension",
  "Wheels",
  "Brakes",
  "Drive",
  "Exhaust",
  "Electronics",
  "Controls",
] as const;

export type PartFinish =
  | "nardo"
  | "frame"
  | "metal"
  | "chrome"
  | "rubber"
  | "seat"
  | "black"
  | "exhaust"
  | "spring"
  | "chain";

type PartMeta = {
  label: string;
  assembly: (typeof EXC_ASSEMBLIES)[number];
  material: string;
  spec: string;
  finish: PartFinish;
  steer: boolean;
};

export const CRF_PARTS: Record<string, PartMeta> = {
  front_fender: { label: "Front fender", assembly: "Bodywork", material: "Gloss Nardo", spec: "Front fender", finish: "nardo", steer: true },
  rear_fender: { label: "Rear fender", assembly: "Bodywork", material: "Gloss Nardo", spec: "Rear fender", finish: "nardo", steer: false },
  shroud_l: { label: "Left shroud", assembly: "Bodywork", material: "Gloss Nardo", spec: "Left radiator shroud", finish: "nardo", steer: false },
  shroud_r: { label: "Right shroud", assembly: "Bodywork", material: "Gloss Nardo", spec: "Right radiator shroud", finish: "nardo", steer: false },
  front_plate: { label: "Front number plate", assembly: "Bodywork", material: "Gloss Nardo", spec: "Front number plate", finish: "nardo", steer: true },
  number_l: { label: "Left number plate", assembly: "Bodywork", material: "Gloss Nardo", spec: "Left side number plate", finish: "nardo", steer: false },
  number_r: { label: "Right number plate", assembly: "Bodywork", material: "Gloss Nardo", spec: "Right side number plate", finish: "nardo", steer: false },
  side_panel_l: { label: "Left side panel", assembly: "Bodywork", material: "Black plastic", spec: "Left side panel", finish: "black", steer: false },
  side_panel_r: { label: "Right side panel", assembly: "Bodywork", material: "Black plastic", spec: "Right side panel", finish: "black", steer: false },
  fuel_tank: { label: "Fuel tank", assembly: "Bodywork", material: "Gloss Nardo", spec: "Fuel tank shell", finish: "nardo", steer: false },
  fuel_cap: { label: "Fuel cap", assembly: "Bodywork", material: "Gloss Nardo", spec: "Filler cap", finish: "nardo", steer: false },
  seat: { label: "Seat", assembly: "Bodywork", material: "Seat cover", spec: "Rider seat", finish: "seat", steer: false },
  airbox: { label: "Airbox", assembly: "Bodywork", material: "Black plastic", spec: "Airbox", finish: "black", steer: false },
  bash_guard: { label: "Bash guard", assembly: "Bodywork", material: "Black plastic", spec: "Skid plate", finish: "black", steer: false },
  mud_flap: { label: "Mud flap", assembly: "Bodywork", material: "Black plastic", spec: "Rear mud flap", finish: "black", steer: false },
  frame_main: { label: "Main frame", assembly: "Chassis", material: "Frame", spec: "Main chassis spars", finish: "frame", steer: false },
  subframe: { label: "Subframe", assembly: "Chassis", material: "Frame", spec: "Rear subframe", finish: "frame", steer: false },
  steering_head: { label: "Steering head", assembly: "Chassis", material: "Frame", spec: "Head tube", finish: "frame", steer: false },
  motor_mounts: { label: "Motor mounts", assembly: "Chassis", material: "Frame", spec: "Engine mounts", finish: "frame", steer: false },
  frame_bolts: { label: "Frame bolts", assembly: "Chassis", material: "Steel", spec: "Frame fasteners", finish: "metal", steer: false },
  radiator_l: { label: "Left radiator", assembly: "Cooling", material: "Aluminum", spec: "Left radiator", finish: "metal", steer: false },
  radiator_r: { label: "Right radiator", assembly: "Cooling", material: "Aluminum", spec: "Right radiator", finish: "metal", steer: false },
  radiator_hose: { label: "Radiator hoses", assembly: "Cooling", material: "Rubber hose", spec: "Coolant hoses", finish: "black", steer: false },
  fork_l: { label: "Left fork", assembly: "Suspension", material: "Fork tube", spec: "Left upper fork", finish: "metal", steer: true },
  fork_r: { label: "Right fork", assembly: "Suspension", material: "Fork tube", spec: "Right upper fork", finish: "metal", steer: true },
  fork_lower_l: { label: "Left fork lower", assembly: "Suspension", material: "Fork slider", spec: "Left lower fork", finish: "metal", steer: true },
  fork_lower_r: { label: "Right fork lower", assembly: "Suspension", material: "Fork slider", spec: "Right lower fork", finish: "metal", steer: true },
  fork_lug_l: { label: "Left fork lug", assembly: "Suspension", material: "Fork lug", spec: "Left axle lug", finish: "metal", steer: true },
  fork_lug_r: { label: "Right fork lug", assembly: "Suspension", material: "Fork lug", spec: "Right axle lug", finish: "metal", steer: true },
  fork_guard_l: { label: "Left fork guard", assembly: "Suspension", material: "Gloss Nardo", spec: "Left fork guard", finish: "nardo", steer: true },
  fork_guard_r: { label: "Right fork guard", assembly: "Suspension", material: "Gloss Nardo", spec: "Right fork guard", finish: "nardo", steer: true },
  triple_clamp: { label: "Triple clamp", assembly: "Suspension", material: "Carbon", spec: "Upper triple clamp", finish: "frame", steer: true },
  lower_clamp: { label: "Lower clamp", assembly: "Suspension", material: "Carbon", spec: "Lower triple clamp", finish: "frame", steer: true },
  swingarm: { label: "Swingarm", assembly: "Suspension", material: "Aluminum", spec: "Rear swingarm", finish: "metal", steer: false },
  chain_slider: { label: "Chain slider", assembly: "Suspension", material: "Plastic", spec: "Swingarm slider", finish: "black", steer: false },
  linkage: { label: "Linkage", assembly: "Suspension", material: "Steel", spec: "Shock linkage", finish: "metal", steer: false },
  rear_shock: { label: "Rear shock", assembly: "Suspension", material: "Shock body", spec: "Rear shock", finish: "metal", steer: false },
  shock_spring: { label: "Shock spring", assembly: "Suspension", material: "Spring steel", spec: "Rear spring", finish: "spring", steer: false },
  tyre_front: { label: "Front tire", assembly: "Wheels", material: "Rubber", spec: "Front tire", finish: "rubber", steer: true },
  tyre_rear: { label: "Rear tire", assembly: "Wheels", material: "Rubber", spec: "Rear tire", finish: "rubber", steer: false },
  wheel_front: { label: "Front wheel", assembly: "Wheels", material: "Aluminum", spec: "Front rim, spokes, and axle", finish: "chrome", steer: true },
  wheel_rear: { label: "Rear wheel", assembly: "Wheels", material: "Aluminum", spec: "Rear rim, spokes, and axle", finish: "chrome", steer: false },
  disc_front: { label: "Front brake disc", assembly: "Brakes", material: "Steel", spec: "Front disc", finish: "metal", steer: true },
  disc_rear: { label: "Rear brake disc", assembly: "Brakes", material: "Steel", spec: "Rear disc", finish: "metal", steer: false },
  caliper_front: { label: "Front caliper", assembly: "Brakes", material: "Metal", spec: "Front brake caliper", finish: "metal", steer: true },
  caliper_rear: { label: "Rear caliper", assembly: "Brakes", material: "Metal", spec: "Rear brake caliper", finish: "metal", steer: false },
  front_brake_line: { label: "Front brake line", assembly: "Brakes", material: "Hose", spec: "Front brake hose", finish: "black", steer: true },
  rear_brake_line: { label: "Rear brake line", assembly: "Brakes", material: "Hose", spec: "Rear brake hose", finish: "black", steer: false },
  chain: { label: "Chain", assembly: "Drive", material: "Steel chain", spec: "Drive chain", finish: "chain", steer: false },
  sprocket_front: { label: "Front sprocket", assembly: "Drive", material: "Steel", spec: "Countershaft sprocket", finish: "chrome", steer: false },
  sprocket_rear: { label: "Rear sprocket", assembly: "Drive", material: "Steel", spec: "Rear sprocket", finish: "chrome", steer: false },
  exhaust: { label: "Exhaust", assembly: "Exhaust", material: "Exhaust", spec: "Silencer", finish: "exhaust", steer: false },
  header: { label: "Header pipe", assembly: "Exhaust", material: "Exhaust", spec: "Header tube", finish: "exhaust", steer: false },
  heat_shield: { label: "Heat shield", assembly: "Exhaust", material: "Exhaust", spec: "Heat shield", finish: "exhaust", steer: false },
  exhaust_mount: { label: "Exhaust mounts", assembly: "Exhaust", material: "Steel", spec: "Header mounts", finish: "metal", steer: false },
  engine: { label: "Engine", assembly: "Chassis", material: "Engine cases", spec: "Engine", finish: "metal", steer: false },
  engine_cover: { label: "Engine covers", assembly: "Chassis", material: "Engine cases", spec: "Covers and side cases", finish: "metal", steer: false },
  electronics: { label: "Electronics", assembly: "Electronics", material: "Plastic", spec: "Electrical box", finish: "black", steer: false },
  handlebar: { label: "Handlebar", assembly: "Controls", material: "Aluminum", spec: "Handlebar", finish: "black", steer: true },
  grip_l: { label: "Left grip", assembly: "Controls", material: "Rubber", spec: "Left grip", finish: "black", steer: true },
  grip_r: { label: "Throttle grip", assembly: "Controls", material: "Rubber", spec: "Right grip, twists with the throttle", finish: "black", steer: true },
  clutch_lever: { label: "Clutch lever", assembly: "Controls", material: "Metal", spec: "Left lever", finish: "black", steer: true },
  brake_lever: { label: "Front brake lever", assembly: "Controls", material: "Metal", spec: "Right lever", finish: "black", steer: true },
  bar_pad: { label: "Bar pad", assembly: "Controls", material: "Foam", spec: "Bar pad", finish: "black", steer: true },
  clutch_perch: { label: "Clutch perch", assembly: "Controls", material: "Metal", spec: "Clutch perch", finish: "black", steer: true },
  shift_lever: { label: "Gear shifter", assembly: "Controls", material: "Steel", spec: "OEM shift lever", finish: "metal", steer: false },
  rear_brake_pedal: { label: "Rear brake pedal", assembly: "Controls", material: "Steel", spec: "OEM rear brake pedal", finish: "metal", steer: false },
  footpegs: { label: "Footpegs", assembly: "Controls", material: "Steel", spec: "Footpeg bar", finish: "metal", steer: false },
  engine_bay: {
    label: "Engine bay",
    assembly: "Chassis",
    material: "Carbon",
    spec: "Carbon shell in place of the engine",
    finish: "frame",
    steer: false,
  },
};

/** Built in the garage, not stored in the GLB. */
export const RUNTIME_PART_IDS = ["engine_bay"] as const;

export const ALL_PART_IDS = Object.keys(CRF_PARTS);

export const STEER_PART_IDS = ALL_PART_IDS.filter((id) => CRF_PARTS[id].steer);

export function slug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function partMeta(id: string): PartMeta {
  const known = CRF_PARTS[id];
  if (known) return known;
  return {
    label: id.replace(/_/g, " "),
    assembly: "Chassis",
    material: "Imported mesh",
    spec: "Imported mesh group",
    finish: "metal",
    steer: false,
  };
}

/**
 * What the cradle shows before anyone presses Reveal: carbon frame, Nardo
 * plastics, bars, and the upper forks. Wheels and the motor stay off so the
 * chassis can sit in the jaws.
 */
export const DEFAULT_VISIBLE_PARTS = [
  "frame_main",
  "subframe",
  "steering_head",
  "motor_mounts",
  "frame_bolts",
  "seat",
  "fuel_tank",
  "fuel_cap",
  "front_fender",
  "rear_fender",
  "shroud_l",
  "shroud_r",
  "front_plate",
  "number_l",
  "number_r",
  "side_panel_l",
  "side_panel_r",
  "airbox",
  "bash_guard",
  "mud_flap",
  "handlebar",
  "grip_l",
  "grip_r",
  "clutch_lever",
  "brake_lever",
  "bar_pad",
  "clutch_perch",
  "shift_lever",
  "rear_brake_pedal",
  "fork_l",
  "fork_r",
  "fork_guard_l",
  "fork_guard_r",
  "triple_clamp",
  "lower_clamp",
  "footpegs",
  "engine_bay",
] as const;

export const DEFAULT_HIDDEN_PARTS = ALL_PART_IDS.filter(
  (id) => !(DEFAULT_VISIBLE_PARTS as readonly string[]).includes(id),
);

/**
 * Whole-chassis squat from fork/shock length.
 * The GLB is a static-sag pose, so motion is the delta from rest.
 * Pitch trim is capped so suspension compression never double-counts into a stoppie.
 */
export function chassisSquat(frontLengthM: number, rearLengthM: number, engaged: boolean) {
  const restFront = 0.205;
  const restRear = 0.208;
  if (!engaged) return { squat: 0, pitch: 0 };
  const suspFront = Number.isFinite(frontLengthM) ? frontLengthM : restFront;
  const suspRear = Number.isFinite(rearLengthM) ? rearLengthM : restRear;
  const forkTravel = Math.max(0, restFront - suspFront);
  const shockTravel = Math.max(0, restRear - suspRear);
  const squat = Math.min(0.07, (forkTravel * 0.35 + shockTravel * 0.4) * 0.55);
  const pitch = Math.max(-0.045, Math.min(0.045, (shockTravel - forkTravel) * 0.35));
  return { squat, pitch };
}

export function parseHiddenParts(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

/** Bump the key when the part ids change so a saved KTM list cannot hide the CRF. */
export const HIDDEN_PARTS_KEY = "mxb-exc-parts-hidden-v12";

export function loadHiddenParts(): string[] {
  if (typeof localStorage === "undefined") return [...DEFAULT_HIDDEN_PARTS];
  const raw = localStorage.getItem(HIDDEN_PARTS_KEY);
  if (raw == null) {
    saveHiddenParts([...DEFAULT_HIDDEN_PARTS]);
    return [...DEFAULT_HIDDEN_PARTS];
  }
  return parseHiddenParts(raw);
}

export function saveHiddenParts(ids: string[]) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(HIDDEN_PARTS_KEY, JSON.stringify(ids));
}
