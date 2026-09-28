import type { Telemetry, Vec3 } from "./types";

/**
 * Crash detection for the motion rig.
 *
 * The game's crashed flag is true once the rider is already off the bike, which
 * is late for a rig that can still be leaned over. Attitude and rate limits
 * apply only with a tire on the ground, so a whip in the air is not a crash.
 * One bad sample does not trip; the game flag, a broken packet, and a respawn
 * teleport do.
 */
export type CrashPhase = "riding" | "homing" | "holding";

export type CrashAssessment = {
  phase: CrashPhase;
  crashed: boolean;
  reasons: string[];
  /** 1 = just thrown, 0 = back in the attack position. */
  separation: number;
  throwDir: Vec3;
};

export type CrashMemory = {
  phase: CrashPhase;
  reasons: string[];
  sinceTrip: number;
  recoverTime: number;
  pendingTime: number;
  pendingKey: string;
  separation: number;
  throwDir: Vec3;
  prevPos: Vec3 | null;
  prevAir: boolean;
};

const TIP_ROLL_DEG = 72;
const LOOP_PITCH_DEG = 58;
const ENDO_PITCH_DEG = -44;
const ROLL_RATE_DPS = 340;
const PITCH_RATE_DPS = 280;
const LAND_G = 6.5;
const LAND_ROLL_DEG = 50;
const LAND_PITCH_DEG = 40;
const CONFIRM_S = 0.06;
const MIN_CRASH_S = 0.85;
const RECOVER_S = 0.5;
const TELEPORT_M = 20;

export function createCrashMemory(): CrashMemory {
  return {
    phase: "riding",
    reasons: [],
    sinceTrip: 0,
    recoverTime: 0,
    pendingTime: 0,
    pendingKey: "",
    separation: 0,
    throwDir: { x: 0, y: 0.25, z: -0.35 },
    prevPos: null,
    prevAir: false,
  };
}

function finiteTelemetry(t: Telemetry) {
  const nums = [
    t.speedMs,
    t.accelG.x,
    t.accelG.y,
    t.accelG.z,
    t.roll,
    t.pitch,
    t.yaw,
    t.rollRate,
    t.pitchRate,
    t.yawRate,
    t.position.x,
    t.position.y,
    t.position.z,
  ];
  return nums.every((n) => Number.isFinite(n));
}

function onGround(t: Telemetry) {
  return t.wheelMaterial[0] > 0 || t.wheelMaterial[1] > 0;
}

function throwFrom(t: Telemetry): Vec3 {
  const speed = Math.hypot(t.velocity.x, t.velocity.y, t.velocity.z);
  if (speed > 1.5) {
    const scale = 0.55 / speed;
    return {
      x: t.velocity.x * scale,
      y: Math.max(0.2, t.velocity.y * scale + 0.25),
      z: t.velocity.z * scale,
    };
  }
  const lean = (t.roll * Math.PI) / 180;
  return { x: Math.sin(lean) * 0.45, y: 0.3, z: -0.2 };
}

function recovered(t: Telemetry) {
  if (t.crashed || !finiteTelemetry(t)) return false;
  if (Math.abs(t.roll) > 20 || Math.abs(t.pitch) > 16) return false;
  if (Math.abs(t.rollRate) > 45 || Math.abs(t.pitchRate) > 45) return false;
  if (!onGround(t) && t.speedMs > 2) return false;
  return true;
}

export function stepCrash(mem: CrashMemory, t: Telemetry, dt: number): void {
  const step = Math.min(Math.max(dt, 0), 0.05);
  const reasons: string[] = [];

  if (!finiteTelemetry(t)) reasons.push("telemetry broke");
  if (t.crashed) reasons.push("rider off the bike");
  if (mem.prevPos && step > 0 && step < 0.25) {
    const jump = Math.hypot(
      t.position.x - mem.prevPos.x,
      t.position.y - mem.prevPos.y,
      t.position.z - mem.prevPos.z,
    );
    if (jump > TELEPORT_M) reasons.push("position jump");
  }

  const sustained: string[] = [];
  const grounded = onGround(t);
  if (grounded && Math.abs(t.roll) > TIP_ROLL_DEG) sustained.push("tipped over");
  if (grounded && t.pitch > LOOP_PITCH_DEG) sustained.push("looped out");
  if (grounded && t.pitch < ENDO_PITCH_DEG) sustained.push("endo");
  if (grounded && Math.abs(t.rollRate) > ROLL_RATE_DPS) sustained.push("violent roll");
  if (grounded && Math.abs(t.pitchRate) > PITCH_RATE_DPS) sustained.push("violent pitch");
  if (
    mem.prevAir &&
    grounded &&
    t.accelG.y > LAND_G &&
    (Math.abs(t.roll) > LAND_ROLL_DEG || Math.abs(t.pitch) > LAND_PITCH_DEG)
  ) {
    sustained.push("cased the landing");
  }

  const key = sustained.join("|");
  if (sustained.length) {
    mem.pendingTime = key === mem.pendingKey ? mem.pendingTime + step : step;
    mem.pendingKey = key;
    if (mem.pendingTime >= CONFIRM_S) reasons.push(...sustained);
  } else {
    mem.pendingTime = 0;
    mem.pendingKey = "";
  }

  const tripped = reasons.length > 0;

  if (mem.phase === "riding") {
    if (tripped) {
      mem.phase = "homing";
      mem.reasons = reasons;
      mem.sinceTrip = 0;
      mem.recoverTime = 0;
      mem.separation = 1;
      mem.throwDir = throwFrom(t);
    } else {
      mem.separation = 0;
    }
  } else {
    mem.sinceTrip += step;
    if (tripped) {
      for (const reason of reasons) {
        if (!mem.reasons.includes(reason)) mem.reasons.push(reason);
      }
      mem.recoverTime = 0;
      if (mem.phase === "holding") mem.phase = "homing";
    } else if (recovered(t)) {
      mem.recoverTime += step;
    } else {
      mem.recoverTime = 0;
    }

    const calm =
      mem.sinceTrip >= MIN_CRASH_S && mem.recoverTime >= RECOVER_S && !tripped;
    if (calm && mem.phase === "holding") {
      mem.phase = "riding";
      mem.reasons = [];
      mem.sinceTrip = 0;
      mem.recoverTime = 0;
      mem.separation = 0;
    } else {
      const target = mem.phase === "homing" ? 0.75 : 0;
      const rate = mem.phase === "homing" ? 1.4 : 1.8;
      const delta = target - mem.separation;
      const max = rate * step;
      mem.separation += Math.abs(delta) <= max ? delta : Math.sign(delta) * max;
    }
  }

  mem.prevPos = { x: t.position.x, y: t.position.y, z: t.position.z };
  mem.prevAir = !grounded;
}

export function markRigHome(mem: CrashMemory) {
  if (mem.phase === "homing") mem.phase = "holding";
}

export function crashAssessment(mem: CrashMemory): CrashAssessment {
  return {
    phase: mem.phase,
    crashed: mem.phase !== "riding",
    reasons: mem.reasons,
    separation: mem.separation,
    throwDir: mem.throwDir,
  };
}
