import type { CrashAssessment } from "./crash";
import { motionCueScale } from "./motion";
import type { RiderBodyInputs, Telemetry } from "./types";

/**
 * Rider pose in the chassis frame. The chassis roll is whatever the rig is
 * actually doing. The rider does not copy that roll: hips slide to the
 * outside of the lean, the torso stays more upright, and the head is held
 * level in the world. Sit, F/B lean, and L/R lean come from the user's
 * controller binds (or the sandbox). Braking and drive shift the hips only
 * once the bike is actually moving. A wheelie still moves the hips with the
 * pitch. Vertical load and fork travel bend the knees.
 */

export const NEUTRAL_BODY: RiderBodyInputs = { sit: 0, leanFB: 0, leanLR: 0 };
export type RiderPose = {
  hip: [number, number, number];
  torsoPitch: number;
  torsoRoll: number;
  /** Roll of the head relative to the torso. */
  headRoll: number;
  kneeBend: number;
  leftKneeX: number;
  rightKneeX: number;
  elbowBend: number;
  steer: number;
  separation: number;
  throwOffset: [number, number, number];
  tumble: number;
};

const ATTACK_PITCH = 0.4;

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function neutralRider(): RiderPose {
  return {
    hip: [0, 0, 0],
    torsoPitch: ATTACK_PITCH,
    torsoRoll: 0,
    headRoll: 0,
    kneeBend: 0.02,
    leftKneeX: -0.1,
    rightKneeX: 0.1,
    elbowBend: 0.25,
    steer: 0,
    separation: 0,
    throwOffset: [0, 0, 0],
    tumble: 0,
  };
}

export function riderPose(
  telemetry: Telemetry,
  crash: CrashAssessment,
  displayedRollDeg: number,
  body: RiderBodyInputs = NEUTRAL_BODY,
): RiderPose {
  const riding = crash.phase === "riding";
  const w = riding ? 1 : 0;
  const brake = Math.max(telemetry.frontBrake, telemetry.rearBrake * 0.65);
  const az = telemetry.accelG.z;
  const ay = telemetry.accelG.y;
  const gameRoll = (telemetry.roll * Math.PI) / 180;
  const shownRoll = (displayedRollDeg * Math.PI) / 180;
  const wheelie = clamp(telemetry.pitch / 25, 0, 1);
  const moving = motionCueScale(telemetry);
  const sit = clamp(body.sit, 0, 1) * w;
  const leanFB = clamp(body.leanFB, -1, 1) * w;
  const leanLR = clamp(body.leanLR, -1, 1) * w;
  const longShift = (-0.08 * brake - 0.04 * Math.max(-az, 0)) * moving;

  // Sit slides the hips back and down onto the seat; F/B lean tucks or sits up.
  const hipZ = (longShift + 0.055 * wheelie - 0.07 * sit + 0.05 * leanFB) * w;
  // Outside of the lean, plus rider L/R lean and lateral load once moving.
  const hipX =
    (Math.sin(gameRoll) * 0.24 + leanLR * 0.1 - telemetry.accelG.x * 0.05 * moving) * w;
  const frontTravel = clamp((0.31 - telemetry.suspLength[0]) / 0.31, 0, 1);
  const rearTravel = clamp((0.312 - telemetry.suspLength[1]) / 0.312, 0, 1);
  const kneeBend =
    clamp(
      0.05 * Math.max(0, ay - 1) +
        0.055 * brake * moving +
        0.045 * (frontTravel + rearTravel) * 0.5 +
        0.09 * (1 - sit) -
        0.04 * sit,
      0,
      0.18,
    ) * w;
  const light = ay < 0.85 ? clamp((1 - ay) * 0.035, 0, 0.045) * w : 0;
  const hipY = (-kneeBend + light - 0.045 * sit) * (riding ? 1 : 0);

  const inside = Math.sin(gameRoll);
  const leftKneeX = -0.1 - Math.max(inside, 0) * 0.16 * w - Math.max(leanLR, 0) * 0.04 * w;
  const rightKneeX = 0.1 + Math.max(-inside, 0) * 0.16 * w + Math.max(-leanLR, 0) * 0.04 * w;

  const torsoRoll = (-gameRoll * 0.48 + leanLR * 0.22) * w;
  const torsoPitch =
    ATTACK_PITCH * (1 - 0.55 * sit) +
    ((0.24 * brake + 0.12 * Math.max(-az, 0)) * moving - 0.1 * wheelie - 0.18 * leanFB + 0.12 * sit) *
      w;
  const headRoll = -shownRoll - torsoRoll;

  const sep = crash.separation;
  return {
    hip: [hipX, hipY, hipZ],
    torsoPitch,
    torsoRoll,
    headRoll,
    kneeBend,
    leftKneeX,
    rightKneeX,
    elbowBend: clamp(0.22 + kneeBend * 1.6 + brake * 0.25 * moving, 0.15, 0.85) * (riding ? 1 : 0.4),
    steer: ((telemetry.steer * Math.PI) / 180) * w,
    separation: sep,
    throwOffset: [
      crash.throwDir.x * sep,
      crash.throwDir.y * sep,
      crash.throwDir.z * sep,
    ],
    tumble: sep,
  };
}

/** Grip in the chassis group that also contains the rider (meters). */
export function gripLocal(side: -1 | 1, steer: number): [number, number, number] {
  const rake = (26.1 * Math.PI) / 180;
  const lx = side * 0.36;
  const ly = 0.18;
  const lz = -0.01;
  const rx = lx * Math.cos(steer) + lz * Math.sin(steer);
  const rz = -lx * Math.sin(steer) + lz * Math.cos(steer);
  // Forward-raked steering head Rx(-rake): local +Y points up-and-back.
  const y = 0.78 + ly * Math.cos(rake) + rz * Math.sin(rake);
  const z = 0.48 - ly * Math.sin(rake) + rz * Math.cos(rake);
  return [rx, y, z];
}
