import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ALL_PART_IDS, CRF_PARTS, RUNTIME_PART_IDS, STEER_PART_IDS } from "./exc-parts.ts";
import { REVEAL_DROPS, REVEAL_SECONDS, frameAt } from "./reveal.ts";

test("the reveal takes parts off in order and ends on carbon", () => {
  const start = frameAt(0);
  assert.equal(start.hidden.length, 0);
  assert.equal(start.trimmed, false);
  assert.equal(start.carbon, 0);
  assert.equal(start.done, false);
  assert.ok(start.shot.eye[0] > 0, "opens on the chain side");

  const mid = frameAt(12);
  assert.ok(mid.hidden.includes("tyre_front"));
  assert.ok(mid.hidden.includes("chain"));
  assert.ok(!mid.hidden.includes("engine"));

  const end = frameAt(REVEAL_SECONDS);
  assert.equal(end.done, true);
  assert.equal(end.trimmed, true);
  assert.equal(end.carbon, 1);
  assert.ok(end.shot.eye[0] < 0, "hero shot is the exhaust side");
  for (const id of ["front_fender", "front_plate", "header", "engine", "swingarm", "radiator_l"]) {
    assert.ok(end.hidden.includes(id), id);
  }
});

test("hoses retract into the fitting instead of sliding away", () => {
  const mid = frameAt(3.95 + 0.2);
  assert.ok(mid.peel.front_brake_line < 1 && mid.peel.front_brake_line > 0);
  assert.equal(mid.motion.front_brake_line, undefined);
  const hose = frameAt(16.2 + 0.2);
  assert.ok(hose.peel.radiator_hose < 1);
  assert.equal(hose.motion.header, undefined);
});

test("every reveal part is a real toggle", () => {
  const seen = new Set<string>();
  for (const drop of REVEAL_DROPS) {
    for (const id of drop.parts) {
      assert.ok(ALL_PART_IDS.includes(id), id);
      assert.equal(seen.has(id), false, `duplicate drop ${id}`);
      seen.add(id);
    }
  }
});

test("the prepared CRF names every panel part and steers the front end", () => {
  const buf = fs.readFileSync(path.join(import.meta.dirname, "../../public/models/honda-crf-450.glb"));
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8")) as {
    nodes: { name?: string; extras?: { partId?: string; variant?: string; finish?: string; steer?: boolean } }[];
  };
  const ids = new Set<string>();
  const steer = new Set<string>();
  let cutFender = false;
  let seal = false;
  for (const node of gltf.nodes) {
    const extras = node.extras;
    if (!extras?.partId) continue;
    if (extras.partId === "fuel_seal") {
      seal = extras.variant === "seal";
      continue;
    }
    ids.add(extras.partId);
    if (extras.steer) steer.add(extras.partId);
    if (extras.partId === "rear_fender" && extras.variant === "cut") cutFender = true;
    if (extras.partId === "frame_main") assert.equal(extras.finish, "frame");
  }
  for (const id of ALL_PART_IDS) {
    if ((RUNTIME_PART_IDS as readonly string[]).includes(id)) continue;
    assert.ok(ids.has(id), `missing ${id}`);
  }
  for (const id of STEER_PART_IDS) assert.ok(steer.has(id), `steer ${id}`);
  assert.equal(CRF_PARTS.front_fender.steer, true);
  assert.ok(cutFender, "shortened rear fender");
  assert.ok(seal, "sealed filler");
});
