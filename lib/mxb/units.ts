import type { Telemetry, Vec3 } from "./types";
import { GRAVITY } from "./bike";

/**
 * PiBoSo writes acceleration in m/s^2. Demo telemetry is already in G.
 * A component past 8 cannot be a sustained bike G reading (a crash spike that
 * large still trips on attitude), and a stationary bike reads about 9.81 on Y
 * when the packet is still in m/s^2.
 */
export function accelToG(accel: Vec3): Vec3 {
  if (Math.abs(accel.x) <= 8 && Math.abs(accel.y) <= 8 && Math.abs(accel.z) <= 8) {
    return accel;
  }
  return {
    x: accel.x / GRAVITY,
    y: accel.y / GRAVITY,
    z: accel.z / GRAVITY,
  };
}

export function normalizeTelemetry(telemetry: Telemetry): Telemetry {
  const accelG = accelToG(telemetry.accelG);
  if (accelG === telemetry.accelG) return telemetry;
  return { ...telemetry, accelG };
}
