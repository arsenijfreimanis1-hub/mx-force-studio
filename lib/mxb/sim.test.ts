import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SANDBOX, restTelemetry } from "./defaults";
import { SCENARIOS, telemetryForScenario } from "./demo";
import { buildForceModel } from "./forces";
import { ACTUATOR_LIMIT, basePose, calibratedLongitudinalTiltDeg, frontForkCompression } from "./motion";
import { frameAt, recordingDuration, type RecordingFrame } from "./recording";
import { neutralRider, riderPose } from "./rider";
import { createSim, stepSim } from "./sim";
import {
  computeBikeFrameHierarchy,
  computeSteeringLinkage,
  FORK_HALF_SPACING_M,
  rigPitchToThreeX,
  rigRollToThreeZ,
  STEERING_RAKE_RAD,
  TRIPLE_CLAMP_OFFSET_M,
} from "./steering";
import type { Telemetry } from "./types";

function run(telemetry: Telemetry, seconds: number, dt = 0.02) {
  const sim = createSim();
  let view = stepSim(sim, telemetry, 0);
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) view = stepSim(sim, telemetry, dt);
  return view;
}

test("parked rig stays at base and does not crash", () => {
  const view = run(restTelemetry(), 2);
  assert.equal(view.crash.phase, "riding");
  assert.ok(Math.abs(view.pose.roll) < 0.5);
  assert.ok(Math.abs(view.pose.pitch) < 0.5);
  assert.ok(Math.abs(view.pose.heave) < 0.01);
  assert.ok(Math.abs(view.pose.surge) < 0.01);
});

test("steady lean is carried by the roll joint, not by sway", () => {
  const roll = 32;
  const view = run(
    restTelemetry({
      roll,
      speedMs: 14,
      accelG: { x: -Math.tan((roll * Math.PI) / 180), y: 1.05, z: 0.05 },
      throttle: 0.5,
      gear: 3,
      wheelSpeed: [14, 14],
    }),
    2,
  );
  assert.equal(view.crash.phase, "riding");
  assert.ok(Math.abs(view.pose.roll - roll) < 1.5, `roll ${view.pose.roll}`);
  assert.ok(Math.abs(view.pose.sway) < 0.012, `sway ${view.pose.sway}`);
});

test("a whip in the air is not a crash, and roll stops at the joint limit", () => {
  const view = run(
    restTelemetry({
      roll: 88,
      pitch: 40,
      accelG: { x: 0.1, y: 0.05, z: 0.02 },
      wheelMaterial: [0, 0],
      speedMs: 18,
      wheelSpeed: [16, 16],
    }),
    1.2,
  );
  assert.equal(view.crash.crashed, false);
  assert.ok(Math.abs(view.pose.roll - ACTUATOR_LIMIT.roll) < 1);
});

test("ground attitude alone does not home the rig", () => {
  const view = run(
    restTelemetry({
      roll: 88,
      pitch: 70,
      rollRate: 200,
      pitchRate: 200,
      accelG: { x: -0.4, y: 1.1, z: 0 },
      speedMs: 2,
      wheelSpeed: [2, 2],
      wheelMaterial: [3, 3],
    }),
    1.2,
  );
  assert.equal(view.crash.crashed, false);
  assert.equal(view.crash.phase, "riding");
  assert.ok(Math.abs(view.pose.roll - ACTUATOR_LIMIT.roll) < 1.5, `roll ${view.pose.roll}`);
});

test("a steep jump face while rolling does not home the rig", () => {
  const pitch = 62;
  const view = run(
    restTelemetry({
      pitch,
      pitchRate: 90,
      speedMs: 16,
      wheelSpeed: [16, 16],
      wheelMaterial: [3, 3],
      accelG: { x: 0.1, y: 0.9, z: 0.2 },
      gear: 3,
      throttle: 0.6,
    }),
    1.2,
  );
  assert.equal(view.crash.phase, "riding");
  assert.equal(view.crash.crashed, false);
  // Follows chassis pitch up to the joint limit — does not slew home.
  assert.ok(view.pose.pitch > 15, `pitch ${view.pose.pitch}`);
  assert.ok(Math.abs(view.pose.pitch - ACTUATOR_LIMIT.pitch) < 1.5, `pitch ${view.pose.pitch}`);
});

test("a scrub lean at speed does not home the rig", () => {
  const roll = 78;
  const view = run(
    restTelemetry({
      roll,
      rollRate: 120,
      speedMs: 14,
      wheelSpeed: [14, 14],
      wheelMaterial: [3, 3],
      accelG: { x: -0.8, y: 1.0, z: 0.1 },
      gear: 3,
      throttle: 0.4,
    }),
    1.2,
  );
  assert.equal(view.crash.phase, "riding");
  assert.equal(view.crash.crashed, false);
  assert.ok(Math.abs(view.pose.roll - ACTUATOR_LIMIT.roll) < 1.5, `roll ${view.pose.roll}`);
});

test("an air whip reaches the roll ROM without PCGI starving it", () => {
  const sim = createSim();
  const air = restTelemetry({
    roll: 88,
    rollRate: 400,
    pitch: 25,
    pitchRate: 200,
    accelG: { x: 0.1, y: 0.05, z: 0.02 },
    velocity: { x: 0, y: -3, z: 16 },
    wheelMaterial: [0, 0],
    speedMs: 18,
    wheelSpeed: [16, 16],
  });
  let view = stepSim(sim, air, 0.02);
  for (let i = 0; i < 25; i++) view = stepSim(sim, air, 0.02);
  assert.equal(view.crash.crashed, false);
  assert.ok(Math.abs(view.pose.roll - ACTUATOR_LIMIT.roll) < 1, `roll ${view.pose.roll}`);
  assert.ok(view.pcgi < 0.95 || Math.abs(view.pose.roll) > 28, `pcgi ${view.pcgi}`);
});

test("the game crashed flag homes the rig even if the bike still looks upright", () => {
  const view = run(restTelemetry({ crashed: true, speedMs: 6, wheelSpeed: [6, 6] }), 1);
  assert.equal(view.crash.phase, "holding");
  assert.ok(view.crash.reasons.includes("rider off the bike"));
  assert.ok(Math.abs(view.pose.pitch) < 0.5);
  assert.ok(Math.abs(view.pose.roll) < 0.5);
});

test("after the bike is upright again the rig leaves base and tracks", () => {
  const sim = createSim();
  const crashed = restTelemetry({ crashed: true, speedMs: 2, wheelSpeed: [2, 2] });
  for (let i = 0; i < 60; i++) stepSim(sim, crashed, 0.02);
  const upright = restTelemetry({
    crashed: false,
    roll: 12,
    speedMs: 8,
    wheelSpeed: [8, 8],
    gear: 2,
    throttle: 0.3,
  });
  let view = stepSim(sim, upright, 0.02);
  for (let i = 0; i < 80; i++) view = stepSim(sim, upright, 0.02);
  assert.equal(view.crash.phase, "riding");
  assert.ok(view.pose.roll > 8, `roll resumed at ${view.pose.roll}`);
});

test("longitudinal acceleration washes out of surge and remains as pitch tilt", () => {
  const sim = createSim();
  const sample = restTelemetry({
    accelG: { x: 0, y: 1, z: 0.8 },
    speedMs: 12,
    wheelSpeed: [12, 12],
    gear: 2,
    throttle: 0.8,
  });
  let early = stepSim(sim, sample, 0.02);
  for (let i = 0; i < 10; i++) early = stepSim(sim, sample, 0.02);
  assert.ok(early.pose.surge > 0.01, `onset surge ${early.pose.surge}`);
  let late = early;
  for (let i = 0; i < 200; i++) late = stepSim(sim, sample, 0.02);
  assert.ok(Math.abs(late.pose.surge) < 0.015, `washed surge ${late.pose.surge}`);
  assert.ok(late.pose.pitch > 5, `tilt pitch ${late.pose.pitch}`);
  assert.equal(late.pose.roll, 0);
});

test("leaving the ground drops the heave joint", () => {
  const sim = createSim();
  const ground = restTelemetry();
  for (let i = 0; i < 30; i++) stepSim(sim, ground, 0.02);
  const air = restTelemetry({
    accelG: { x: 0, y: 0.02, z: 0.05 },
    wheelMaterial: [0, 0],
    speedMs: 16,
    wheelSpeed: [14, 14],
  });
  let view = stepSim(sim, air, 0.02);
  for (let i = 0; i < 8; i++) view = stepSim(sim, air, 0.02);
  assert.ok(view.pose.heave < -0.02, `heave ${view.pose.heave}`);
  assert.equal(view.crash.crashed, false);
});

test("m/s^2 packets from the game are read as G before the rig moves", () => {
  const view = run(
    restTelemetry({
      accelG: { x: 0, y: 9.80665, z: 0 },
    }),
    1.5,
  );
  assert.equal(view.crash.crashed, false);
  assert.ok(Math.abs(view.pose.heave) < 0.01, `heave ${view.pose.heave}`);
});

test("demo crash homes the rig and tracks again after the respawn", () => {
  const sim = createSim();
  let sawCrash = false;
  let sawHome = false;
  let sawResume = false;
  const dt = 0.02;
  for (let i = 0; i < 9 / dt; i++) {
    const time = i * dt;
    const view = stepSim(sim, telemetryForScenario("crash", time, DEFAULT_SANDBOX), dt);
    if (view.crash.crashed) sawCrash = true;
    if (view.crash.phase === "holding" && Math.abs(view.pose.roll) < 1) sawHome = true;
    if (sawHome && time > 6 && view.crash.phase === "riding") sawResume = true;
  }
  assert.equal(sawCrash, true);
  assert.equal(sawHome, true);
  assert.equal(sawResume, true);
});

test("ordinary demo cases stay rideable", () => {
  for (const scenario of SCENARIOS) {
    if (scenario.id === "crash" || scenario.id === "sandbox") continue;
    const sim = createSim();
    for (let i = 0; i < 150; i++) {
      const view = stepSim(
        sim,
        telemetryForScenario(scenario.id, i * 0.02, DEFAULT_SANDBOX),
        0.02,
      );
      assert.equal(view.crash.crashed, false, scenario.id);
    }
  }
});

test("compression damping adds force and wheelspin gives up grip", () => {
  const event = {
    riderName: "You",
    bikeId: "250f",
    bikeName: "250",
    gears: 5,
    maxRpm: 14000,
    limiter: 14400,
    shiftRpm: 12800,
    maxFuel: 6,
    suspMaxTravel: [0.31, 0.312] as [number, number],
    steerLock: 48,
    category: "MX2",
    trackId: "studio",
    trackName: "studio",
    trackLength: 0,
  };
  const still = buildForceModel(
    restTelemetry({ suspLength: [0.1, 0.1], suspVelocity: [0, 0] }),
    event,
  );
  const compressing = buildForceModel(
    restTelemetry({ suspLength: [0.1, 0.1], suspVelocity: [-0.6, -0.6] }),
    event,
  );
  const extending = buildForceModel(
    restTelemetry({ suspLength: [0.1, 0.1], suspVelocity: [0.6, 0.6] }),
    event,
  );
  const fork = (model: ReturnType<typeof buildForceModel>) =>
    model.forces.find((force) => force.id === "fork")!;
  assert.ok(fork(compressing).magnitude > fork(still).magnitude);
  assert.ok(fork(still).magnitude > fork(extending).magnitude);

  const hooked = buildForceModel(
    restTelemetry({
      gear: 2,
      throttle: 1,
      clutch: 0,
      speedMs: 10,
      wheelSpeed: [10, 10.4],
    }),
    event,
  );
  const spinning = buildForceModel(
    restTelemetry({
      gear: 2,
      throttle: 1,
      clutch: 0,
      speedMs: 10,
      wheelSpeed: [10, 26],
    }),
    event,
  );
  const drive = (model: ReturnType<typeof buildForceModel>) =>
    model.forces.find((force) => force.id === "drive")!;
  assert.ok(drive(hooked).magnitude > drive(spinning).magnitude);
  assert.ok(drive(hooked).magnitude <= hooked.loadRearN * 1.15 + 1);

  const braking = buildForceModel(
    restTelemetry({ accelG: { x: 0, y: 1, z: -0.9 }, speedMs: 16, wheelSpeed: [14, 15] }),
    event,
  );
  const coast = buildForceModel(restTelemetry({ speedMs: 16, wheelSpeed: [16, 16] }), event);
  assert.ok(braking.loadFrontN > coast.loadFrontN);

  const gyro = buildForceModel(
    restTelemetry({ rollRate: 40, wheelSpeed: [12, 12], speedMs: 12 }),
    event,
  ).forces.find((force) => force.id === "gyro")!;
  assert.ok(gyro.direction.y > 0.9);
  assert.ok(Math.abs(gyro.direction.z) < 0.1);
});

test("rider weight shifts with the bike and the head stays level", () => {
  const riding = {
    phase: "riding" as const,
    crashed: false,
    reasons: [],
    separation: 0,
    throwDir: { x: 0, y: 0, z: 0 },
  };
  const coast = riderPose(restTelemetry(), riding, 0);
  const stopped = riderPose(
    restTelemetry({
      frontBrake: 1,
      rearBrake: 1,
      throttle: 1,
      rpm: 11000,
      accelG: { x: 0, y: 1.1, z: -0.8 },
      pitch: -6,
    }),
    riding,
    0,
  );
  assert.ok(Math.abs(stopped.hip[2] - coast.hip[2]) < 1e-6);
  assert.ok(Math.abs(stopped.torsoPitch - coast.torsoPitch) < 1e-6);

  const brake = riderPose(
    restTelemetry({
      frontBrake: 1,
      accelG: { x: 0, y: 1.1, z: -0.8 },
      pitch: -6,
      speedMs: 12,
      wheelSpeed: [10, 12],
    }),
    riding,
    0,
  );
  assert.ok(brake.hip[2] < coast.hip[2] - 0.04);
  assert.ok(brake.torsoPitch > coast.torsoPitch);
  assert.ok(brake.kneeBend > coast.kneeBend);

  const lean = riderPose(
    restTelemetry({ roll: 30, accelG: { x: -0.55, y: 1.05, z: 0.1 } }),
    riding,
    30,
  );
  assert.ok(lean.leftKneeX < -0.12);
  assert.ok(lean.hip[0] > 0.08, `hip x ${lean.hip[0]}`);
  const sitting = riderPose(
    restTelemetry({ roll: 0, wheelMaterial: [3, 3] }),
    riding,
    0,
    { sit: 1, leanFB: 0.4, leanLR: 0.5 },
  );
  const standing = riderPose(
    restTelemetry({ roll: 0, wheelMaterial: [3, 3] }),
    riding,
    0,
    { sit: 0, leanFB: 0, leanLR: 0 },
  );
  assert.ok(sitting.hip[2] < standing.hip[2] - 0.02, `sit hip z ${sitting.hip[2]} vs ${standing.hip[2]}`);
  assert.ok(sitting.hip[0] > standing.hip[0] + 0.03, `rider lean lr ${sitting.hip[0]}`);
  assert.ok(sitting.torsoPitch < standing.torsoPitch, `sit torso ${sitting.torsoPitch}`);
  const chassis = (30 * Math.PI) / 180;
  const headWorld = chassis + lean.torsoRoll + lean.headRoll;
  assert.ok(Math.abs(headWorld) < 1e-6);
});

test("revving or braking at a stop does not surge or tilt the rig", () => {
  const view = run(
    restTelemetry({
      throttle: 1,
      frontBrake: 1,
      rpm: 12000,
      gear: 2,
      accelG: { x: 0.4, y: 1, z: 0.7 },
    }),
    2,
  );
  assert.equal(view.crash.phase, "riding");
  assert.ok(Math.abs(view.pose.surge) < 0.005, `surge ${view.pose.surge}`);
  assert.ok(Math.abs(view.pose.sway) < 0.005, `sway ${view.pose.sway}`);
  assert.ok(Math.abs(view.pose.pitch) < 0.5, `pitch ${view.pose.pitch}`);
});

test("a hard landing is rate-limited before the bars can snap", () => {
  const sim = createSim();
  const falling = restTelemetry({
    accelG: { x: 0, y: 0.05, z: 0 },
    velocity: { x: 0, y: -7, z: 12 },
    pitch: 8,
    wheelMaterial: [0, 0],
    speedMs: 12,
    wheelSpeed: [12, 12],
  });
  let view = stepSim(sim, falling, 0.02);
  for (let i = 0; i < 20; i++) view = stepSim(sim, falling, 0.02);
  assert.equal(view.crash.crashed, false);
  assert.ok(view.pcgi > 0.4, `armed pcgi ${view.pcgi}`);
  const before = view.pose.pitch;
  const hit = restTelemetry({
    accelG: { x: 0, y: 4.5, z: -0.2 },
    velocity: { x: 0, y: -2, z: 12 },
    pitch: -12,
    pitchRate: 220,
    wheelMaterial: [3, 3],
    speedMs: 12,
    wheelSpeed: [12, 12],
  });
  view = stepSim(sim, hit, 0.02);
  assert.equal(view.crash.crashed, false);
  assert.ok(view.pcgi > 0.5, `impact pcgi ${view.pcgi}`);
  assert.ok(Math.abs(view.pose.pitch - before) < 0.7, `pitch step ${view.pose.pitch - before}`);
});

test("whoops do not trip the impact limiter", () => {
  const sim = createSim();
  let peak = 0;
  for (let i = 0; i < 200; i++) {
    const view = stepSim(sim, telemetryForScenario("whoops", i * 0.02, DEFAULT_SANDBOX), 0.02);
    peak = Math.max(peak, view.pcgi);
  }
  assert.ok(peak < 0.15, `pcgi ${peak}`);
});

test("replay holds the recorded frame until the next sample", () => {
  const riding = {
    phase: "riding" as const,
    crashed: false,
    reasons: [] as string[],
    separation: 0,
    throwDir: { x: 0, y: 0, z: 0 },
  };
  const frames: RecordingFrame[] = [
    {
      t: 0,
      telemetry: restTelemetry(),
      pose: basePose(),
      rider: neutralRider(),
      crash: riding,
      pcgi: 0,
    },
    {
      t: 0.5,
      telemetry: restTelemetry({ roll: 10 }),
      pose: { ...basePose(), roll: 10 },
      rider: neutralRider(),
      crash: riding,
      pcgi: 0.2,
    },
  ];
  assert.equal(frameAt(frames, 0.4)?.pose.roll, 0);
  assert.equal(frameAt(frames, 0.5)?.pose.roll, 10);
  assert.equal(frameAt(frames, 2)?.pose.roll, 10);
  assert.equal(frameAt(frames, 2)?.pcgi, 0.2);
  assert.equal(recordingDuration(frames), 0.5);
  assert.equal(frameAt([], 1), null);
});

test("airborne jump preserves launch velocity, follows gravity arc, and carries rotational momentum without phantom sway", () => {
  const sim = createSim();
  // Climb a jump face at speed with upward velocity and slight whip yaw/pitch rate.
  const ramp = restTelemetry({
    speedMs: 20,
    wheelSpeed: [20, 20.5],
    velocity: { x: 0, y: 5.5, z: 19.2 },
    accelG: { x: 0, y: 1.4, z: 0.2 },
    pitch: 15,
    pitchRate: -18,
    roll: 6,
    rollRate: 25,
    yaw: 10,
    yawRate: 30,
    wheelMaterial: [3, 3],
  });
  for (let i = 0; i < 15; i++) stepSim(sim, ramp, 0.02);

  // Leave the lip: telemetry gives 0g free-fall and zeroed wheel contact.
  const airBase = restTelemetry({
    speedMs: 20,
    wheelSpeed: [19, 20],
    velocity: { x: 0, y: 0, z: 19.2 },
    accelG: { x: 0, y: 0.02, z: 0.01 },
    pitch: 15,
    pitchRate: 0,
    roll: 12,
    rollRate: 0,
    yaw: 10,
    yawRate: 0,
    wheelMaterial: [0, 0],
    suspLength: [0.305, 0.31],
  });

  // Immediately after takeoff: launch velocity drives heave UP, and rotational momentum carries yaw.
  let early = stepSim(sim, airBase, 0.02);
  for (let i = 0; i < 6; i++) early = stepSim(sim, airBase, 0.02);
  assert.ok(early.pose.heave > 0.03, `expected positive launch heave, got ${early.pose.heave}`);
  assert.ok(early.pose.yaw > 2, `expected preserved yaw momentum, got ${early.pose.yaw}`);
  assert.ok(Math.abs(early.pose.sway) < 0.02, `expected no phantom mid-air sway, got ${early.pose.sway}`);

  // Later in flight: gravity reverses airVy and brings heave down coherently.
  let late = early;
  for (let i = 0; i < 55; i++) late = stepSim(sim, airBase, 0.02);
  assert.ok(late.pose.heave < -0.02, `expected gravity descent heave, got ${late.pose.heave}`);
  assert.equal(late.crash.crashed, false);
});

test("braking pitch is calibrated to real front fork compression instead of full stoppie", () => {
  // Moderate MX braking: forks compress slightly (0.205 -> 0.165m), chassis pitches -4 deg.
  const lightBrake = restTelemetry({
    speedMs: 18,
    wheelSpeed: [16, 17],
    accelG: { x: 0, y: 1.05, z: -0.95 },
    pitch: -4,
    frontBrake: 0.85,
    rearBrake: 0.3,
    suspLength: [0.165, 0.22],
    wheelMaterial: [3, 3],
  });
  assert.ok(frontForkCompression(lightBrake) < 0.25);
  assert.ok(Math.abs(calibratedLongitudinalTiltDeg(lightBrake, -0.95)) < 3.0);

  const view = run(lightBrake, 2);
  // Must stay near real ~-4 to -6.5 deg pitch, NOT a -15..-20 deg stoppie.
  assert.ok(view.pose.pitch < -3.5, `expected slight nose dip, got ${view.pose.pitch}`);
  assert.ok(view.pose.pitch > -7.5, `over-pitched into stoppie: ${view.pose.pitch}`);

  // Genuine stoppie telemetry (deep fork compression + rear off ground + steep chassis pitch) still pitches steeply.
  const realStoppie = restTelemetry({
    speedMs: 12,
    wheelSpeed: [11, 8],
    accelG: { x: 0, y: 1.0, z: -1.1 },
    pitch: -18,
    frontBrake: 1,
    suspLength: [0.05, 0.31],
    wheelMaterial: [3, 0],
  });
  const stoppieView = run(realStoppie, 1.5);
  assert.ok(stoppieView.pose.pitch < -15, `real stoppie should pitch steeply, got ${stoppieView.pose.pitch}`);
});

test("two-arm triple-clamp steering yaws front axle around the real raked stem axis", () => {
  const straight = computeSteeringLinkage(0, 0, STEERING_RAKE_RAD);
  const left = computeSteeringLinkage(25, 0, STEERING_RAKE_RAD);
  const right = computeSteeringLinkage(-25, 0, STEERING_RAKE_RAD);
  const compressed = computeSteeringLinkage(0, 0.08, STEERING_RAKE_RAD);

  // Raked steering stem axis tilts backward (+Y up, -Z back).
  assert.ok(straight.stemAxis.y > 0.85 && straight.stemAxis.z < -0.35);

  // Twin fork clamps maintain exact fork spacing and triple-clamp offset distance from stem axis.
  const mountRadius = Math.hypot(FORK_HALF_SPACING_M, TRIPLE_CLAMP_OFFSET_M);
  const leftUpperR = Math.hypot(left.upperLeftMount.x, left.upperLeftMount.z);
  const rightUpperR = Math.hypot(left.upperRightMount.x, left.upperRightMount.z);
  assert.ok(Math.abs(leftUpperR - mountRadius) < 1e-6);
  assert.ok(Math.abs(rightUpperR - mountRadius) < 1e-6);

  // Left and right steer are symmetric around the stem axis and displace axle laterally.
  assert.ok(Math.abs(left.axleCenter.x + right.axleCenter.x) < 1e-6);
  assert.ok(Math.abs(left.axleCenter.z - right.axleCenter.z) < 1e-6);
  assert.ok(left.axleCenter.x > 0.01, `left steer axle x ${left.axleCenter.x}`);
  assert.ok(right.axleCenter.x < -0.01, `right steer axle x ${right.axleCenter.x}`);

  // Fork compression slides the axle UP along the fork axis.
  assert.ok(compressed.axleCenter.y > straight.axleCenter.y + 0.075);
});

test("front and rear frame segments share identical roll on right and left lean", () => {
  const rightLean = restTelemetry({ roll: -28, pitch: 4, steer: -12, speedMs: 15, wheelSpeed: [15, 15] });
  const rightHierarchy = computeBikeFrameHierarchy(rightLean, { pitch: 4, roll: -28 }, true);
  assert.equal(rightHierarchy.frontRollRad, rightHierarchy.rearRollRad);
  assert.equal(rightHierarchy.rearRollRad, rightHierarchy.frameRollRad);
  // Right lean (roll < 0) maps to positive Three.js Rz (tilts +Y top toward -X rider right).
  assert.ok(rigRollToThreeZ(-28) > 0);
  // Nose up (pitch > 0) maps to negative Three.js Rx (lifts +Z front upward).
  assert.ok(rigPitchToThreeX(12) < 0);

  const leftLean = restTelemetry({ roll: 30, pitch: -5, steer: 10, speedMs: 15, wheelSpeed: [15, 15] });
  const leftHierarchy = computeBikeFrameHierarchy(leftLean, { pitch: -5, roll: 30 }, true);
  assert.equal(leftHierarchy.frontRollRad, leftHierarchy.rearRollRad);
  assert.ok(rigRollToThreeZ(30) < 0);

  // Demo right-berm produces clean right lean without inverted lateral G sway.
  const sim = createSim();
  let view = stepSim(sim, telemetryForScenario("right-berm", 0, DEFAULT_SANDBOX), 0);
  for (let i = 1; i <= 100; i++) {
    view = stepSim(sim, telemetryForScenario("right-berm", i * 0.02, DEFAULT_SANDBOX), 0.02);
  }
  assert.ok(view.pose.roll < -20, `right-berm roll ${view.pose.roll}`);
  assert.ok(Math.abs(view.pose.sway) < 0.02, `right-berm sway ${view.pose.sway}`);
});
