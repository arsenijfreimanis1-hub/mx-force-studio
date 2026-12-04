import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AXLE_LUG_OFFSET_M,
  CRF_STEERING_RAKE_RAD,
  FORK_HALF_SPACING_M,
  FORK_LOWER_PART_IDS,
  FORK_SAG_LENGTH_M,
  MAX_STEER_DEG,
  SHOCK_SAG_LENGTH_M,
  TRIPLE_CLAMP_OFFSET_M,
  computeBikeFrameHierarchy,
  computeSteeringLinkage,
  measureForkRakeRad,
  rigPitchToThreeX,
  rigRollToThreeZ,
  suspensionStrokeM,
} from "./steering.ts";
import { STEER_PART_IDS } from "./exc-parts.ts";

test("two-arm triple-clamp linkage keeps left/right bores symmetric around the raked stem", () => {
  const pose = computeSteeringLinkage(22, 0.14);
  assert.ok(Math.abs(pose.steerRad - (22 * Math.PI) / 180) < 1e-6);
  assert.equal(pose.wheelYawRad, pose.steerRad);
  assert.equal(pose.rakeRad, CRF_STEERING_RAKE_RAD);

  assert.equal(pose.upperClamp.leftBore[0], -FORK_HALF_SPACING_M);
  assert.equal(pose.upperClamp.rightBore[0], FORK_HALF_SPACING_M);
  assert.equal(pose.upperClamp.leftBore[2], TRIPLE_CLAMP_OFFSET_M);
  assert.equal(pose.lowerClamp.leftBore[0], -FORK_HALF_SPACING_M);
  assert.equal(pose.lowerClamp.rightBore[0], FORK_HALF_SPACING_M);
  assert.ok(pose.upperClamp.stemY > pose.lowerClamp.stemY);
  assert.equal(pose.wheelTrailAxisOffsetM, TRIPLE_CLAMP_OFFSET_M + AXLE_LUG_OFFSET_M);
  assert.ok(pose.forkStrokeM > 0.05, "compressed fork yields positive compression stroke");
});

test("steering angle clamps to physical fork lock", () => {
  const right = computeSteeringLinkage(80, FORK_SAG_LENGTH_M);
  const left = computeSteeringLinkage(-80, FORK_SAG_LENGTH_M);
  const maxRad = (MAX_STEER_DEG * Math.PI) / 180;
  assert.ok(Math.abs(right.steerRad - maxRad) < 1e-6);
  assert.ok(Math.abs(left.steerRad + maxRad) < 1e-6);
});

test("measureForkRakeRad derives CRF rake angle from upper/lower fork points", () => {
  // Real Honda CRF 450 GLB fork centers: fork_l (y=0.621, z=0.475) -> fork_lower_l (y=-0.009, z=0.809)
  const rake = measureForkRakeRad({ y: 0.6205, z: 0.4745 }, { y: -0.0085, z: 0.8085 });
  const deg = (rake * 180) / Math.PI;
  assert.ok(deg > 25 && deg < 30, `expected CRF rake near 27.5°, got ${deg.toFixed(2)}°`);
  // Invalid inputs fall back safely
  assert.equal(measureForkRakeRad(null, null), CRF_STEERING_RAKE_RAD);
});

test("every lower-fork telescoping part belongs to STEER_PART_IDS", () => {
  const steerSet = new Set<string>(STEER_PART_IDS);
  for (const id of FORK_LOWER_PART_IDS) {
    assert.ok(steerSet.has(id), `${id} should be part of STEER_PART_IDS`);
  }
});

test("rear lean hierarchy matches front roll across left, right, and upright leans", () => {
  for (const rollDeg of [-35, -15, 0, 18, 40]) {
    const rollRad = rigRollToThreeZ(rollDeg);
    const pitchRad = rigPitchToThreeX(0.12);
    const h = computeBikeFrameHierarchy(rollRad, pitchRad, -12, 0.16, 0.18);
    assert.equal(h.frontRollRad, h.rearRollRad);
    assert.equal(h.frontRollRad, h.frameRollRad);
  }
});

test("chassis pitch trim stays subtle under full front fork compression (no exaggerated stoppie)", () => {
  const h = computeBikeFrameHierarchy(0, 0, 0, 0.04, SHOCK_SAG_LENGTH_M);
  assert.ok(Math.abs(h.chassisPitchTrimRad) <= 0.045 + 1e-6);
  assert.ok(h.chassisSquatM > 0 && h.chassisSquatM <= 0.07);
  assert.equal(suspensionStrokeM(FORK_SAG_LENGTH_M), 0);
});
