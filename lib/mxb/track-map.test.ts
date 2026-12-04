import assert from "node:assert/strict";
import { test } from "node:test";
import { projectWorldToMap } from "./map-project.ts";
import { mimeForMap, trackSearchRoots } from "./track-map.ts";

test("track search roots always include Documents and Steam guesses", () => {
  const roots = trackSearchRoots();
  assert.ok(roots.length >= 2, `roots ${roots.length}`);
  assert.ok(roots.some((r) => /tracks|MX Bikes|PiBoSo/i.test(r)));
});

test("mimeForMap matches common map extensions", () => {
  assert.equal(mimeForMap("map.png"), "image/png");
  assert.equal(mimeForMap("mini.JPG"), "image/jpeg");
});

test("projectWorldToMap maps corners of the bounds box", () => {
  const b = { minX: -100, maxX: 100, minZ: -50, maxZ: 50 };
  const mid = projectWorldToMap(0, 0, b);
  assert.ok(Math.abs(mid.xPct - 50) < 0.01);
  assert.ok(Math.abs(mid.yPct - 50) < 0.01);
  const corner = projectWorldToMap(-100, -50, b);
  assert.equal(corner.xPct, 0);
  assert.equal(corner.yPct, 0);
});
