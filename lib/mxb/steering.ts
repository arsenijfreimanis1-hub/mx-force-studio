/**
 * Front-end motocross steering linkage & unified chassis lean kinematics.
 *
 * Models a real two-arm triple-clamp assembly pivoting around the inclined
 * steering head tube (rake angle ~27.5 deg on the Honda CRF 450, ~26.5 deg nominal):
 *   - Upper & lower triple clamps span the steering stem and hold the left/right
 *     fork tubes at a forward offset (`TRIPLE_CLAMP_OFFSET_M`) and symmetric spacing.
 *   - Steering rotation (`steerRad`) yaws bars, clamps, fork tubes, lower sliders,
 *     fender, caliper, disc, and front wheel strictly around the inclined head-tube
 *     axis (`Rx(-rakeRad)` -> `Ry(steerRad)`), never around a vertical Y axis.
 *   - Front suspension compression telescopes the unsprung lower-fork / front-wheel
 *     group along the local `+Y` fork axis inside the steering group.
 *   - Front and rear chassis share one parent roll/pitch hierarchy (`ChassisRig`),
 *     so front and rear lean match identically.
 */

export const STEERING_RAKE_RAD = (26.5 * Math.PI) / 180;
/** Measured Honda CRF 450 head-tube / fork rake from public/models/honda-crf-450.glb. */
export const CRF_STEERING_RAKE_RAD = (27.5 * Math.PI) / 180;
export const EXC_STEERING_RAKE_RAD = CRF_STEERING_RAKE_RAD;

/** Typical MX triple-clamp forward fork offset from steering stem centerline (m). */
export const TRIPLE_CLAMP_OFFSET_M = 0.022;
/** Half-spacing between left and right fork tube centerlines on the CRF 450 (m). */
export const FORK_HALF_SPACING_M = 0.11;
/** Vertical distance along the steering stem between upper and lower triple clamps (m). */
export const TRIPLE_CLAMP_SPAN_M = 0.165;
/** Forward axle offset at the lower fork lugs (m). */
export const AXLE_LUG_OFFSET_M = 0.032;
/** Static sag rest suspension lengths (m) matching lib/mxb/motion.ts. */
export const FORK_SAG_LENGTH_M = 0.205;
export const SHOCK_SAG_LENGTH_M = 0.208;
export const MAX_STEER_DEG = 42;
export const DEFAULT_WHEELBASE_M = 1.48;

/**
 * Unsprung lower-fork & front-wheel part IDs in the CRF GLB that telescope
 * along the inclined fork axis inside the steering assembly.
 */
export const FORK_LOWER_PART_IDS = [
  "fork_lug_l",
  "fork_lug_r",
  "fork_guard_l",
  "fork_guard_r",
  "fork_lower_l",
  "fork_lower_r",
  "tyre_front",
  "wheel_front",
  "disc_front",
  "caliper_front",
] as const;

export const FORK_LOWER_SET = new Set<string>(FORK_LOWER_PART_IDS);

export type Vec3Tuple = [number, number, number];

export type ClampArmPose = {
  /** Local position of the clamp bridge along the steering-stem axis. */
  stemY: number;
  /** Left fork clamp bore center in steering-group local meters. */
  leftBore: Vec3Tuple;
  /** Right fork clamp bore center in steering-group local meters. */
  rightBore: Vec3Tuple;
};

export type SteeringLinkagePose = {
  /** Clamped handlebar / steering-stem yaw around the inclined head-tube axis (rad). */
  steerRad: number;
  /** Head-tube rake angle from vertical (rad, positive = forks sweep forward toward +Z). */
  rakeRad: number;
  /** Front fork compression travel along the fork axis (m, positive = compressed). */
  forkStrokeM: number;
  upperClamp: ClampArmPose;
  lowerClamp: ClampArmPose;
  leftArmOffset: Vec3Tuple;
  rightArmOffset: Vec3Tuple;
  wheelYawRad: number;
  wheelTrailAxisOffsetM: number;
};

export type BikeFrameHierarchy = {
  /** Shared chassis roll applied to the entire frame (front + rear identical). */
  frameRollRad: number;
  /** Shared chassis pitch applied to the entire frame. */
  framePitchRad: number;
  frontRollRad: number;
  rearRollRad: number;
  /** Subtle suspension-driven chassis pitch trim (rad), capped to prevent false stoppies. */
  chassisPitchTrimRad: number;
  /** Vertical chassis squat (m, positive = drops closer to ground). */
  chassisSquatM: number;
  steering: SteeringLinkagePose;
};

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

/** Convert steering angle in degrees to clamped radians. */
export function clampSteerRad(steerDeg: number): number {
  const safe = Number.isFinite(steerDeg) ? steerDeg : 0;
  return (clamp(safe, -MAX_STEER_DEG, MAX_STEER_DEG) * Math.PI) / 180;
}

/** Positive compression stroke (m) relative to static sag. */
export function suspensionStrokeM(
  suspLengthM: number,
  restSagM = FORK_SAG_LENGTH_M,
): number {
  if (!Number.isFinite(suspLengthM)) return 0;
  return clamp(restSagM - suspLengthM, -0.08, 0.24);
}

/**
 * Derive head-tube / fork rake angle (rad) from an upper and lower point on the
 * fork or triple-clamp axis (+Y up, +Z forward). Clamped to realistic MX geometry.
 */
export function measureForkRakeRad(
  upper: { y: number; z: number } | null | undefined,
  lower: { y: number; z: number } | null | undefined,
  fallbackRad = CRF_STEERING_RAKE_RAD,
): number {
  if (!upper || !lower) return fallbackRad;
  const dy = upper.y - lower.y;
  const dz = lower.z - upper.z;
  if (!Number.isFinite(dy) || !Number.isFinite(dz) || dy < 0.05) return fallbackRad;
  const measured = Math.atan2(dz, dy);
  return clamp(measured, (20 * Math.PI) / 180, (34 * Math.PI) / 180);
}

/**
 * Compute the coupled two-arm triple-clamp & fork steering linkage pose.
 */
export function computeSteeringLinkage(
  steerDeg: number,
  frontSuspLengthM: number,
  options?: {
    rakeRad?: number;
    clampOffsetM?: number;
    forkHalfSpacingM?: number;
    clampSpanM?: number;
    axleOffsetM?: number;
    restSagM?: number;
  },
): SteeringLinkagePose {
  const rakeRad = options?.rakeRad ?? CRF_STEERING_RAKE_RAD;
  const clampOffsetM = options?.clampOffsetM ?? TRIPLE_CLAMP_OFFSET_M;
  const halfSpacing = options?.forkHalfSpacingM ?? FORK_HALF_SPACING_M;
  const clampSpan = options?.clampSpanM ?? TRIPLE_CLAMP_SPAN_M;
  const axleOffset = options?.axleOffsetM ?? AXLE_LUG_OFFSET_M;
  const restSag = options?.restSagM ?? FORK_SAG_LENGTH_M;

  const steerRad = clampSteerRad(steerDeg);
  const forkStrokeM = suspensionStrokeM(frontSuspLengthM, restSag);

  const upperY = clampSpan * 0.5;
  const lowerY = -clampSpan * 0.5;

  const upperClamp: ClampArmPose = {
    stemY: upperY,
    leftBore: [-halfSpacing, upperY, clampOffsetM],
    rightBore: [halfSpacing, upperY, clampOffsetM],
  };

  const lowerClamp: ClampArmPose = {
    stemY: lowerY,
    leftBore: [-halfSpacing, lowerY, clampOffsetM],
    rightBore: [halfSpacing, lowerY, clampOffsetM],
  };

  return {
    steerRad,
    rakeRad,
    forkStrokeM,
    upperClamp,
    lowerClamp,
    leftArmOffset: [-halfSpacing, 0, clampOffsetM],
    rightArmOffset: [halfSpacing, 0, clampOffsetM],
    wheelYawRad: steerRad,
    wheelTrailAxisOffsetM: clampOffsetM + axleOffset,
  };
}

/**
 * Unified front + rear bike frame hierarchy.
 *
 * Front and rear halves share the exact same parent roll (`frameRollRad`) and
 * pitch (`framePitchRad`) driven by `ChassisRig`; steering happens in the child
 * steering-stem frame tilted by `Rx(-rakeRad)`.
 */
export function computeBikeFrameHierarchy(
  frameRollRad: number,
  framePitchRad: number,
  steerDeg: number,
  frontSuspLengthM: number,
  rearSuspLengthM: number,
  options?: { wheelbaseM?: number; rakeRad?: number },
): BikeFrameHierarchy {
  const wheelbase = options?.wheelbaseM ?? DEFAULT_WHEELBASE_M;
  const forkStrokeM = suspensionStrokeM(frontSuspLengthM, FORK_SAG_LENGTH_M);
  const shockStrokeM = suspensionStrokeM(rearSuspLengthM, SHOCK_SAG_LENGTH_M);

  const suspAngleRad = Math.atan2(forkStrokeM - shockStrokeM, wheelbase);
  const chassisPitchTrimRad = clamp(suspAngleRad * 0.25, -0.045, 0.045);
  const chassisSquatM = clamp((forkStrokeM * 0.45 + shockStrokeM * 0.55) * 0.35, -0.04, 0.07);

  const steering = computeSteeringLinkage(steerDeg, frontSuspLengthM, {
    rakeRad: options?.rakeRad,
  });

  return {
    frameRollRad,
    framePitchRad,
    frontRollRad: frameRollRad,
    rearRollRad: frameRollRad,
    chassisPitchTrimRad,
    chassisSquatM,
    steering,
  };
}

/**
 * Map telemetry roll (deg) to Three.js rotation.z (rad) matching `ChassisRig`.
 * Default `leanSign = -1` matches `LEAN_FOLLOW` so in-game left (`roll < 0`)
 * rolls camera-left (`rotation.z > 0`) for the entire bike (front + rear).
 */
export function rigRollToThreeZ(rollDeg: number, leanSign = -1): number {
  const safe = Number.isFinite(rollDeg) ? rollDeg : 0;
  return ((safe * Math.PI) / 180) * (leanSign < 0 ? -1 : 1);
}

/**
 * Map `Pose6.pitch` (rad, positive = wheelie / nose-up) to Three.js rotation.x (rad).
 * With `pitchSign = -1` (`VISUAL_PITCH_SIGN`), wheelie (`pitch > 0`) gives negative Rx
 * which lifts `+Z` front upward.
 */
export function rigPitchToThreeX(posePitchRad: number, pitchSign = -1): number {
  const safe = Number.isFinite(posePitchRad) ? posePitchRad : 0;
  return safe * (pitchSign < 0 ? -1 : 1);
}
