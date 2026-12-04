import { resolveAttitude } from "./attitude.ts";
import {
  CART_XZ_M,
  CART_Y_M,
  cartesianUseful,
  createCartesianState,
  stepCartesian,
  type CartesianState,
} from "./cartesian.ts";
import { chassisCues, heaveFromCues } from "./channels.ts";
import { detectCrash, isAirborne, isParked, isStopped } from "./crash.ts";
import {
  BIKE_SCALE,
  DECK_HALF_L_DRAW,
  DECK_HALF_W_DRAW,
  DECK_PLATE_Y,
  DEFAULT_ROD_LENGTH,
  DEFAULT_ROD_STROKE,
  FRAME_ORIGIN_Y,
  PLATFORM_HOME_Y,
  STAGE_TRAVEL_X,
  STAGE_TRAVEL_Z,
} from "./dims.ts";
import { clampDof, dofAxes, maskPose, type DofLevel } from "./dof.ts";
import { clampPoseToRodStroke } from "./rods.ts";
import type { Telemetry, Vec3 } from "./types";

export { worldToChassis } from "./cartesian.ts";
export { CART_XZ_M, CART_Y_M };
export {
  BIKE_SCALE,
  DECK_PLATE_Y,
  DEFAULT_ROD_LENGTH,
  DEFAULT_ROD_STROKE,
  FRAME_ORIGIN_Y,
  PLATFORM_HOME_Y,
};

/** Bottom-middle of the main cradle, bike-local meters. */
export const FRAME_BOTTOM: Vec3 = { x: 0, y: 0.09, z: 0.02 };

/** Underside of the load plate vs the carrier — the lowest moving steel on the rig. */
export const FRAME_LOW_Y = (FRAME_ORIGIN_Y + DECK_PLATE_Y - 0.05) * BIKE_SCALE;
/** Roll lever: plate half width plus the side rail, the corner that dips first. */
export const FRAME_HALF_SPAN = (DECK_HALF_W_DRAW + 0.04) * BIKE_SCALE;
/** Pitch lever: plate half length plus the toe board. */
export const FRAME_HALF_LENGTH = (DECK_HALF_L_DRAW + 0.06) * BIKE_SCALE;
export const FLOOR_CLEAR_Y = 0.12;

/** Rider vestibular point above the cradle, bike-local meters (seat → inner ear). */
export const RIDER_HEAD: Vec3 = { x: 0, y: 0.95, z: 0.04 };

export type FrameTravel = {
  /** Half-range in meters. Default 1 = ±1 m left/right. */
  limitX: number;
  /** Half-range in meters. Default 1 = ±1 m up/down. */
  limitY: number;
  /** Half-range in meters. Default 1 = ±1 m forward/back. */
  limitZ: number;
  /** Half-range in radians. Default ≈ 40° so a berm lean is visible. */
  limitRoll: number;
  /** Half-range in radians. Default ≈ 28°. */
  limitPitch: number;
  /** Half-range in radians. Default ≈ 15°. */
  limitYaw: number;
  /** Extra live smoothing seconds for noisy IMU channels. */
  smoothTau: number;
  /** 1 = default cue strength. */
  response: number;
  /** Always 6. Kept so older travel JSON still sanitizes. */
  dof: DofLevel;
  /** Max deck m/s. */
  rateLin: number;
  /** Max deck rad/s. */
  rateAng: number;
  /** Visual slerp seconds. */
  visualTau: number;
  /** Live: ignore Euler/pedal tilt while parked. Pad demo turns this off. */
  parkLock: boolean;
  /** +1 = Three.js X matches pose pitch (nose down). −1 = wheelie goes nose-up. */
  visualPitch: number;
  /** Deck roll vs plugin Euler. Default −1 so in-game left is camera-left. */
  leanSign: number;
  /** Half-range each support rod may grow or shrink from rest, meters. */
  rodStroke: number;
};

/**
 * Three.js +X with +Z-forward is nose-down. Plugin Euler +pitch is also
 * nose-down; `PITCH_FOLLOW` already maps a wheelie to pose.pitch > 0
 * (lean back). Multiply by −1 so that lean-back draws nose-up in the garage.
 */
export const VISUAL_PITCH_SIGN = -1;

export function visualPitch(posePitch: number, sign: number = VISUAL_PITCH_SIGN) {
  return posePitch * (sign < 0 ? -1 : 1);
}

/** Standard gravity (m/s²). Must match `GRAVITY` in bike.ts. */
const GRAVITY = 9.80665;

/**
 * Classical translational washout (Nahon & Reid / MORIS motorcycle WF):
 *   ẍ + 2 ζω ẋ + ω² x = a
 * ω² = g so 1 G of specific force settles at 1 m, then travel clamps.
 */
export const WASH_OMEGA = Math.sqrt(GRAVITY);
export const WASH_ZETA = 1;
/** Riding: snap the deck home faster so the next cue has travel left. */
export const WASH_OMEGA_RIDE = WASH_OMEGA * 1.85;
/** Faster rotational washout — MX rates are much quicker than aircraft. */
export const WASH_OMEGA_ANG = 6.4;
const INTEGRATOR_HZ = 120;
/** Follow plugin Euler. Rest uses a longer tau so parked IMU noise dies. */
const ATTITUDE_TAU = 0.032;
const ATTITUDE_TAU_REST = 0.22;
/** Linear m/s a strapped rider can take without being thrown. */
export const HUMAN_LIN_MS = 1.15;
/** Angular rad/s. ~77°/s — a berm lean, not a twitch. */
export const HUMAN_ANG_RS = 1.35;
/** Grounded whoops stay on the shocks. Air tracks the ballistic arc. */
const HEAVE_TAU_GROUND = 0.12;
const HEAVE_TAU_AIR = 0.08;
/**
 * Chase-cam deck roll. Plugin m_fRoll negative is in-game left, but that
 * Euler draws the opposite way on the +Z-forward garage.
 */
export const LEAN_FOLLOW = -1;
/**
 * Plugin / rxPitch positive is nose-down (front drops). An in-game wheelie
 * is negative m_fPitch. Flip so pose.pitch > 0 leans the garage back.
 */
const PITCH_FOLLOW = -1;
/** World jump height (m) that fills ±heave travel — typical MX table. */
const JUMP_WORLD_M = CART_Y_M;
const REST_SUSP_F = 0.205;
const REST_SUSP_R = 0.208;
const SAG_TAU_QUIET = 3.5;
const SAG_TAU_BUSY = 8;
/** Residual lateral tilt only — lean-follow owns the berm. */
const TILT_ROLL_BLEND = 0.04;
const HEAD_ACCEL_CLAMP = 14;

export const DEFAULT_FRAME_TRAVEL: FrameTravel = {
  limitX: 1,
  limitY: 1,
  limitZ: 1,
  limitRoll: (40 * Math.PI) / 180,
  limitPitch: (28 * Math.PI) / 180,
  limitYaw: (15 * Math.PI) / 180,
  smoothTau: 0.08,
  response: 1,
  dof: 6,
  rateLin: HUMAN_LIN_MS,
  rateAng: HUMAN_ANG_RS,
  visualTau: 0.04,
  parkLock: true,
  visualPitch: VISUAL_PITCH_SIGN,
  leanSign: LEAN_FOLLOW,
  rodStroke: DEFAULT_ROD_STROKE,
};

/**
 * The garage machine as built: a compact 3DOF plate plus an XY/yaw stage.
 * Linear limits are the real carriage and actuator travel, not a wish — sway
 * and surge equal STAGE_TRAVEL_X / STAGE_TRAVEL_Z, and heave is what 0.2 m of
 * actuator stroke buys. Angles are where the small footprint pays off.
 */
export const STUDIO_TRAVEL: FrameTravel = {
  limitX: STAGE_TRAVEL_X,
  limitY: 0.22,
  limitZ: STAGE_TRAVEL_Z,
  limitRoll: (42 * Math.PI) / 180,
  limitPitch: (38 * Math.PI) / 180,
  limitYaw: (25 * Math.PI) / 180,
  smoothTau: 0.07,
  response: 1,
  dof: 6,
  rateLin: 1.4,
  rateAng: 1.55,
  visualTau: 0.032,
  parkLock: true,
  visualPitch: VISUAL_PITCH_SIGN,
  leanSign: LEAN_FOLLOW,
  rodStroke: DEFAULT_ROD_STROKE,
};

export const TRAVEL_STORAGE_KEY = "mxb-force-studio.travel.v4";

function finiteOr(n: unknown, fallback: number) {
  const v = Number(n);
  return Number.isFinite(v) ? v : fallback;
}

export function sanitizeTravel(
  raw: (Partial<FrameTravel> & { rodLength?: number }) | null | undefined,
  fallback: FrameTravel = STUDIO_TRAVEL,
): FrameTravel {
  const src = raw ?? {};
  // v3 `rodLength` used to splay the steel base. Read it only to drop it.
  void src.rodLength;
  return {
    limitX: clamp(finiteOr(src.limitX, fallback.limitX), 0, 2.5),
    limitY: clamp(finiteOr(src.limitY, fallback.limitY), 0, 2.5),
    limitZ: clamp(finiteOr(src.limitZ, fallback.limitZ), 0, 2.5),
    limitRoll: clamp(finiteOr(src.limitRoll, fallback.limitRoll), 0, (80 * Math.PI) / 180),
    limitPitch: clamp(finiteOr(src.limitPitch, fallback.limitPitch), 0, (80 * Math.PI) / 180),
    limitYaw: clamp(finiteOr(src.limitYaw, fallback.limitYaw), 0, (80 * Math.PI) / 180),
    smoothTau: clamp(finiteOr(src.smoothTau, fallback.smoothTau), 0.008, 0.4),
    response: clamp(finiteOr(src.response, fallback.response), 0.05, 4),
    dof: clampDof(src.dof ?? fallback.dof),
    rateLin: clamp(finiteOr(src.rateLin, fallback.rateLin), 0.15, 8),
    rateAng: clamp(finiteOr(src.rateAng, fallback.rateAng), 0.15, 8),
    visualTau: clamp(finiteOr(src.visualTau, fallback.visualTau), 0.008, 0.25),
    parkLock: src.parkLock !== false,
    visualPitch: finiteOr(src.visualPitch, fallback.visualPitch) < 0 ? -1 : 1,
    leanSign: finiteOr(src.leanSign, fallback.leanSign) < 0 ? -1 : 1,
    // Garage slider is 0.08–0.55. Allow 1 m so washout identity tests still
    // measure ω² = g without the actuator band shrinking a 1 G hold.
    rodStroke: clamp(finiteOr(src.rodStroke, fallback.rodStroke), 0.08, 1),
  };
}

export function loadStoredTravel(fallback: FrameTravel = STUDIO_TRAVEL): FrameTravel {
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(TRAVEL_STORAGE_KEY);
    if (!raw) return fallback;
    return sanitizeTravel(JSON.parse(raw) as Partial<FrameTravel>, fallback);
  } catch {
    return fallback;
  }
}

export function saveStoredTravel(travel: FrameTravel) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(TRAVEL_STORAGE_KEY, JSON.stringify(sanitizeTravel(travel)));
  } catch {
    // quota / private mode
  }
}

/** 6DOF pose of the motion base (radians). */
export type Pose6 = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
};

export function identityPose(): Pose6 {
  return { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
}

export type MotionFilter = {
  x: number;
  vx: number;
  y: number;
  z: number;
  vz: number;
  yaw: number;
  vyaw: number;
  pitchHp: number;
  vpitch: number;
  rollHp: number;
  vroll: number;
  tiltPitch: number;
  tiltRoll: number;
  followPitch: number;
  followRoll: number;
  wx: number;
  wy: number;
  wz: number;
  sAx: number;
  sAy: number;
  sAz: number;
  sRoll: number;
  sPitch: number;
  sYawRate: number;
  sPitchRate: number;
  sRollRate: number;
  sagF: number;
  sagR: number;
  wasAir: boolean;
  airY: number;
  airVy: number;
  airTime: number;
  prevAirVelY: number;
  airPitch: number;
  airRoll: number;
  airYaw: number;
  airPitchRate: number;
  airRollRate: number;
  airYawRate: number;
  haveGround: boolean;
  lastGroundVelY: number;
  lastGroundPitch: number;
  lastGroundRoll: number;
  lastGroundYaw: number;
  lastGroundPitchRate: number;
  lastGroundRollRate: number;
  lastGroundYawRate: number;
  landSink: number;
  landSinkV: number;
  /** Slow EMA of on-track world Y — the surface the game is actually on. */
  groundY: number;
  groundPrimed: boolean;
  prevWorldY: number;
  /** Drifting Cartesian origin for live world XYZ. */
  cart: CartesianState;
  /** Hysteresis so cart does not flicker on/off around walking speed. */
  cartOn: boolean;
  /** Slow pedal average, so a throttle stab shoves and held gas washes home. */
  pedalHp: number;
  /** null until parked / high-mag sample locks G vs m/s² for the session. */
  unitsMs2: boolean | null;
  primed: boolean;
  shown: Pose6;
};

export function createMotionFilter(): MotionFilter {
  return {
    x: 0,
    vx: 0,
    y: 0,
    z: 0,
    vz: 0,
    yaw: 0,
    vyaw: 0,
    pitchHp: 0,
    vpitch: 0,
    rollHp: 0,
    vroll: 0,
    tiltPitch: 0,
    tiltRoll: 0,
    followPitch: 0,
    followRoll: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    sAx: 0,
    sAy: 1,
    sAz: 0,
    sRoll: 0,
    sPitch: 0,
    sYawRate: 0,
    sPitchRate: 0,
    sRollRate: 0,
    sagF: REST_SUSP_F,
    sagR: REST_SUSP_R,
    wasAir: false,
    airY: 0,
    airVy: 0,
    airTime: 0,
    prevAirVelY: 0,
    airPitch: 0,
    airRoll: 0,
    airYaw: 0,
    airPitchRate: 0,
    airRollRate: 0,
    airYawRate: 0,
    haveGround: false,
    lastGroundVelY: 0,
    lastGroundPitch: 0,
    lastGroundRoll: 0,
    lastGroundYaw: 0,
    lastGroundPitchRate: 0,
    lastGroundRollRate: 0,
    lastGroundYawRate: 0,
    landSink: 0,
    landSinkV: 0,
    groundY: 0,
    groundPrimed: false,
    prevWorldY: 0,
    cart: createCartesianState(),
    cartOn: false,
    pedalHp: 0,
    unitsMs2: null,
    primed: false,
    shown: identityPose(),
  };
}

export function resetMotionFilter(filter: MotionFilter) {
  Object.assign(filter, createMotionFilter());
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function deg(n: number) {
  return (n * Math.PI) / 180;
}

function follow(current: number, target: number, dt: number, tau: number) {
  if (tau <= 1e-4) return target;
  const a = 1 - Math.exp(-dt / tau);
  return current + (target - current) * a;
}

/**
 * MX Bikes documents chassis accel in G, but some builds emit m/s².
 * Parked specific force is ~1 G; m/s² parked is ~9.8.
 * Pass a locked unit flag so whoops/jumps cannot flicker across the 4.2 edge.
 */
export function detectForceUnitsMs2(mag: number, prev: boolean | null): boolean | null {
  if (prev != null) return prev;
  if (mag > 6.5) return true;
  if (mag > 0.55 && mag < 1.8) return false;
  return null;
}

export function specificForceG(raw: Vec3, forceIsMs2: boolean | null = null): Vec3 {
  if (forceIsMs2 === true) {
    return { x: raw.x / GRAVITY, y: raw.y / GRAVITY, z: raw.z / GRAVITY };
  }
  if (forceIsMs2 === false) return raw;
  const mag = Math.hypot(raw.x, raw.y, raw.z);
  if (mag > 4.2) {
    return { x: raw.x / GRAVITY, y: raw.y / GRAVITY, z: raw.z / GRAVITY };
  }
  return raw;
}

/** Closed-form critically damped step to `a / ω²` meters. */
export function washoutStepResponse(accelMs2: number, t: number) {
  const ss = accelMs2 / (WASH_OMEGA * WASH_OMEGA);
  const wt = WASH_OMEGA * t;
  return ss * (1 - Math.exp(-wt) * (1 + wt));
}

function stepAxis(
  pos: number,
  vel: number,
  accel: number,
  dt: number,
  limit: number,
  omega: number,
): { pos: number; vel: number } {
  const z = WASH_ZETA;
  let x = pos;
  let v = vel;
  const steps = Math.max(1, Math.ceil(dt * INTEGRATOR_HZ));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    v += (accel - 2 * z * omega * v - omega * omega * x) * h;
    x += v * h;
  }
  if (x > limit) {
    x = limit;
    if (v > 0) v = 0;
  } else if (x < -limit) {
    x = -limit;
    if (v < 0) v = 0;
  }
  return { pos: x, vel: v };
}

function rateLimit(current: number, target: number, dt: number, limit: number) {
  const maxDelta = limit * dt;
  return current + clamp(target - current, -maxDelta, maxDelta);
}

/** Lift heave so a leaned/pitched frame stays above the garage floor. */
export function clearPoseFromFloor(pose: Pose6, homeY = PLATFORM_HOME_Y): Pose6 {
  const drop =
    FRAME_HALF_SPAN * Math.abs(Math.sin(pose.roll)) +
    FRAME_HALF_LENGTH * Math.abs(Math.sin(pose.pitch));
  const lowest = homeY + pose.y + FRAME_LOW_Y - drop;
  if (lowest >= FLOOR_CLEAR_Y) return pose;
  return { ...pose, y: pose.y + (FLOOR_CLEAR_Y - lowest) };
}

/**
 * Specific force at the rider's head (Barbagli washout location).
 * a_head = a_seat + α×r + ω×(ω×r), then converted back to G.
 */
export function riderHeadSpecificForceG(
  gForce: Vec3,
  telemetry: Telemetry,
  prevW: Vec3,
  dt: number,
): { g: Vec3; w: Vec3 } {
  const wx = deg(telemetry.pitchRate);
  const wy = deg(telemetry.yawRate);
  const wz = deg(telemetry.rollRate);
  const h = Math.max(0.0008, dt);
  const ax = (wx - prevW.x) / h;
  const ay = (wy - prevW.y) / h;
  const az = (wz - prevW.z) / h;
  const rx = RIDER_HEAD.x;
  const ry = RIDER_HEAD.y;
  const rz = RIDER_HEAD.z;

  const tx = ay * rz - az * ry;
  const ty = az * rx - ax * rz;
  const tz = ax * ry - ay * rx;

  const cx = wy * rz - wz * ry;
  const cy = wz * rx - wx * rz;
  const cz = wx * ry - wy * rx;
  const nx = wy * cz - wz * cy;
  const ny = wz * cx - wx * cz;
  const nz = wx * cy - wy * cx;

  return {
    g: {
      x: gForce.x + clamp(tx + nx, -HEAD_ACCEL_CLAMP, HEAD_ACCEL_CLAMP) / GRAVITY,
      y: gForce.y + clamp(ty + ny, -HEAD_ACCEL_CLAMP, HEAD_ACCEL_CLAMP) / GRAVITY,
      z: gForce.z + clamp(tz + nz, -HEAD_ACCEL_CLAMP, HEAD_ACCEL_CLAMP) / GRAVITY,
    },
    w: { x: wx, y: wy, z: wz },
  };
}

/** Front fork compression ratio in [0, 1] relative to static sag. */
export function frontForkCompression(telemetry: Telemetry): number {
  const suspFront = Number.isFinite(telemetry.suspLength[0]) ? telemetry.suspLength[0] : REST_SUSP_F;
  return clamp((REST_SUSP_F - suspFront) / REST_SUSP_F, 0, 1);
}

/**
 * Calibrated pedal longitudinal pitch cue (rad, positive = nose-up, negative = nose-down).
 *
 * Scales braking nose-dive proportionally to actual front fork compression and caps
 * extra dive while the rear tire is planted so normal MX braking never triggers an
 * exaggerated stoppie. Real stoppie telemetry (attitude.pitch + deep fork dive + rear
 * tire unloaded) still passes through unclipped.
 */
export function calibratedBrakePitchRad(
  telemetry: Telemetry,
  cues: { throttle: number; frontBrake: number; rearBrake: number; rearContact: boolean },
  attitudePitchDeg: number,
  response: number,
): number {
  const suspFront = Number.isFinite(telemetry.suspLength[0]) ? telemetry.suspLength[0] : REST_SUSP_F;
  const suspRear = Number.isFinite(telemetry.suspLength[1]) ? telemetry.suspLength[1] : REST_SUSP_R;
  const forkCompM = Math.max(0, REST_SUSP_F - suspFront);
  const shockCompM = Math.max(0, REST_SUSP_R - suspRear);
  const suspDiveRad = clamp(Math.atan((forkCompM - shockCompM) / 1.48), 0, deg(10));

  const frontComp = frontForkCompression(telemetry);
  const brakeEffort = clamp(cues.frontBrake + cues.rearBrake * 0.35, 0, 1.2);
  let brakeDive = Math.atan(brakeEffort) * (0.045 + 0.095 * frontComp);
  if (cues.rearContact) {
    const maxPlantedDive = Math.max(deg(1.2), suspDiveRad * 0.6 + deg(1.0));
    brakeDive = Math.min(brakeDive, maxPlantedDive);
  } else {
    brakeDive = Math.min(brakeDive, deg(9));
  }

  const throttleCue = cues.throttle * 0.07;
  // Taper pedal cue smoothly once real game pitch takes over, avoiding any step snap.
  const pedalScale = clamp(1 - Math.max(0, Math.abs(attitudePitchDeg) - 4) / 6, 0, 1);
  return (throttleCue - brakeDive) * response * pedalScale;
}

export function stepMotion(
  filter: MotionFilter,
  telemetry: Telemetry,
  dt: number,
  travel: FrameTravel = DEFAULT_FRAME_TRAVEL,
): Pose6 {
  const step = Math.min(0.05, Math.max(0.0005, dt));
  const travelUse = sanitizeTravel(travel, DEFAULT_FRAME_TRAVEL);
  const dof = clampDof(travelUse.dof ?? 6);
  const axes = dofAxes(dof);
  const response = clamp(travelUse.response, 0.05, 4);
  const leanFollow = travelUse.leanSign < 0 ? -1 : 1;
  const parkLock = travelUse.parkLock !== false;
  const limX = Math.max(0, travelUse.limitX);
  const limY = Math.max(0, travelUse.limitY);
  const limZ = Math.max(0, travelUse.limitZ);
  const limRoll = Math.max(0, travelUse.limitRoll);
  const limPitch = Math.max(0, travelUse.limitPitch);
  const limYaw = Math.max(0, travelUse.limitYaw);
  const smoothTau = Math.max(0.06, travelUse.smoothTau);

  const mag = Math.hypot(telemetry.accelG.x, telemetry.accelG.y, telemetry.accelG.z);
  filter.unitsMs2 = detectForceUnitsMs2(mag, filter.unitsMs2);
  const rawG = specificForceG(telemetry.accelG, filter.unitsMs2);
  const attitude = resolveAttitude(telemetry);

  if (!filter.primed) {
    filter.primed = true;
    filter.sAx = rawG.x;
    filter.sAy = rawG.y;
    filter.sAz = rawG.z;
    filter.sRoll = attitude.roll;
    filter.sPitch = attitude.pitch;
    filter.sYawRate = telemetry.yawRate;
    filter.sPitchRate = telemetry.pitchRate;
    filter.sRollRate = telemetry.rollRate;
    filter.followRoll = deg(attitude.roll) * leanFollow;
    filter.followPitch = deg(attitude.pitch) * PITCH_FOLLOW;
    filter.wx = deg(telemetry.pitchRate);
    filter.wy = deg(telemetry.yawRate);
    filter.wz = deg(telemetry.rollRate);
  }

  const crashed = detectCrash(telemetry);
  const airborne = isAirborne(telemetry);
  const parked = !crashed && isParked(telemetry);
  const stopped = !crashed && isStopped(telemetry);
  const restDeck = parkLock && (stopped || parked);
  const riding = !crashed && !parked && !stopped;
  const washOmega = riding ? WASH_OMEGA_RIDE : WASH_OMEGA;
  const cartMode = crashed ? "crash" : airborne ? "air" : stopped ? "stop" : "ground";
  if (airborne || telemetry.speedMs > 1.2) filter.cartOn = true;
  else if (!airborne && telemetry.speedMs < 0.35) filter.cartOn = false;
  const wantCart = true;
  const useCart =
    wantCart && filter.cartOn && cartesianUseful(telemetry.position, telemetry.speedMs, airborne);
  const cart = useCart
    ? stepCartesian(filter.cart, telemetry.position, telemetry.velocity, attitude.yaw, step, cartMode)
    : { x: 0, y: 0, z: 0 };
  const gTau = airborne ? 0.07 : smoothTau;

  filter.sAx = follow(filter.sAx, rawG.x, step, smoothTau);
  filter.sAy = follow(filter.sAy, rawG.y, step, gTau);
  filter.sAz = follow(filter.sAz, rawG.z, step, smoothTau);
  filter.sRoll = follow(filter.sRoll, attitude.roll, step, smoothTau);
  filter.sPitch = follow(filter.sPitch, attitude.pitch, step, smoothTau);
  filter.sYawRate = follow(filter.sYawRate, telemetry.yawRate, step, airborne ? 0.03 : smoothTau);
  filter.sPitchRate = follow(filter.sPitchRate, telemetry.pitchRate, step, smoothTau);
  filter.sRollRate = follow(filter.sRollRate, telemetry.rollRate, step, smoothTau);

  if (!airborne) {
    const shaft = Math.abs(telemetry.suspVelocity[0]) + Math.abs(telemetry.suspVelocity[1]);
    const sagTau = shaft < 0.9 ? SAG_TAU_QUIET : SAG_TAU_BUSY;
    filter.sagF = follow(filter.sagF, telemetry.suspLength[0], step, sagTau);
    filter.sagR = follow(filter.sagR, telemetry.suspLength[1], step, sagTau);
  }

  const cues = chassisCues(
    {
      ...telemetry,
      accelG: { x: filter.sAx, y: filter.sAy, z: filter.sAz },
      roll: filter.sRoll,
      pitch: filter.sPitch,
      yawRate: filter.sYawRate,
    },
    filter.sagF,
    filter.sagR,
  );
  const gForce = stopped
    ? { x: 0, y: 1, z: 0 }
    : { x: cues.swayG, y: cues.vertG, z: cues.surgeG };
  const scale = GRAVITY * response;

  const aSway = crashed ? 0 : gForce.x * scale;
  const pedalSurge =
    restDeck || crashed
      ? 0
      : (cues.throttle * 1.6 - cues.frontBrake * 3.2 - cues.rearBrake * 1.2) * GRAVITY * response * 0.32;
  const aSurge = crashed ? 0 : gForce.z * scale + pedalSurge;
  let heaveTarget: number;
  let heaveTau = HEAVE_TAU_GROUND;
  const climb = Number.isFinite(telemetry.velocity.y) ? telemetry.velocity.y : filter.airVy;
  const worldY = telemetry.position.y;
  const hasWorld = Number.isFinite(worldY);

  if (hasWorld && !filter.groundPrimed) {
    filter.groundY = worldY;
    filter.groundPrimed = true;
  }

  if (crashed) {
    filter.airY = 0;
    filter.airVy = 0;
    filter.airTime = 0;
    filter.airYaw = 0;
    filter.airPitchRate = 0;
    filter.airRollRate = 0;
    filter.airYawRate = 0;
    filter.landSink = follow(filter.landSink, 0, step, 0.07);
    filter.landSinkV = follow(filter.landSinkV, 0, step, 0.07);
    heaveTarget = 0;
    heaveTau = 0.07;
  } else if (airborne) {
    const damp = Math.exp(-step * 1.4);
    if (!filter.wasAir) {
      filter.airY = 0;
      filter.airTime = 0;
      // Preserve vertical climb across takeoff even if telemetry momentarily zeroes velocity.y.
      let launchVy = climb;
      if (Math.abs(launchVy) < 0.05) {
        if (filter.haveGround && Math.abs(filter.lastGroundVelY) > 0.05) {
          launchVy = filter.lastGroundVelY;
        } else {
          // Local PiBoSo convention: negative pitch = nose-up ramp angle.
          const noseUpDeg = clamp(-(filter.haveGround ? filter.lastGroundPitch : attitude.pitch), 0, 45);
          if (noseUpDeg > 2) launchVy = telemetry.speedMs * Math.sin(deg(noseUpDeg));
        }
      }
      filter.airVy = clamp(launchVy, -25, 25);
      filter.prevAirVelY = climb;
      filter.airPitch =
        Math.abs(attitude.pitch) > 0.5
          ? attitude.pitch
          : filter.haveGround
            ? filter.lastGroundPitch
            : attitude.pitch;
      filter.airRoll =
        Math.abs(attitude.roll) > 0.5
          ? attitude.roll
          : filter.haveGround
            ? filter.lastGroundRoll
            : attitude.roll;
      filter.airYaw = 0;
      filter.airPitchRate =
        Math.abs(telemetry.pitchRate) > 0.5
          ? telemetry.pitchRate
          : filter.haveGround
            ? filter.lastGroundPitchRate
            : 0;
      filter.airRollRate =
        Math.abs(telemetry.rollRate) > 0.5
          ? telemetry.rollRate
          : filter.haveGround
            ? filter.lastGroundRollRate
            : 0;
      filter.airYawRate =
        Math.abs(telemetry.yawRate) > 0.5
          ? telemetry.yawRate
          : filter.haveGround
            ? filter.lastGroundYawRate
            : 0;
      filter.landSink = 0;
      filter.landSinkV = 0;
    } else {
      filter.airTime += step;
      // Continuous ballistic gravity integration; only reconcile with telemetry velocity.y
      // when that channel actively updates so static/zeroed packets never stall the arc.
      filter.airVy = clamp(filter.airVy - GRAVITY * step, -25, 25);
      const velUpdated =
        Number.isFinite(telemetry.velocity.y) && Math.abs(climb - filter.prevAirVelY) > 1e-3;
      if (velUpdated || (Math.abs(climb) > 0.05 && filter.airTime < 0.06)) {
        filter.airVy = follow(filter.airVy, climb, step, 0.04);
      }
      filter.prevAirVelY = climb;
      filter.airY = clamp(filter.airY + filter.airVy * step, -12, 18);

      // Carry rotational momentum with gentle aerodynamic/gyro damping while fusing live telemetry.
      filter.airPitchRate =
        Math.abs(telemetry.pitchRate) > 0.5
          ? follow(filter.airPitchRate, telemetry.pitchRate, step, 0.06)
          : filter.airPitchRate * damp;
      filter.airRollRate =
        Math.abs(telemetry.rollRate) > 0.5
          ? follow(filter.airRollRate, telemetry.rollRate, step, 0.06)
          : filter.airRollRate * damp;
      filter.airYawRate =
        Math.abs(telemetry.yawRate) > 0.5
          ? follow(filter.airYawRate, telemetry.yawRate, step, 0.06)
          : filter.airYawRate * damp;

      filter.airPitch = clamp(filter.airPitch + filter.airPitchRate * step, -85, 85);
      filter.airRoll = clamp(filter.airRoll + filter.airRollRate * step, -85, 85);
      filter.airYaw = clamp(filter.airYaw + filter.airYawRate * step, -60, 60);

      if (Math.abs(attitude.pitch) > 0.5 || Math.abs(attitude.pitch - filter.sPitch) > 0.25) {
        filter.airPitch = follow(filter.airPitch, attitude.pitch, step, 0.08);
      }
      if (Math.abs(attitude.roll) > 0.5 || Math.abs(attitude.roll - filter.sRoll) > 0.25) {
        filter.airRoll = follow(filter.airRoll, attitude.roll, step, 0.08);
      }
    }
    const worldRel = hasWorld && filter.groundPrimed ? worldY - filter.groundY : filter.airY;
    const worldMoved = hasWorld && Math.abs(worldY - filter.prevWorldY) > 0.003;
    if (useCart && worldMoved) filter.airY = follow(filter.airY, cart.y, step, 0.05);
    else if (worldMoved) filter.airY = follow(filter.airY, worldRel, step, 0.06);
    heaveTarget = clamp((filter.airY / JUMP_WORLD_M) * limY * response, -limY, limY);
    heaveTau = HEAVE_TAU_AIR;
  } else if (stopped) {
    filter.airY = 0;
    filter.airVy = 0;
    filter.airTime = 0;
    filter.airYaw = 0;
    filter.landSink = follow(filter.landSink, 0, step, 0.12);
    filter.landSinkV = 0;
    if (hasWorld) filter.groundY = follow(filter.groundY, worldY, step, 0.35);
    heaveTarget = 0;
    heaveTau = ATTITUDE_TAU_REST;
  } else {
    if (filter.wasAir) {
      const impact = Math.max(0, -filter.airVy, -climb);
      filter.landSink = -clamp(0.08 + impact * 0.04, 0.06, 0.28) * response;
      filter.landSinkV = 0;
      filter.airY = 0;
      filter.airTime = 0;
      filter.airYaw = 0;
      filter.y = Math.min(0, filter.y);
    }
    filter.haveGround = true;
    filter.lastGroundVelY = climb;
    filter.lastGroundPitch = attitude.pitch;
    filter.lastGroundRoll = attitude.roll;
    filter.lastGroundYaw = attitude.yaw;
    filter.lastGroundPitchRate = telemetry.pitchRate;
    filter.lastGroundRollRate = telemetry.rollRate;
    filter.lastGroundYawRate = telemetry.yawRate;

    filter.airVy = follow(filter.airVy, 0, step, 0.06);
    if (hasWorld) filter.groundY = follow(filter.groundY, worldY, step, 0.85);
    const sink = stepAxis(filter.landSink, filter.landSinkV, 0, step, limY, washOmega * 1.05);
    filter.landSink = sink.pos;
    filter.landSinkV = sink.vel;
    const ride = useCart
      ? clamp(cart.y / JUMP_WORLD_M, -1, 1) * limY * 0.22
      : hasWorld && filter.groundPrimed
        ? clamp((worldY - filter.groundY) / JUMP_WORLD_M, -1, 1) * limY * 0.22
        : 0;
    const whoop = heaveFromCues(cues, response) * limY * 0.38;
    heaveTarget = ride + whoop + filter.landSink;
    if (Math.abs(filter.landSink) > 0.03) heaveTau = 0.1;
  }
  filter.wasAir = airborne;

  if (!axes.x && !axes.z) {
    filter.x = follow(filter.x, 0, step, 0.06);
    filter.vx = follow(filter.vx, 0, step, 0.05);
    filter.z = follow(filter.z, 0, step, 0.06);
    filter.vz = follow(filter.vz, 0, step, 0.05);
  } else if (airborne && !stopped && !crashed) {
    // No ground reaction forces in free fall — smoothly center linear sway/surge.
    filter.x = follow(filter.x, 0, step, 0.35);
    filter.vx = follow(filter.vx, 0, step, 0.1);
    filter.z = follow(filter.z, 0, step, 0.35);
    filter.vz = follow(filter.vz, 0, step, 0.1);
  } else if (useCart && !stopped && !crashed) {
    const cartGain = 0.5;
    const tx = clamp(cart.x / CART_XZ_M, -1, 1) * limX * response * cartGain;
    const cartZ = clamp(cart.z / CART_XZ_M, -1, 1) * limZ * response * cartGain;
    const pedalCmd = cues.throttle * 0.7 - cues.frontBrake * 1.15 - cues.rearBrake * 0.5;
    filter.pedalHp = follow(filter.pedalHp, pedalCmd, step, 0.28);
    const braking = cues.frontBrake > 0.2 || cues.rearBrake > 0.25;
    // Throttle is a jab: the high-pass dies once gas is held, so the frame
    // does not park on the stop. A held brake is allowed to stay back.
    const pedalZ = (braking ? pedalCmd : pedalCmd - filter.pedalHp) * limZ * response;
    const quiet = Math.abs(cartZ) < limZ * 0.2;
    const tz = clamp(cartZ + (quiet ? pedalZ : 0), -limZ, limZ);
    filter.x = follow(filter.x, tx, step, 0.055);
    filter.z = follow(filter.z, tz, step, 0.035);
    if (!braking && Math.abs(gForce.z) < 0.16) {
      filter.z = follow(filter.z, 0, step, 0.1);
    }
    filter.vx = follow(filter.vx, 0, step, 0.08);
    filter.vz = follow(filter.vz, 0, step, 0.08);
  } else {
    const sway = stepAxis(filter.x, filter.vx, aSway, step, limX, washOmega);
    filter.x = sway.pos;
    filter.vx = sway.vel;

    const surge = stepAxis(filter.z, filter.vz, aSurge, step, limZ, washOmega);
    filter.z = surge.pos;
    filter.vz = surge.vel;
  }

  if (stopped || crashed) {
    const homeTau = crashed ? 0.07 : 0.14;
    filter.x = follow(filter.x, 0, step, homeTau);
    filter.vx = follow(filter.vx, 0, step, 0.08);
    filter.z = follow(filter.z, 0, step, homeTau);
    filter.vz = follow(filter.vz, 0, step, 0.08);
    if (crashed) {
      filter.yaw = follow(filter.yaw, 0, step, 0.07);
      filter.vyaw = follow(filter.vyaw, 0, step, 0.07);
    }
  }

  if (!axes.y) {
    filter.y = follow(filter.y, 0, step, 0.06);
    filter.landSink = follow(filter.landSink, 0, step, 0.06);
    heaveTarget = 0;
  }
  filter.y = clamp(follow(filter.y, heaveTarget, step, heaveTau), -limY, limY);

  // Whip (air): hold yaw from yaw rate + bar + preserved ballistic yaw momentum.
  // Scrub (ground + lean): hold a smaller yaw with the lean so the bike can spin while leaned.
  // Straight riding still washes yaw home so a long turn does not park the ring.
  const leanAbs = Math.abs(attitude.roll);
  const scrubbing = !airborne && !stopped && !crashed && leanAbs > 12;
  const yawLim = crashed
    ? limYaw
    : airborne
      ? Math.max(limYaw, (34 * Math.PI) / 180)
      : scrubbing
        ? Math.max(limYaw, (20 * Math.PI) / 180)
        : limYaw;
  if (airborne && !stopped && !crashed) {
    const liveWhip = deg(filter.sYawRate) * 0.62 + deg(cues.steerDeg) * 1.35 + deg(filter.sRollRate) * 0.15;
    const ballisticYaw = Math.abs(telemetry.yawRate) < 0.5 ? deg(filter.airYaw) : 0;
    const whip = liveWhip + ballisticYaw;
    filter.yaw = follow(filter.yaw, clamp(whip * response, -yawLim, yawLim), step, 0.045);
    filter.vyaw = 0;
  } else if (scrubbing) {
    const scrub = deg(filter.sYawRate) * 0.55 + deg(cues.steerDeg) * 0.35;
    filter.yaw = follow(filter.yaw, clamp(scrub * response, -yawLim, yawLim), step, 0.07);
    filter.vyaw = 0;
  } else {
    const yawAccel = stopped || crashed
      ? 0
      : (deg(filter.sYawRate) * 2.8 + deg(cues.steerDeg) * 0.45) * response;
    const yaw = stepAxis(filter.yaw, filter.vyaw, yawAccel, step, yawLim, WASH_OMEGA_ANG * 0.72);
    filter.yaw = yaw.pos;
    filter.vyaw = yaw.vel;
  }

  filter.rollHp = follow(filter.rollHp, 0, step, 0.12);
  filter.vroll = 0;
  filter.pitchHp = follow(filter.pitchHp, 0, step, 0.12);
  filter.vpitch = 0;

  // Calibrated longitudinal tilt: braking dive scales with actual front fork compression
  // and is capped while the rear wheel is planted so normal braking never triggers a stoppie.
  const tiltPitchTarget =
    restDeck || crashed || airborne
      ? 0
      : calibratedBrakePitchRad(telemetry, cues, attitude.pitch, response);
  const tiltRollTarget =
    restDeck || crashed || airborne ? 0 : Math.atan(-gForce.x) * TILT_ROLL_BLEND * response;
  const tiltRate = (70 * Math.PI) / 180;
  const tiltTau = 0.1;
  filter.tiltPitch = rateLimit(filter.tiltPitch, tiltPitchTarget, step, tiltRate);
  filter.tiltRoll = rateLimit(filter.tiltRoll, tiltRollTarget, step, tiltRate);
  filter.tiltPitch = follow(filter.tiltPitch, tiltPitchTarget, step, tiltTau);
  filter.tiltRoll = follow(filter.tiltRoll, tiltRollTarget, step, tiltTau);

  const rollCmd = restDeck || crashed ? 0 : airborne ? filter.airRoll : attitude.roll;
  const pitchCmd = restDeck || crashed ? 0 : airborne ? filter.airPitch : attitude.pitch;
  const busyPitch =
    Math.abs(attitude.pitch) > 8 || Math.abs(telemetry.pitchRate) > 36 || cues.frontBrake > 0.55 || cues.throttle > 0.75;
  const attitudeTau = restDeck ? ATTITUDE_TAU_REST : busyPitch ? 0.018 : ATTITUDE_TAU;
  filter.followRoll = follow(filter.followRoll, deg(rollCmd) * leanFollow, step, attitudeTau);
  filter.followPitch = follow(filter.followPitch, deg(pitchCmd) * PITCH_FOLLOW, step, attitudeTau);

  const rollLimit = limRoll;
  const pitchLimit = limPitch;

  if (hasWorld) filter.prevWorldY = worldY;

  const rawShown = maskPose(
    clearPoseFromFloor({
      x: filter.x,
      y: filter.y,
      z: filter.z,
      yaw: clamp(filter.yaw, -limYaw, limYaw),
      pitch: clamp(filter.followPitch + filter.tiltPitch, -pitchLimit, pitchLimit),
      roll: clamp(filter.followRoll + filter.tiltRoll, -rollLimit, rollLimit),
    }),
    dof,
  );
  const limited = limitShownPose(filter.shown, rawShown, step, dof, travelUse);
  filter.shown = clampPoseToRodStroke(limited, travelUse.rodStroke, PLATFORM_HOME_Y, travelUse.visualPitch);

  return filter.shown;
}

/** Cap deck velocity so a human on the frame is not thrown by a twitch. */
export function limitShownPose(
  prev: Pose6,
  next: Pose6,
  dt: number,
  _dof: DofLevel = 6,
  travel?: Pick<FrameTravel, "rateLin" | "rateAng">,
): Pose6 {
  const lin = travel?.rateLin ?? HUMAN_LIN_MS;
  const ang = travel?.rateAng ?? HUMAN_ANG_RS;
  // Carriage speed is the magnitude of the step, not each axis on its own:
  // three axes each just inside their own cap still throws the rider.
  const dx = next.x - prev.x;
  const dy = next.y - prev.y;
  const dz = next.z - prev.z;
  const span = Math.hypot(dx, dy, dz);
  const reach = lin * dt;
  const k = span > reach ? reach / span : 1;
  return {
    x: prev.x + dx * k,
    y: prev.y + dy * k,
    z: prev.z + dz * k,
    yaw: rateLimit(prev.yaw, next.yaw, dt, ang),
    pitch: rateLimit(prev.pitch, next.pitch, dt, ang),
    roll: rateLimit(prev.roll, next.roll, dt, ang),
  };
}
