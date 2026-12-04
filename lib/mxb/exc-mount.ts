/**
 * Where the rig is allowed to grab the CRF chassis.
 *
 * Measured off the prepared Honda frame in `public/models/honda-crf-450.glb`:
 * lowest frame vertex at y = 0, bike centered on x and z. Each entry is the
 * lowest vertex of the outer rails (|x| >= 0.05) in a 0.05 m slice of z.
 * The spars taper and climb toward the steering head, so the two clamps are
 * not the same width or height.
 *
 * Re-run `node scripts/prepare-crf.mjs --write` and these stop matching.
 */
export const FRAME_RAIL_PROFILE = [
  { z: -0.225, x: 0.091, y: 0.017 },
  { z: -0.175, x: 0.091, y: 0.013 },
  { z: -0.125, x: 0.089, y: 0.012 },
  { z: -0.075, x: 0.087, y: 0.009 },
  { z: -0.025, x: 0.084, y: 0.005 },
  { z: 0.025, x: 0.079, y: 0 },
  { z: 0.075, x: 0.078, y: 0.014 },
  { z: 0.125, x: 0.078, y: 0.036 },
] as const;

/** Height of the bike's lowest frame point above the cradle group origin. */
export const CRADLE_PAD_Y = 0.128;

/**
 * How far the rail underside sits into the jaw rubber (metres).
 * Bike group Y is CRADLE_PAD_Y - RUBBER_CRUSH so contact is in the pad, not on the cap.
 */
export const RUBBER_CRUSH = 0.002;

/** The two clamps, each sitting on a measured stretch of rail. */
export const FRAME_CLAMPS = [
  { id: "rear", z: -0.175, x: 0.091, lift: 0.013 },
  { id: "front", z: 0.075, x: 0.078, lift: 0.014 },
] as const;

/** Rail width and height at a z, interpolated between measured slices. */
export function railAt(z: number): { x: number; y: number } | null {
  const pts = FRAME_RAIL_PROFILE;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (z < a.z || z > b.z) continue;
    // Do not interpolate across the gap between the two stretches.
    if (b.z - a.z > 0.06) continue;
    const t = b.z === a.z ? 0 : (z - a.z) / (b.z - a.z);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  return null;
}
