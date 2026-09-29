import assert from "node:assert/strict";
import test from "node:test";
import {
  parseControlsText,
  parseGlobalProfile,
  sampleBindings,
  EMPTY_RIDER_CONTROLS,
} from "./controls";

test("parseControlsText reads named blocks and equals lines", () => {
  const text = `
Throttle
0
0
7
0
Brake
0
0
6
0
Sit/Stand
0
1
11
0
F/B Lean=0 0 3 0
L/R Lean=0,0,2,0
`;
  const bindings = parseControlsText(text);
  assert.equal(bindings.find((b) => b.kind === "throttle")?.index, 7);
  assert.equal(bindings.find((b) => b.kind === "frontBrake")?.index, 6);
  assert.equal(bindings.find((b) => b.kind === "sit")?.source, "button");
  assert.equal(bindings.find((b) => b.kind === "leanFB")?.index, 3);
  assert.equal(bindings.find((b) => b.kind === "leanLR")?.index, 2);
});

test("parseGlobalProfile reads lastprofile", () => {
  assert.equal(parseGlobalProfile("[profile]\r\nlastprofile=Race_Day\r\n"), "Race_Day");
  assert.equal(parseGlobalProfile("nothing"), null);
});

test("sampleBindings toggles sit on rising edge", () => {
  const pad = {
    axes: [0, 0, 0, 0, 0, 0, -1, 1],
    buttons: Array.from({ length: 16 }, (_, i) => ({
      pressed: i === 11,
      value: i === 11 ? 1 : 0,
    })),
  } as unknown as Gamepad;
  const binds = parseControlsText("Sit/Stand\n0\n1\n11\n0\nThrottle\n0\n0\n7\n0\n");
  const first = sampleBindings([pad], binds, EMPTY_RIDER_CONTROLS, false);
  assert.equal(first.state.sit, 1);
  assert.ok(first.state.throttle > 0.9);
  const held = sampleBindings([pad], binds, first.state, true);
  assert.equal(held.state.sit, 1);
  const releasedPad = {
    ...pad,
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
  } as unknown as Gamepad;
  const up = sampleBindings([releasedPad], binds, held.state, true);
  assert.equal(up.state.sit, 1);
  const again = sampleBindings([pad], binds, up.state, false);
  assert.equal(again.state.sit, 0);
});
