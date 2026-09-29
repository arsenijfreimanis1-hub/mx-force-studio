import { crashAssessment, createCrashMemory, markRigHome, stepCrash, type CrashMemory } from "./crash";
import { createRigMemory, rigAtBase, stepRig, type RigMemory, type RigPose } from "./motion";
import { NEUTRAL_BODY, riderPose, type RiderPose } from "./rider";
import { normalizeTelemetry } from "./units";
import type { CrashAssessment } from "./crash";
import type { RiderBodyInputs, Telemetry } from "./types";

export type SimView = {
  pose: RigPose;
  crash: CrashAssessment;
  rider: RiderPose;
  /** 0–1 pre-crash ground impact limiter. */
  pcgi: number;
};

export type SimMemory = {
  crash: CrashMemory;
  rig: RigMemory;
};

export function createSim(): SimMemory {
  return {
    crash: createCrashMemory(),
    rig: createRigMemory(),
  };
}

export function stepSim(
  sim: SimMemory,
  raw: Telemetry,
  dt: number,
  body: RiderBodyInputs = NEUTRAL_BODY,
): SimView {
  const telemetry = normalizeTelemetry(raw);
  stepCrash(sim.crash, telemetry, dt);
  const home = sim.crash.phase !== "riding";
  const pose = stepRig(sim.rig, telemetry, dt, home);
  if (sim.crash.phase === "homing" && rigAtBase(pose)) markRigHome(sim.crash);
  const crash = crashAssessment(sim.crash);
  return {
    pose,
    crash,
    rider: riderPose(telemetry, crash, pose.roll, body),
    pcgi: sim.rig.pcgi,
  };
}
