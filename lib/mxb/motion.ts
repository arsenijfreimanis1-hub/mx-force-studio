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
};

const DEG = Math.PI / 180;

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

function commands(mem: RigMemory, t: Telemetry, dt: number): RigPose {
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
  const tiltDeg = Math.atan(clamp(mem.unmatched, -1.2, 1.2)) * (180 / Math.PI) * 0.22;
  const pitchKick = 0.012 * soften * stepHighpass(mem.pitchRate, t.pitchRate, dt, 0.2);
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
  if (!home && mem.wasHome) seedFilters(mem, t);
  mem.wasHome = home;

  const airborne = !onGround(t);
  const pcgi = updatePcgi(mem, t, step);
  const target = home ? basePose() : commands(mem, t, step);
  // Full PCGI leaves about 30% of the linear rate. Pitch/roll keep full RATE
  // in the air so the deck matches the bike within ROM.
  const linearScale = home ? HOME_RATE : 1 - 0.7 * pcgi;
  const next = basePose();
  (Object.keys(target) as ActuatorId[]).forEach((id) => {
    const attitude = id === "pitch" || id === "roll";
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
