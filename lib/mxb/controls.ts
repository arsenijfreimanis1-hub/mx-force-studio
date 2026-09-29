/**
 * MX Bikes stores controller assignments in
 * Documents\PiBoSo\MX Bikes\profiles\<name>\controls.txt
 * The game writes that file; the format is a sequence of named control
 * blocks. Each block is a control name followed by integer fields that
 * pick a device, an axis or button, and flags (invert, etc.).
 */

export type ControlKind =
  | "throttle"
  | "frontBrake"
  | "rearBrake"
  | "clutch"
  | "lean"
  | "leanFB"
  | "leanLR"
  | "steer"
  | "sit"
  | "shiftUp"
  | "shiftDown"
  | "reset"
  | "lookBack"
  | "changeView"
  | "other";

export type BindingSource = "axis" | "button" | "key" | "unknown";

export type ControlBinding = {
  name: string;
  kind: ControlKind;
  device: number;
  source: BindingSource;
  index: number;
  invert: boolean;
  raw: number[];
};

export type RiderControlState = {
  throttle: number;
  frontBrake: number;
  rearBrake: number;
  clutch: number;
  /** Bike lean axis, -1 right … +1 left (matches game roll sign). */
  lean: number;
  /** Rider fore/aft lean, -1 tuck … +1 sit back. */
  leanFB: number;
  /** Rider left/right lean, -1 left … +1 right. */
  leanLR: number;
  /** 0 = standing, 1 = sitting. */
  sit: number;
  steer: number;
  shiftUp: boolean;
  shiftDown: boolean;
  reset: boolean;
};

export const EMPTY_RIDER_CONTROLS: RiderControlState = {
  throttle: 0,
  frontBrake: 0,
  rearBrake: 0,
  clutch: 0,
  lean: 0,
  leanFB: 0,
  leanLR: 0,
  sit: 0,
  steer: 0,
  shiftUp: false,
  shiftDown: false,
  reset: false,
};

const NAME_TO_KIND: Record<string, ControlKind> = {
  throttle: "throttle",
  brake: "frontBrake",
  "front brake": "frontBrake",
  frontbrake: "frontBrake",
  "rear brake": "rearBrake",
  rearbrake: "rearBrake",
  clutch: "clutch",
  lean: "lean",
  "f/b lean": "leanFB",
  "fb lean": "leanFB",
  fblean: "leanFB",
  "lean f/b": "leanFB",
  "l/r lean": "leanLR",
  "lr lean": "leanLR",
  lrlean: "leanLR",
  "lean l/r": "leanLR",
  sit: "sit",
  "sit/stand": "sit",
  "sit stand": "sit",
  stand: "sit",
  steer: "steer",
  steering: "steer",
  "shift up": "shiftUp",
  shiftup: "shiftUp",
  "up shift": "shiftUp",
  "shift down": "shiftDown",
  shiftdown: "shiftDown",
  "down shift": "shiftDown",
  reset: "reset",
  "look back": "lookBack",
  lookback: "lookBack",
  "change view": "changeView",
  changeview: "changeView",
};

const CONTROL_NAME_RE =
  /^(Throttle|Brake|Front Brake|Rear Brake|Clutch|Lean|F\/B Lean|L\/R Lean|Sit|Sit\/Stand|Steer|Steering|Shift Up|Shift Down|Up Shift|Down Shift|Reset|Look Back|Change View|Low Speed|Tearoff|Raise Arm|Chat|Heading|Preload|Dash|Pit Limiter|Engine Mapping)\s*$/i;

function normalizeName(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function kindForControlName(name: string): ControlKind {
  const key = normalizeName(name);
  return NAME_TO_KIND[key] ?? NAME_TO_KIND[key.replace(/\//g, "")] ?? "other";
}

function sourceFromCode(code: number): BindingSource {
  if (code === 0) return "axis";
  if (code === 1) return "button";
  if (code === 2) return "key";
  return "unknown";
}

/**
 * Parse a PiBoSo controls.txt. Blocks start with a known control name;
 * the following integers are device, type, index, invert, and extras.
 */
export function parseControlsText(text: string): ControlBinding[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const bindings: ControlBinding[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    i += 1;
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;

    const eq = line.match(/^([^=]+)=(.+)$/);
    if (eq) {
      const name = eq[1].trim();
      const nums = eq[2]
        .split(/[,\s]+/)
        .map((part) => Number(part))
        .filter((n) => Number.isFinite(n));
      if (nums.length >= 3) {
        bindings.push({
          name,
          kind: kindForControlName(name),
          device: Math.trunc(nums[0]),
          source: sourceFromCode(Math.trunc(nums[1])),
          index: Math.trunc(nums[2]),
          invert: Boolean(nums[3]),
          raw: nums,
        });
      }
      continue;
    }

    if (!CONTROL_NAME_RE.test(line) && !/^[A-Za-z][A-Za-z0-9 /+-]*$/.test(line)) {
      continue;
    }
    const name = line;
    const nums: number[] = [];
    while (i < lines.length && /^-?\d+(\.\d+)?$/.test(lines[i])) {
      nums.push(Number(lines[i]));
      i += 1;
    }
    if (nums.length < 3) continue;
    bindings.push({
      name,
      kind: kindForControlName(name),
      device: Math.trunc(nums[0]),
      source: sourceFromCode(Math.trunc(nums[1])),
      index: Math.trunc(nums[2]),
      invert: Boolean(nums[3]),
      raw: nums,
    });
  }
  return bindings;
}

export function parseGlobalProfile(text: string): string | null {
  const match = text.match(/^\s*lastprofile\s*=\s*(.+)\s*$/im);
  if (!match) return null;
  const name = match[1].trim();
  return name || null;
}

/** Standard browser Gamepad mapping fallbacks used when controls.txt is missing. */
export const DEFAULT_XINPUT_BINDINGS: ControlBinding[] = [
  { name: "Throttle", kind: "throttle", device: 0, source: "axis", index: 7, invert: false, raw: [] },
  { name: "Brake", kind: "frontBrake", device: 0, source: "axis", index: 6, invert: false, raw: [] },
  { name: "Rear Brake", kind: "rearBrake", device: 0, source: "button", index: 3, invert: false, raw: [] },
  { name: "Clutch", kind: "clutch", device: 0, source: "button", index: 4, invert: false, raw: [] },
  { name: "Lean", kind: "lean", device: 0, source: "axis", index: 0, invert: false, raw: [] },
  { name: "F/B Lean", kind: "leanFB", device: 0, source: "axis", index: 3, invert: false, raw: [] },
  { name: "L/R Lean", kind: "leanLR", device: 0, source: "axis", index: 2, invert: false, raw: [] },
  { name: "Sit/Stand", kind: "sit", device: 0, source: "button", index: 11, invert: false, raw: [] },
  { name: "Shift Up", kind: "shiftUp", device: 0, source: "button", index: 2, invert: false, raw: [] },
  { name: "Shift Down", kind: "shiftDown", device: 0, source: "button", index: 1, invert: false, raw: [] },
  { name: "Reset", kind: "reset", device: 0, source: "button", index: 8, invert: false, raw: [] },
];

function clamp01(n: number) {
  return Math.min(1, Math.max(0, n));
}

function clampUnit(n: number) {
  return Math.min(1, Math.max(-1, n));
}

function axisValue(pad: Gamepad, index: number, invert: boolean) {
  const raw = pad.axes[index] ?? 0;
  return clampUnit(invert ? -raw : raw);
}

function buttonValue(pad: Gamepad, index: number) {
  const button = pad.buttons[index];
  if (!button) return 0;
  return typeof button.value === "number" ? clamp01(button.value) : button.pressed ? 1 : 0;
}

/** Trigger axes on many pads report -1…1; convert to 0…1. */
function trigger01(value: number) {
  return clamp01((value + 1) / 2);
}

export function sampleBindings(
  pads: readonly (Gamepad | null)[],
  bindings: readonly ControlBinding[],
  previous: RiderControlState = EMPTY_RIDER_CONTROLS,
  sitButtonDown = false,
): { state: RiderControlState; sitButtonDown: boolean } {
  const next: RiderControlState = { ...EMPTY_RIDER_CONTROLS, sit: previous.sit };
  let sitDown = sitButtonDown;

  for (const bind of bindings) {
    if (bind.kind === "other") continue;
    const pad = pads[bind.device] ?? pads[0];
    if (!pad) continue;

    let value = 0;
    if (bind.source === "axis") {
      const axis = axisValue(pad, bind.index, false);
      if (
        bind.kind === "throttle" ||
        bind.kind === "frontBrake" ||
        bind.kind === "rearBrake" ||
        bind.kind === "clutch"
      ) {
        value = trigger01(bind.invert ? -axis : axis);
      } else {
        value = bind.invert ? -axis : axis;
      }
    } else if (bind.source === "button") {
      value = buttonValue(pad, bind.index);
      if (bind.invert) value = 1 - value;
    } else {
      continue;
    }

    switch (bind.kind) {
      case "throttle":
        next.throttle = Math.max(next.throttle, value);
        break;
      case "frontBrake":
        next.frontBrake = Math.max(next.frontBrake, value);
        break;
      case "rearBrake":
        next.rearBrake = Math.max(next.rearBrake, value);
        break;
      case "clutch":
        next.clutch = Math.max(next.clutch, value);
        break;
      case "lean":
        next.lean = -value;
        break;
      case "leanFB":
        next.leanFB = value;
        break;
      case "leanLR":
        next.leanLR = value;
        break;
      case "steer":
        next.steer = value;
        break;
      case "sit": {
        const pressed = value > 0.5;
        if (pressed && !sitDown) next.sit = previous.sit > 0.5 ? 0 : 1;
        sitDown = pressed;
        break;
      }
      case "shiftUp":
        next.shiftUp = value > 0.5 || next.shiftUp;
        break;
      case "shiftDown":
        next.shiftDown = value > 0.5 || next.shiftDown;
        break;
      case "reset":
        next.reset = value > 0.5 || next.reset;
        break;
      default:
        break;
    }
  }

  return { state: next, sitButtonDown: sitDown };
}

export function mergeLiveControls(
  telemetry: {
    throttle: number;
    frontBrake: number;
    rearBrake: number;
    clutch: number;
    steer: number;
    roll: number;
  },
  pad: RiderControlState,
): RiderControlState {
  return {
    ...pad,
    // Prefer the live packet for anything the plugin already sends.
    throttle: telemetry.throttle,
    frontBrake: telemetry.frontBrake,
    rearBrake: telemetry.rearBrake,
    clutch: telemetry.clutch,
    steer: telemetry.steer / 40,
    lean: Math.sin((telemetry.roll * Math.PI) / 180),
  };
}
