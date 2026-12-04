import { DEFAULT_WHEELBASE_M, GRAVITY } from "./bike";
import { REST_SUSP } from "./defaults";
import type { Telemetry } from "./types";

/**
 * Serial motorcycle rig. Six actuators, one joint each, stacked base → rider:
 *
 *   yaw (rotary) → surge (linear) → sway (linear) → heave (linear)
 *     → pitch (rotary) → roll (rotary)
 *
 * The command for each joint is that degree of freedom. Forward kinematics is
 * the product of those six transforms. There is no leg-length solver.
 *
 * A deck on four vertical posts cannot do this. Heave, pitch, and roll already
 * determine the height of every point on a rigid plane,
 *
 *   h(x, z) = heave + x * sin(roll) - z * sin(pitch)
 *
 * so the fourth post length is fixed by the other three (h_fl + h_rr = h_fr + h_rl).
 * It adds no degree of freedom, and the deck still cannot surge, sway, or yaw.
 *
 * This is not a Stewart platform either. A hexapod couples six angled legs into
 * one parallel mechanism. Here each actuator owns one joint, and the joints do
 * not fight each other.
 *
 * Cueing is classical washout, with the motorcycle exception that chassis roll
 * and pitch are followed directly (they are the lean and the wheelie). Sustained
 * acceleration that the attitude does not already produce becomes a slow tilt.
 * The onset that does not fit in the tilt goes to the linear joints and washes
 * back to center. Yaw follows yaw rate only — heading itself is unbounded.
 */

export type ActuatorId = "yaw" | "surge" | "sway" | "heave" | "pitch" | "roll";

export type RigPose = Record<ActuatorId, number>;

export const ACTUATOR_LIMIT: Record<ActuatorId, number> = {
  yaw: 15,
  surge: 0.14,
  sway: 0.1,
  heave: 0.11,
  pitch: 22,
  roll: 32,
};

export const ACTUATOR_META: {
  id: ActuatorId;
  name: string;
  unit: string;
  linear: boolean;
}[] = [
  { id: "yaw", name: "Yaw", unit: "°", linear: false },
  { id: "surge", name: "Surge", unit: "m", linear: true },
  { id: "sway", name: "Sway", unit: "m", linear: true },
  { id: "heave", name: "Heave", unit: "m", linear: true },
  { id: "pitch", name: "Pitch", unit: "°", linear: false },
  { id: "roll", name: "Roll", unit: "°", linear: false },
];

const RATE: Record<ActuatorId, number> = {
  yaw: 55,
  surge: 0.55,
  sway: 0.5,
  heave: 0.7,
  pitch: 70,
  roll: 90,
};

const HOME_RATE = 1.7;

type Channel = { y: number; x: number };

export type RigMemory = {
  surge: Channel;
  sway: Channel;
  heave: Channel;
  yaw: Channel;
  pitchRate: Channel;
  rollRate: Channel;
  unmatched: number;
  pose: RigPose;
  wasHome: boolean;
  /** Pre-crash ground impact. 0 = clear, 1 = the bars are being protected. */
  pcgi: number;
  prevAy: number;
  haveAy: boolean;
  /** Armed while a fall is coming, through the hit, until the bike is calm. */
  fallArmed: boolean;
  /** Airborne ballistic & rotational momentum state preserved from last ground contact. */
  wasAirborne: boolean;
  airTime: number;
  airVy: number;
  airHeight: number;
  launchYaw: number;
  airPitch: number;
  airRoll: number;
  airYaw: number;
  airPitchRate: number;
  airRollRate: number;
  airYawRate: number;
  prevAirPitch: number;
  prevAirRoll: number;
  prevAirYaw: number;
  prevAirVelY: number;
  haveGround: boolean;
  lastGroundVelY: number;
  lastGroundPitch: number;
  lastGroundRoll: number;
  lastGroundYaw: number;
  lastGroundPitchRate: number;
  lastGroundRollRate: number;
  lastGroundYawRate: number;
};

const DEG = Math.PI / 180;

function wrapDeg(angle: number) {
  let a = (((angle + 180) % 360) + 360) % 360 - 180;
  if (a < -180) a += 360;
  return a;
}

function channel(): Channel {
  return { y: 0, x: 0 };
}

export function basePose(): RigPose {
  return { yaw: 0, surge: 0, sway: 0, heave: 0, pitch: 0, roll: 0 };
}

export function createRigMemory(): RigMemory {
  return {
    surge: channel(),
    sway: channel(),
    heave: channel(),
    yaw: channel(),
    pitchRate: channel(),
    rollRate: channel(),
    unmatched: 0,
    pose: basePose(),
    wasHome: false,
    pcgi: 0,
    prevAy: 1,
    haveAy: false,
    fallArmed: false,
    wasAirborne: false,
    airTime: 0,
    airVy: 0,
    airHeight: 0,
    launchYaw: 0,
    airPitch: 0,
    airRoll: 0,
    airYaw: 0,
    airPitchRate: 0,
    airRollRate: 0,
    airYawRate: 0,
    prevAirPitch: 0,
    prevAirRoll: 0,
    prevAirYaw: 0,
    prevAirVelY: 0,
    haveGround: false,
    lastGroundVelY: 0,
    lastGroundPitch: 0,
    lastGroundRoll: 0,
    lastGroundYaw: 0,
    lastGroundPitchRate: 0,
    lastGroundRollRate: 0,
    lastGroundYawRate: 0,
  };
}

/**
 * Sustained surge, sway, and tilt need the bike to actually be moving.
 * Throttle and brake at a standstill are not acceleration.
 */
export function motionCueScale(t: Telemetry) {
  const speed = Math.max(
    Math.abs(t.speedMs),
    Math.abs(t.wheelSpeed[0]),
    0.5 * Math.abs(t.wheelSpeed[1]),
  );
  return clamp((speed - 1) / 2.5, 0, 1);
}

function onGround(t: Telemetry) {
  return t.wheelMaterial[0] > 0 || t.wheelMaterial[1] > 0;
}

/**
 * Pre-crash ground impact. A fall, a hard vertical hit, or a sharp vertical
 * jerk closes the *linear* actuator rates before the bars can snap a wrist.
 * Pitch and roll always follow the chassis at full rate while airborne so
 * whips and scrubs stay inside ROM instead of lagging toward home.
 */
function updatePcgi(mem: RigMemory, t: Telemetry, dt: number) {
  const airborne = !onGround(t);
  if (airborne && t.velocity.y < -1.5) mem.fallArmed = true;
  if (!airborne && mem.fallArmed && t.accelG.y < 1.8 && t.velocity.y > -0.4) {
    mem.fallArmed = false;
  }

  let jerk = 0;
  if (mem.haveAy && dt > 1e-4) jerk = (t.accelG.y - mem.prevAy) / dt;
  mem.prevAy = t.accelG.y;
  mem.haveAy = true;

  let threat = 0;
  if (mem.fallArmed && airborne && t.velocity.y < -1.5) {
    threat = Math.max(threat, clamp((-t.velocity.y - 1.5) / 6, 0, 1));
  }
  if (mem.fallArmed && t.accelG.y > 2.2) {
    threat = Math.max(threat, clamp((t.accelG.y - 2.2) / 3.5, 0, 1));
  }
  // Rate spikes only count on the ground — air whips must stay responsive.
  if (!airborne) {
    threat = Math.max(threat, clamp((Math.abs(t.pitchRate) - 80) / 140, 0, 1));
    threat = Math.max(threat, clamp((Math.abs(t.rollRate) - 90) / 180, 0, 1));
  }
  // Rising vertical G is the impact. Unloading into the air is not.
  if (jerk > 18) {
    threat = Math.max(threat, clamp((jerk - 18) / 30, 0, 1));
  }

  mem.pcgi = threat > mem.pcgi ? threat : stepLowpass(mem.pcgi, threat, dt, 0.45);
  return mem.pcgi;
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function stepHighpass(state: Channel, input: number, dt: number, tau: number) {
  const a = tau / (tau + dt);
  const y = a * (state.y + input - state.x);
  state.y = y;
  state.x = input;
  return y;
}

function stepLowpass(y: number, input: number, dt: number, tau: number) {
  const a = dt / (tau + dt);
  return y + a * (input - y);
}

function seed(state: Channel, input: number) {
  state.x = input;
  state.y = 0;
}

function slew(current: number, target: number, rate: number, dt: number) {
  const max = rate * dt;
  const delta = target - current;
  if (delta > max) return current + max;
  if (delta < -max) return current - max;
  return target;
}

function seedFilters(mem: RigMemory, t: Telemetry) {
  const rollRad = clamp(t.roll, -70, 70) * DEG;
  const pitchRad = clamp(t.pitch, -50, 50) * DEG;
  const expectedLateral = -Math.tan(rollRad);
  const unmatched = t.accelG.z - Math.sin(pitchRad);
  seed(mem.sway, t.accelG.x - expectedLateral);
  seed(mem.heave, t.accelG.y - 1);
  seed(mem.yaw, t.yawRate);
  seed(mem.pitchRate, t.pitchRate);
  seed(mem.rollRate, t.rollRate);
  seed(mem.surge, t.accelG.z - Math.sin(mem.pose.pitch * DEG));
  mem.unmatched = unmatched;
}

/**
 * Normalized front fork compression past static sag (0 = at/above sag, 1 = bottomed).
 */
export function frontForkCompression(t: Telemetry): number {
  return clamp((REST_SUSP[0] - t.suspLength[0]) / REST_SUSP[0], 0, 1);
}

/**
 * Calibrated longitudinal tilt cue (degrees).
 * Positive acceleration retains washout tilt; braking is calibrated against
 * actual front suspension compression and real chassis pitch so light/normal
 * fork dive in MX Bikes does not over-pitch into a false stoppie.
 */
export function calibratedLongitudinalTiltDeg(t: Telemetry, unmatched: number): number {
  const clamped = clamp(unmatched, -1.2, 1.2);
  if (clamped >= 0) {
    return Math.atan(clamped) * (180 / Math.PI) * 0.22;
  }
  const frontComp = frontForkCompression(t);
  const rearPlanted = t.wheelMaterial[1] > 0;
  const suspDiveDeg = clamp(
    Math.atan(
      ((REST_SUSP[0] - t.suspLength[0]) - (REST_SUSP[1] - t.suspLength[1])) / DEFAULT_WHEELBASE_M,
    ) *
      (180 / Math.PI),
    0,
    10,
  );
  // Keep brake tilt proportional to real fork compression rather than piling
  // full car-style washout tilt on top of chassis pitch.
  const brakeGain = 0.025 + 0.055 * frontComp;
  const rawTilt = Math.atan(clamped) * (180 / Math.PI) * brakeGain;
  if (!rearPlanted) return rawTilt;
  // With both wheels on the ground, cap extra washout dive near the real fork dive.
  const maxExtraDive = Math.max(1.2, suspDiveDeg * 0.6 + 1.0);
  return Math.max(rawTilt, -maxExtraDive);
}

function enterAirborne(mem: RigMemory, t: Telemetry) {
  const launchPitch = Math.abs(t.pitch) > 0.5 || !mem.haveGround ? t.pitch : mem.lastGroundPitch;
  const launchRoll = Math.abs(t.roll) > 0.5 || !mem.haveGround ? t.roll : mem.lastGroundRoll;
  const launchYaw = mem.haveGround ? mem.lastGroundYaw : t.yaw;

  let launchVy = t.velocity.y;
  if (Math.abs(launchVy) < 0.05) {
    if (mem.haveGround && Math.abs(mem.lastGroundVelY) > 0.05) {
      launchVy = mem.lastGroundVelY;
    } else if (launchPitch > 2 && t.speedMs > 1) {
      launchVy = t.speedMs * Math.sin(clamp(launchPitch, 0, 45) * DEG);
    }
  }

  mem.wasAirborne = true;
  mem.airTime = 0;
  mem.airVy = launchVy;
  mem.airHeight = 0;
  mem.launchYaw = launchYaw;
  mem.airPitch = launchPitch;
  mem.airRoll = launchRoll;
  mem.airYaw = wrapDeg(t.yaw - launchYaw);
  mem.airPitchRate = Math.abs(t.pitchRate) > 0.5 ? t.pitchRate : mem.lastGroundPitchRate;
  mem.airRollRate = Math.abs(t.rollRate) > 0.5 ? t.rollRate : mem.lastGroundRollRate;
  mem.airYawRate = Math.abs(t.yawRate) > 0.5 ? t.yawRate : mem.lastGroundYawRate;
  mem.prevAirPitch = t.pitch;
  mem.prevAirRoll = t.roll;
  mem.prevAirYaw = t.yaw;
  mem.prevAirVelY = t.velocity.y;
  mem.unmatched = 0;
}

function recordGroundState(mem: RigMemory, t: Telemetry) {
  mem.haveGround = true;
  mem.lastGroundVelY = t.velocity.y;
  mem.lastGroundPitch = t.pitch;
  mem.lastGroundRoll = t.roll;
  mem.lastGroundYaw = t.yaw;
  mem.lastGroundPitchRate = t.pitchRate;
  mem.lastGroundRollRate = t.rollRate;
  mem.lastGroundYawRate = t.yawRate;
}

function airborneCommands(mem: RigMemory, t: Telemetry, dt: number): RigPose {
  if (!mem.wasAirborne) enterAirborne(mem, t);
  mem.airTime += dt;

  // Ballistic vertical motion under gravity. Between telemetry packets (or when
  // velocity.y is not populated), gravity propagates airVy continuously; when
  // live telemetry updates velocity.y, reconcile gently so real jumps stay locked.
  mem.airVy = clamp(mem.airVy - GRAVITY * dt, -25, 25);
  const velYChanged = Math.abs(t.velocity.y - mem.prevAirVelY) > 1e-3;
  if (velYChanged || (Math.abs(t.velocity.y) > 0.05 && mem.airTime < 0.06)) {
    mem.airVy = stepLowpass(mem.airVy, t.velocity.y, dt, 0.1);
  }
  mem.prevAirVelY = t.velocity.y;
  mem.airHeight = clamp(mem.airHeight + mem.airVy * dt, -4, 6);

  // Coherent ballistic heave: rises with upward launch velocity, crests at apex,
  // and descends smoothly under gravity without mid-air washout collapse.
  const heave = clamp(
    mem.airVy * 0.018 + mem.airHeight * 0.022,
    -ACTUATOR_LIMIT.heave,
    ACTUATOR_LIMIT.heave,
  );

  // Rotational momentum from last ground contact + controlled air stabilization.
  // Aerodynamic/gyroscopic damping prevents uncontrolled tumbling/flailing.
  const rotDamp = Math.exp(-dt * 1.4);
  const pitchMoved = Math.abs(t.pitch - mem.prevAirPitch) > 1e-3;
  const rollMoved = Math.abs(t.roll - mem.prevAirRoll) > 1e-3;
  const yawMoved = Math.abs(wrapDeg(t.yaw - mem.prevAirYaw)) > 1e-3;

  if (Math.abs(t.pitchRate) > 0.5) {
    mem.airPitchRate = stepLowpass(mem.airPitchRate, clamp(t.pitchRate, -240, 240), dt, 0.06);
  } else {
    mem.airPitchRate *= rotDamp;
  }
  if (Math.abs(t.rollRate) > 0.5) {
    mem.airRollRate = stepLowpass(mem.airRollRate, clamp(t.rollRate, -320, 320), dt, 0.06);
  } else {
    mem.airRollRate *= rotDamp;
  }
  if (Math.abs(t.yawRate) > 0.5) {
    mem.airYawRate = stepLowpass(mem.airYawRate, clamp(t.yawRate, -240, 240), dt, 0.08);
  } else {
    mem.airYawRate *= rotDamp;
  }

  // Integrate rotational momentum, then fuse with telemetry attitude so live
  // air corrections/whips track smoothly without freezing or snapping.
  mem.airPitch += mem.airPitchRate * dt;
  mem.airRoll += mem.airRollRate * dt;
  mem.airYaw += mem.airYawRate * dt;

  const pitchTau = pitchMoved || Math.abs(mem.airPitchRate) < 1 ? 0.07 : 0.35;
  const rollTau = rollMoved || Math.abs(mem.airRollRate) < 1 ? 0.07 : 0.35;
  mem.airPitch = stepLowpass(mem.airPitch, clamp(t.pitch, -65, 65), dt, pitchTau);
  mem.airRoll = stepLowpass(mem.airRoll, clamp(t.roll, -85, 85), dt, rollTau);

  const yawDelta = wrapDeg(t.yaw - mem.launchYaw);
  if (yawMoved || Math.abs(yawDelta) > 0.5) {
    mem.airYaw = stepLowpass(mem.airYaw, yawDelta, dt, 0.1);
  } else {
    // Hold momentum smoothly and gently bleed extreme static yaw offset.
    mem.airYaw = stepLowpass(mem.airYaw, clamp(mem.airYaw, -ACTUATOR_LIMIT.yaw, ACTUATOR_LIMIT.yaw), dt, 0.6);
  }

  mem.prevAirPitch = t.pitch;
  mem.prevAirRoll = t.roll;
  mem.prevAirYaw = t.yaw;

  // No ground reaction forces in free fall — smoothly center linear surge/sway
  // instead of injecting phantom -tan(roll) / -sin(pitch) gravity terms.
  const surge = stepLowpass(mem.pose.surge, 0, dt, 0.35);
  const sway = stepLowpass(mem.pose.sway, 0, dt, 0.35);

  // Keep ground washout filters quietly synced so touchdown is glitch-free.
  seed(mem.surge, 0);
  seed(mem.sway, 0);
  seed(mem.heave, t.accelG.y - 1);
  seed(mem.yaw, t.yawRate);
  seed(mem.pitchRate, t.pitchRate);
  seed(mem.rollRate, t.rollRate);
  mem.unmatched = 0;

  return {
    yaw: clamp(mem.airYaw, -ACTUATOR_LIMIT.yaw, ACTUATOR_LIMIT.yaw),
    surge: clamp(surge, -ACTUATOR_LIMIT.surge, ACTUATOR_LIMIT.surge),
    sway: clamp(sway, -ACTUATOR_LIMIT.sway, ACTUATOR_LIMIT.sway),
    heave,
    pitch: clamp(mem.airPitch, -ACTUATOR_LIMIT.pitch, ACTUATOR_LIMIT.pitch),
    roll: clamp(mem.airRoll, -ACTUATOR_LIMIT.roll, ACTUATOR_LIMIT.roll),
  };
}

function commands(mem: RigMemory, t: Telemetry, dt: number): RigPose {
  if (!onGround(t)) {
    return airborneCommands(mem, t, dt);
  }

  if (mem.wasAirborne) {
    mem.wasAirborne = false;
    mem.airTime = 0;
    mem.airHeight = 0;
    seed(mem.sway, t.accelG.x + Math.tan(clamp(t.roll, -70, 70) * DEG));
    seed(mem.surge, t.accelG.z - Math.sin(mem.pose.pitch * DEG));
    seed(mem.yaw, t.yawRate);
    seed(mem.pitchRate, t.pitchRate);
    seed(mem.rollRate, t.rollRate);
  }
  recordGroundState(mem, t);

  const rollRad = clamp(t.roll, -70, 70) * DEG;
  const pitchRad = clamp(t.pitch, -50, 50) * DEG;
  const moving = motionCueScale(t);
  // Coordinated lean puts kinematic lateral G at -tan(roll) (positive roll = left).
  const expectedLateral = -Math.tan(rollRad);
  const residualLateral = (t.accelG.x - expectedLateral) * moving;
  // Nose-up pitch already tilts gravity rearward by sin(pitch) in G.
  const unmatched = (t.accelG.z - Math.sin(pitchRad)) * moving;
  // PCGI softens the spikes. Chassis pitch and roll are still followed, just slower.
  const soften = 1 - 0.65 * mem.pcgi;

  const sway = clamp(
    0.065 * stepHighpass(mem.sway, residualLateral, dt, 0.45),
    -ACTUATOR_LIMIT.sway,
    ACTUATOR_LIMIT.sway,
  );
  const heave = clamp(
    0.05 * soften * stepHighpass(mem.heave, t.accelG.y - 1, dt, 0.35),
    -ACTUATOR_LIMIT.heave,
    ACTUATOR_LIMIT.heave,
  );
  const yaw = clamp(
    0.035 * stepHighpass(mem.yaw, t.yawRate, dt, 0.3),
    -ACTUATOR_LIMIT.yaw,
    ACTUATOR_LIMIT.yaw,
  );

  mem.unmatched = stepLowpass(mem.unmatched, unmatched, dt, 0.7);
  const tiltDeg = calibratedLongitudinalTiltDeg(t, mem.unmatched);
  const rawPitchKick = 0.012 * soften * stepHighpass(mem.pitchRate, t.pitchRate, dt, 0.2);
  // Attenuate downward braking pitch kick when both wheels are planted so sudden
  // front-brake grabs do not spike into a stoppie.
  const brakingDown = rawPitchKick < 0 && t.frontBrake > 0.05 && t.wheelMaterial[1] > 0;
  const pitchKick = brakingDown ? rawPitchKick * 0.35 : rawPitchKick;
  const rollKick = 0.01 * soften * stepHighpass(mem.rollRate, t.rollRate, dt, 0.2);

  const pitch = clamp(t.pitch + tiltDeg + pitchKick, -ACTUATOR_LIMIT.pitch, ACTUATOR_LIMIT.pitch);
  const roll = clamp(t.roll + rollKick, -ACTUATOR_LIMIT.roll, ACTUATOR_LIMIT.roll);

  // Longitudinal onset the current pitch does not already represent.
  const represented = Math.sin(mem.pose.pitch * DEG);
  const surge = clamp(
    0.08 * stepHighpass(mem.surge, (t.accelG.z - represented) * moving, dt, 0.55),
    -ACTUATOR_LIMIT.surge,
    ACTUATOR_LIMIT.surge,
  );

  return { yaw, surge, sway, heave, pitch, roll };
}

export function stepRig(mem: RigMemory, t: Telemetry, dt: number, home: boolean): RigPose {
  const step = Math.min(Math.max(dt, 0), 0.05);
  if (!home && mem.wasHome) {
    seedFilters(mem, t);
    mem.wasAirborne = false;
    mem.haveGround = false;
  }
  mem.wasHome = home;

  const airborne = !onGround(t);
  const pcgi = updatePcgi(mem, t, step);
  const target = home ? basePose() : commands(mem, t, step);
  // Full PCGI leaves about 30% of the linear rate. Pitch/roll/yaw keep full RATE
  // in the air so the deck stays coherent and responsive within ROM.
  const linearScale = home ? HOME_RATE : 1 - 0.7 * pcgi;
  const next = basePose();
  (Object.keys(target) as ActuatorId[]).forEach((id) => {
    const attitude = id === "pitch" || id === "roll" || id === "yaw";
    const scale = home ? HOME_RATE : attitude && airborne ? 1 : linearScale;
    next[id] = slew(mem.pose[id], target[id], RATE[id] * scale, step);
  });
  mem.pose = next;
  return next;
}

export function rigAtBase(pose: RigPose) {
  return (
    Math.abs(pose.yaw) < 0.4 &&
    Math.abs(pose.pitch) < 0.4 &&
    Math.abs(pose.roll) < 0.4 &&
    Math.abs(pose.surge) < 0.003 &&
    Math.abs(pose.sway) < 0.003 &&
    Math.abs(pose.heave) < 0.003
  );
}
