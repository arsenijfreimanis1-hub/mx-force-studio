import type { BikeEvent } from "./types";

/** Garage defaults: MX2-class mass/geometry. Visual bike is the Sketchfab 450 EXC. */
export const DEFAULT_MASS_KG = 180;
export const DEFAULT_WHEELBASE_M = 1.476;
export const DEFAULT_CG_HEIGHT_M = 0.56;
export const GRAVITY = 9.80665;

export const FRONT_Z = 0.748;
export const REAR_Z = -0.728;
export const FRONT_R = 0.35;
export const REAR_R = 0.32;

/**
 * Narrow motion-deck plate under the bike. Tires hang off the sides; the
 * chassis underside seats on this top face. Keep in sync with MotionRig.
 */
export const DECK_THICKNESS = 0.01;
export const DECK_TOP_Y = -0.05;
export const DECK_CENTER_Y = DECK_TOP_Y - DECK_THICKNESS / 2;

export const DEFAULT_EVENT: BikeEvent = {
  riderName: "You",
  bikeId: "450exc",
  bikeName: "450 EXC",
  gears: 5,
  maxRpm: 14000,
  limiter: 14400,
  shiftRpm: 12800,
  maxFuel: 6.1,
  suspMaxTravel: [0.31, 0.312],
  steerLock: 48,
  category: "MX2",
  trackId: "studio",
  trackName: "Force studio",
  trackLength: 0,
};
