import { DEFAULT_WHEELBASE_M } from "./bike";
import { REST_SUSP } from "./defaults";
import type { Telemetry, Vec3 } from "./types";

const DEG = Math.PI / 180;

/**
 * Steering head and two-arm triple-clamp geometry for an MX2 / 450 EXC front end.
 *
 * Frame convention (Three.js right-handed, bike facing +Z, +Y up, +X rider left):
 * - Rotating the steering-head group by Rx(-rake) points its local -Y axis
 *   down-and-forward: (0, -cos(rake), +sin(rake)).
 * - Rotating the triple-clamp group by Ry(steerRad) yaws the steering stem,
 *   upper/lower triple-clamp arms, twin fork legs, and front axle together
 *   around that real inclined steering axis.
 */
export const STEERING_RAKE_DEG = 26.1;
export const STEERING_RAKE_RAD = STEERING_RAKE_DEG * DEG;
/** EXC Sketchfab mesh fork-tube rake measured from its geometry. */
export const EXC_STEERING_RAKE_RAD = 21.0 * DEG;
/** Forward offset from steering stem center to fork-tube centers (22 mm). */
export const TRIPLE_CLAMP_OFFSET_M = 0.022;
/** Half-spacing between left and right fork tubes (190 mm center-to-center). */
export const FORK_HALF_SPACING_M = 0.095;
/** Vertical separation between upper and lower triple clamps along the stem. */
export const TRIPLE_CLAMP_SPAN_M = 0.185;
/** Front axle forward offset ahead of fork tube centerlines (leading axle lug). */
export const AXLE_LUG_OFFSET_M = 0.032;
/** Nominal distance from steering-head center down to front axle at static sag. */
export const FORK_SAG_LENGTH_M = 0.68;

export type SteeringLinkagePose = {
  /** Steering angle around the real inclined steering stem axis (radians, + = left). */
  steerRad: number;
  /** Head-tube rake angle from vertical (radians). */
  rakeRad: number;
  /** Unit vector of the steering stem axis in chassis coordinates (pointing up-back). */
  stemAxis: Vec3;
  /** Fork compression stroke relative to static sag in meters (+ compresses up, - extends). */
  forkStrokeM: number;
  /** Upper triple-clamp left/right fork-leg mount points in head-tube frame. */
  upperLeftMount: Vec3;
  upperRightMount: Vec3;
  /** Lower triple-clamp left/right fork-leg mount points in head-tube frame. */
  lowerLeftMount: Vec3;
  lowerRightMount: Vec3;
  /** Front axle center in head-tube frame (rotates around the real steering stem axis). */
  axleCenter: Vec3;
};

export type BikeFrameHierarchy = {
  /** Shared roll applied to the entire frame from the rig pivot (Three.js Rz radians). */
  frameRollRad: number;
  /** Shared pitch applied to the entire frame from the rig pivot (Three.js Rx radians). */
  framePitchRad: number;
  /** Front chassis roll — always equal to frameRollRad (no split body). */
  frontRollRad: number;
  /** Rear chassis/subframe roll — always equal to frameRollRad (no split body). */
  rearRollRad: number;
  /** Two-arm triple-clamp steering linkage pose (child of shared frame). */
  steering: SteeringLinkagePose;
  /** Calibrated front fork compression relative to static sag (meters). */
  forkStrokeM: number;
  /** Calibrated rear shock compression relative to static sag (meters). */
  shockStrokeM: number;
  /** Subtle whole-chassis vertical squat relative to static sag (meters). */
  chassisSquatM: number;
  /** Subtle fork/shock trim in Three.js Rx radians (+ = nose down). */
  chassisPitchTrimRad: number;
};

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function rotateY(p: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {
    x: p.x * c + p.z * s,
    y: p.y,
    z: -p.x * s + p.z * c,
  };
}

/**
 * Convert Force Studio telemetry/rig roll (deg, + = left, - = right) to
 * Three.js Rz radians so right lean tilts the top of the bike toward -X
 * (rider's right) and left lean tilts toward +X (rider's left).
 */
export function rigRollToThreeZ(rollDeg: number): number {
  return -rollDeg * DEG;
}

/**
 * Convert Force Studio telemetry/rig pitch (deg, + = nose up, - = nose down) to
 * Three.js Rx radians so nose-up lifts +Z and nose-down dips +Z.
 */
export function rigPitchToThreeX(pitchDeg: number): number {
  return -pitchDeg * DEG;
}

/**
 * Calibrated fork/shock stroke relative to static sag (meters).
 * Positive = compressed past sag; negative = extended toward top-out.
 */
export function suspensionStrokeM(
  suspLength: number,
  restSag: number,
  maxTravel: number,
): number {
  const clampedLen = clamp(suspLength, 0, maxTravel);
  return clamp(restSag - clampedLen, -(maxTravel - restSag), restSag);
}

/**
 * Solve the two-arm triple-clamp steering linkage in the steering-head frame.
 * Both upper and lower triple clamps bridge the steering stem (x=0, z=0) to
 * the left and right fork tubes (x=±FORK_HALF_SPACING_M, z=TRIPLE_CLAMP_OFFSET_M),
 * so steering yaws the entire fork+wheel assembly around the real steering stem axis.
 */
export function computeSteeringLinkage(
  steerDeg: number,
  forkStrokeM: number,
  rakeRad = STEERING_RAKE_RAD,
): SteeringLinkagePose {
  const steerRad = clamp(steerDeg, -48, 48) * DEG;
  const halfSpan = TRIPLE_CLAMP_SPAN_M * 0.5;
  const zFork = TRIPLE_CLAMP_OFFSET_M;
  const xFork = FORK_HALF_SPACING_M;

  // Steering stem axis in chassis coordinates after Rx(-rakeRad) on local +Y.
  const stemAxis: Vec3 = {
    x: 0,
    y: Math.cos(rakeRad),
    z: -Math.sin(rakeRad),
  };

  const upperLeftMount = rotateY({ x: xFork, y: halfSpan, z: zFork }, steerRad);
  const upperRightMount = rotateY({ x: -xFork, y: halfSpan, z: zFork }, steerRad);
  const lowerLeftMount = rotateY({ x: xFork, y: -halfSpan, z: zFork }, steerRad);
  const lowerRightMount = rotateY({ x: -xFork, y: -halfSpan, z: zFork }, steerRad);

  // Axle moves UP (+Y in head-tube frame) when forks compress (+forkStrokeM).
  const axleY = -(FORK_SAG_LENGTH_M - forkStrokeM);
  const axleCenter = rotateY(
    { x: 0, y: axleY, z: zFork + AXLE_LUG_OFFSET_M },
    steerRad,
  );

  return {
    steerRad,
    rakeRad,
    stemAxis,
    forkStrokeM,
    upperLeftMount,
    upperRightMount,
    lowerLeftMount,
    lowerRightMount,
    axleCenter,
  };
}

/**
 * Compute the unified bike frame hierarchy from a single shared pivot.
 * Both front and rear frame segments inherit the exact same roll and pitch
 * from the rig pivot, preventing front/rear body split on lean.
 */
export function computeBikeFrameHierarchy(
  telemetry: Telemetry,
  pose: { pitch: number; roll: number },
  engaged: boolean,
  rakeRad = STEERING_RAKE_RAD,
): BikeFrameHierarchy {
  const frameRollRad = rigRollToThreeZ(pose.roll);
  const framePitchRad = rigPitchToThreeX(pose.pitch);

  const suspFront = engaged ? telemetry.suspLength[0] : REST_SUSP[0];
  const suspRear = engaged ? telemetry.suspLength[1] : REST_SUSP[1];
  const forkStrokeM = suspensionStrokeM(suspFront, REST_SUSP[0], 0.31);
  const shockStrokeM = suspensionStrokeM(suspRear, REST_SUSP[1], 0.315);

  const steerDeg = engaged ? telemetry.steer : 0;
  const steering = computeSteeringLinkage(steerDeg, forkStrokeM, rakeRad);

  // Calibrated suspension-only squat relative to static sag (0 when parked).
  const chassisSquatM = clamp((forkStrokeM * 0.45 + shockStrokeM * 0.55) * 0.35, -0.04, 0.07);
  // Subtle geometric suspension trim (MotionRig already applies chassis pitch,
  // so keep visual trim small to avoid double-counting brake dive into a stoppie).
  const suspAngleRad = Math.atan((forkStrokeM - shockStrokeM) / DEFAULT_WHEELBASE_M);
  const chassisPitchTrimRad = clamp(suspAngleRad * 0.25, -0.045, 0.045);

  return {
    frameRollRad,
    framePitchRad,
    frontRollRad: frameRollRad,
    rearRollRad: frameRollRad,
    steering,
    forkStrokeM,
    shockStrokeM,
    chassisSquatM,
    chassisPitchTrimRad,
  };
}
