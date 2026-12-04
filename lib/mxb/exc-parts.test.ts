import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALL_PART_IDS,
  DEFAULT_HIDDEN_PARTS,
  DEFAULT_VISIBLE_PARTS,
  STEER_PART_IDS,
  chassisSquat,
  parseHiddenParts,
  partMeta,
} from "./exc-parts.ts";

test("rest suspension leaves the chassis unsquashed", () => {
  const rest = chassisSquat(0.205, 0.208, true);
  assert.equal(rest.squat, 0);
  assert.equal(rest.pitch, 0);
});

test("shorter shocks squat and pitch the chassis", () => {
  const hit = chassisSquat(0.12, 0.1, true);
  assert.ok(hit.squat > 0);
  assert.ok(hit.pitch > 0);
  const idle = chassisSquat(0.12, 0.1, false);
  assert.equal(idle.squat, 0);
});

test("named CRF parts keep their own toggles", () => {
  assert.equal(partMeta("handlebar").assembly, "Controls");
  assert.equal(partMeta("front_fender").assembly, "Bodywork");
  assert.equal(partMeta("tyre_front").label, "Front tire");
  assert.equal(partMeta("frame_main").finish, "frame");
  assert.equal(partMeta("shroud_l").finish, "nardo");
  for (const id of ["front_fender", "rear_fender", "shroud_l", "shroud_r", "handlebar", "tyre_rear", "chain"]) {
    assert.ok(ALL_PART_IDS.includes(id), id);
  }
  assert.equal(new Set(ALL_PART_IDS).size, ALL_PART_IDS.length);
  assert.ok(STEER_PART_IDS.includes("wheel_front"));
  assert.ok(STEER_PART_IDS.includes("front_brake_line"));
  assert.ok(!STEER_PART_IDS.includes("swingarm"));
});

test("default cradle bike keeps the frame, plastics, and bars", () => {
  for (const id of DEFAULT_VISIBLE_PARTS) {
    assert.ok(ALL_PART_IDS.includes(id), `unknown default ${id}`);
    assert.ok(!DEFAULT_HIDDEN_PARTS.includes(id), id);
  }
  assert.ok(DEFAULT_VISIBLE_PARTS.includes("front_plate"));
  assert.ok(DEFAULT_VISIBLE_PARTS.includes("frame_main"));
  for (const id of ["tyre_front", "tyre_rear", "wheel_front", "engine", "rear_shock", "swingarm", "front_brake_line", "rear_brake_line", "fork_lower_l", "fork_lower_r"]) {
    assert.ok(DEFAULT_HIDDEN_PARTS.includes(id), id);
  }
});

test("hidden part list ignores junk", () => {
  assert.deepEqual(parseHiddenParts(null), []);
  assert.deepEqual(parseHiddenParts("nope"), []);
  assert.deepEqual(parseHiddenParts(JSON.stringify(["seat", 3, ""])), ["seat"]);
});
