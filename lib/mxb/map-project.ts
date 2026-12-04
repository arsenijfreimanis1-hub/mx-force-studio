/** Shared world → map projection (safe for client and server). */

export type MapBounds = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

/** Project world XZ into 0–100 percent of the map image. */
export function projectWorldToMap(
  x: number,
  z: number,
  bounds: MapBounds,
): { xPct: number; yPct: number } {
  const w = bounds.maxX - bounds.minX || 1;
  const h = bounds.maxZ - bounds.minZ || 1;
  return {
    xPct: ((x - bounds.minX) / w) * 100,
    // Screen Y grows down; world +Z toward the bottom matches the in-game minimap.
    yPct: ((z - bounds.minZ) / h) * 100,
  };
}
