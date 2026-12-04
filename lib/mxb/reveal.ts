/**
 * One-shot strip of the CRF. Times are seconds from the start of Reveal.
 * Camera eyes and targets are in the grounded bike frame: +Z forward, +X
 * rider right, Y up from the lowest frame vertex.
 */

export const REVEAL_SECONDS = 24.2;

/** The three bike films, in timeline order. The sim clip is separate. */
export const FILM_CLIPS = [
  { id: "front", file: "crf-front.webm", start: 0, end: 7.2 },
  { id: "rear", file: "crf-rear.webm", start: 7.2, end: 18 },
  { id: "finish", file: "crf-finish.webm", start: 18, end: REVEAL_SECONDS },
] as const;

export type Shot = {
  eye: [number, number, number];
  target: [number, number, number];
};

export type Vec3 = { x: number; y: number; z: number };

/** Hoses and pipes retract into the fitting they plug into, instead of sliding off sideways. */
export const TUBE_PARTS = ["front_brake_line", "rear_brake_line", "radiator_hose", "header"] as const;

export type RevealFrame = {
  hidden: string[];
  motion: Record<string, Vec3>;
  /** 1 is intact, 0 has retracted into the fitting. */
  peel: Record<string, number>;
  chain: Vec3 & { roll: number };
  trimmed: boolean;
  /** 0 is bare steel, 1 is polished carbon. */
  carbon: number;
  /** 0 hides the engine-bay cover, 1 is the cover fully in place. */
  bay: number;
  shot: Shot;
  done: boolean;
};

const KEYS: { t: number; shot: Shot }[] = [
  { t: 0, shot: { eye: [4.4, 1.45, 0.6], target: [0, 0.52, 0] } },
  { t: 1.0, shot: { eye: [4.4, 1.45, 0.6], target: [0, 0.52, 0] } },
  { t: 1.7, shot: { eye: [3.6, 1.25, 2.8], target: [0, 0.42, 0.5] } },
  { t: 2.5, shot: { eye: [3.6, 1.25, 2.8], target: [0, 0.42, 0.5] } },
  { t: 3.2, shot: { eye: [3.4, 1.55, 2.5], target: [0, 0.55, 0.45] } },
  { t: 4.4, shot: { eye: [3.4, 1.55, 2.5], target: [0, 0.55, 0.45] } },
  { t: 5.1, shot: { eye: [3.2, 2.35, 2.7], target: [0, 0.5, 0.5] } },
  { t: 6.0, shot: { eye: [3.2, 2.35, 2.7], target: [0, 0.5, 0.5] } },
  { t: 7.2, shot: { eye: [4.2, 1.4, 0.3], target: [0, 0.45, -0.15] } },
  { t: 8.0, shot: { eye: [4.2, 1.35, -0.35], target: [0, 0.4, -0.3] } },
  { t: 8.8, shot: { eye: [4.2, 1.35, -0.35], target: [0, 0.4, -0.3] } },
  { t: 9.5, shot: { eye: [3.8, 1.2, -2.7], target: [0, 0.28, -0.7] } },
  { t: 10.3, shot: { eye: [3.8, 1.2, -2.7], target: [0, 0.28, -0.7] } },
  { t: 11.0, shot: { eye: [4.0, 1.45, -0.55], target: [0, 0.45, -0.25] } },
  { t: 12.1, shot: { eye: [4.0, 1.45, -0.55], target: [0, 0.45, -0.25] } },
  { t: 12.7, shot: { eye: [4.0, 1.2, -1.7], target: [0, 0.28, -0.45] } },
  { t: 13.5, shot: { eye: [4.0, 1.2, -1.7], target: [0, 0.28, -0.45] } },
  { t: 13.9, shot: { eye: [2.6, 1.5, -3.9], target: [0, 0.36, -0.35] } },
  { t: 14.3, shot: { eye: [0.15, 1.65, -4.5], target: [0, 0.42, -0.12] } },
  { t: 14.7, shot: { eye: [-3.1, 1.55, -2.5], target: [0, 0.48, -0.08] } },
  { t: 15.05, shot: { eye: [-4.6, 1.55, 0.9], target: [0, 0.5, 0] } },
  { t: 16.65, shot: { eye: [-4.5, 1.5, 1.05], target: [0, 0.48, 0.04] } },
  { t: 18.0, shot: { eye: [-4.8, 1.7, 2.4], target: [0, 0.52, 0] } },
  { t: 19.9, shot: { eye: [-4.8, 1.7, 2.4], target: [0, 0.52, 0] } },
  { t: 20.6, shot: { eye: [-3.8, 1.35, 1.9], target: [0, 0.5, 0.05] } },
  { t: 22.6, shot: { eye: [-3.8, 1.35, 1.9], target: [0, 0.5, 0.05] } },
  { t: 24.2, shot: { eye: [-4.6, 1.6, 2.9], target: [0, 0.5, 0] } },
];

type Drop = {
  t: number;
  dur: number;
  parts: string[];
  chain?: boolean;
  trim?: boolean;
};

/** Parts the camera takes off, in order. Directions are bike-local. */
export const REVEAL_DROPS: Drop[] = [
  { t: 2.0, dur: 0.5, parts: ["tyre_front", "wheel_front", "disc_front"] },
  { t: 3.5, dur: 0.45, parts: ["fork_guard_l", "fork_guard_r"] },
  { t: 3.95, dur: 0.45, parts: ["front_brake_line"] },
  {
    t: 5.4,
    dur: 0.55,
    parts: ["fork_lower_l", "fork_lower_r", "fork_lug_l", "fork_lug_r", "caliper_front"],
  },
  { t: 8.3, dur: 0.5, parts: ["chain"], chain: true },
  {
    t: 9.8,
    dur: 0.5,
    parts: ["tyre_rear", "wheel_rear", "disc_rear", "sprocket_rear", "caliper_rear"],
  },
  { t: 11.25, dur: 0.4, parts: ["rear_brake_line"] },
  { t: 11.65, dur: 0.45, parts: ["rear_shock", "shock_spring", "linkage"] },
  { t: 13.0, dur: 0.5, parts: ["swingarm", "chain_slider"] },
  { t: 15.15, dur: 0.55, parts: ["exhaust", "heat_shield", "header", "exhaust_mount"] },
  { t: 15.75, dur: 0.4, parts: ["electronics"] },
  { t: 16.2, dur: 0.5, parts: ["radiator_l", "radiator_r", "radiator_hose"] },
  { t: 16.75, dur: 0.55, parts: ["engine", "engine_cover", "sprocket_front"] },
  {
    t: 19.1,
    dur: 0.7,
    trim: true,
    parts: ["fuel_cap", "front_fender", "front_plate"],
  },
];

const DROP_DIR: Record<string, [number, number, number]> = {
  tyre_front: [0, -0.55, 0.04],
  wheel_front: [0, -0.55, 0.04],
  disc_front: [0, -0.55, 0.04],
  fork_guard_l: [-0.28, 0.05, 0.06],
  fork_guard_r: [0.28, 0.05, 0.06],
  front_brake_line: [0.22, -0.12, 0.1],
  fork_lower_l: [0, -0.48, 0],
  fork_lower_r: [0, -0.48, 0],
  fork_lug_l: [0, -0.48, 0],
  fork_lug_r: [0, -0.48, 0],
  caliper_front: [0, -0.48, 0],
  tyre_rear: [0, -0.5, -0.04],
  wheel_rear: [0, -0.5, -0.04],
  disc_rear: [0, -0.5, -0.04],
  sprocket_rear: [0.16, -0.4, -0.04],
  caliper_rear: [-0.16, -0.35, -0.04],
  rear_brake_line: [-0.22, -0.08, -0.06],
  rear_shock: [0.04, 0.38, 0.02],
  shock_spring: [0.06, 0.42, 0],
  linkage: [0, -0.22, -0.12],
  swingarm: [0, -0.18, -0.38],
  chain_slider: [0.12, -0.12, -0.2],
  exhaust: [-0.42, 0.06, -0.1],
  heat_shield: [-0.28, 0.1, 0.02],
  electronics: [-0.3, 0.08, 0],
  radiator_l: [-0.32, 0.04, 0.04],
  radiator_r: [0.32, 0.04, 0.04],
  radiator_hose: [-0.2, 0.1, 0.02],
  engine: [0, -0.36, 0],
  engine_cover: [-0.32, 0, 0],
  sprocket_front: [0.2, -0.16, 0],
  fuel_cap: [0, 0.24, 0],
  header: [-0.48, 0.04, 0],
  exhaust_mount: [-0.22, -0.08, 0],
  front_fender: [0, 0.1, 0.36],
  front_plate: [0, 0.22, 0.18],
};

function smooth(u: number) {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
}

function shotAt(t: number): Shot {
  if (t <= KEYS[0].t) return KEYS[0].shot;
  const last = KEYS[KEYS.length - 1];
  if (t >= last.t) return last.shot;
  for (let i = 0; i < KEYS.length - 1; i++) {
    const a = KEYS[i];
    const b = KEYS[i + 1];
    if (t < a.t || t > b.t) continue;
    const u = smooth((t - a.t) / (b.t - a.t));
    return {
      eye: [
        a.shot.eye[0] + (b.shot.eye[0] - a.shot.eye[0]) * u,
        a.shot.eye[1] + (b.shot.eye[1] - a.shot.eye[1]) * u,
        a.shot.eye[2] + (b.shot.eye[2] - a.shot.eye[2]) * u,
      ],
      target: [
        a.shot.target[0] + (b.shot.target[0] - a.shot.target[0]) * u,
        a.shot.target[1] + (b.shot.target[1] - a.shot.target[1]) * u,
        a.shot.target[2] + (b.shot.target[2] - a.shot.target[2]) * u,
      ],
    };
  }
  return last.shot;
}

const CARBON_START = 20.9;
const CARBON_END = 22.6;
const BAY_START = 18.8;
const BAY_END = 20.4;

export function frameAt(t: number): RevealFrame {
  const time = Math.max(0, t);
  const hidden: string[] = [];
  const motion: Record<string, Vec3> = {};
  const peel: Record<string, number> = {};
  let chain: RevealFrame["chain"] = { x: 0, y: 0, z: 0, roll: 0 };
  let trimmed = false;

  for (const drop of REVEAL_DROPS) {
    const u = (time - drop.t) / drop.dur;
    if (u >= 1) {
      hidden.push(...drop.parts);
      if (drop.trim) trimmed = true;
      continue;
    }
    if (u <= 0) continue;
    const s = smooth(u);
    if (drop.chain) {
      chain = { x: 0.26 * s, y: -0.36 * s, z: 0.04 * s, roll: 1.15 * s };
    }
    if (!drop.chain) {
      for (const id of drop.parts) {
        if ((TUBE_PARTS as readonly string[]).includes(id)) {
          peel[id] = 1 - s;
          continue;
        }
        const dir = DROP_DIR[id] ?? [0, -0.3, 0];
        motion[id] = { x: dir[0] * s, y: dir[1] * s, z: dir[2] * s };
      }
    }
    if (drop.trim && u > 0.4) trimmed = true;
  }

  let carbon = 0;
  if (time >= CARBON_END) carbon = 1;
  else if (time >= CARBON_START) carbon = smooth((time - CARBON_START) / (CARBON_END - CARBON_START));

  let bay = 0;
  if (time >= BAY_END) bay = 1;
  else if (time >= BAY_START) bay = smooth((time - BAY_START) / (BAY_END - BAY_START));

  return {
    hidden,
    motion,
    peel,
    chain,
    trimmed,
    carbon,
    bay,
    shot: shotAt(time),
    done: time >= REVEAL_SECONDS,
  };
}
