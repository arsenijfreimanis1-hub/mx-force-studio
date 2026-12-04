import { NextResponse } from "next/server";
import { homedir } from "node:os";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_XINPUT_BINDINGS,
  parseControlsText,
  parseGlobalProfile,
  type ControlBinding,
} from "@/lib/mxb/controls";

function mxbRootCandidates() {
  const home = homedir();
  return [
    join(home, "Documents", "PiBoSo", "MX Bikes"),
    join(home, "My Documents", "PiBoSo", "MX Bikes"),
    join(home, "Documentos", "PiBoSo", "MX Bikes"),
  ];
}

function findMxbRoot() {
  for (const root of mxbRootCandidates()) {
    if (existsSync(/*turbopackIgnore: true*/ root)) return root;
  }
  return null;
}

function readText(path: string) {
  try {
    return readFileSync(/*turbopackIgnore: true*/ path, "utf8");
  } catch {
    return null;
  }
}

export async function GET() {
  const root = findMxbRoot();
  if (!root) {
    return NextResponse.json({
      ok: false,
      root: null,
      profile: null,
      controlsPath: null,
      bindings: DEFAULT_XINPUT_BINDINGS,
      source: "default-xinput",
      message:
        "MX Bikes Documents folder was not found. Showing standard controller mappings until a profile is available.",
    });
  }

  const globalPath = join(root, "global.ini");
  const globalText = readText(globalPath) ?? "";
  let profile = parseGlobalProfile(globalText);
  const profilesDir = join(root, "profiles");
  if (!profile && existsSync(/*turbopackIgnore: true*/ profilesDir)) {
    const names = readdirSync(/*turbopackIgnore: true*/ profilesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    profile = names[0] ?? null;
  }

  if (!profile) {
    return NextResponse.json({
      ok: false,
      root,
      profile: null,
      controlsPath: null,
      bindings: DEFAULT_XINPUT_BINDINGS,
      source: "default-xinput",
      message: "No MX Bikes profile was found under Documents\\PiBoSo\\MX Bikes\\profiles.",
    });
  }

  const controlsPath = join(profilesDir, profile, "controls.txt");
  const controlsText = readText(controlsPath);
  let bindings: ControlBinding[] = DEFAULT_XINPUT_BINDINGS;
  let source: "controls.txt" | "default-xinput" = "default-xinput";
  if (controlsText && controlsText.trim()) {
    const parsed = parseControlsText(controlsText);
    if (parsed.length) {
      bindings = parsed;
      source = "controls.txt";
    }
  }

  return NextResponse.json({
    ok: source === "controls.txt",
    root,
    profile,
    controlsPath,
    bindings,
    source,
    message:
      source === "controls.txt"
        ? `Loaded bindings from profile "${profile}".`
        : `Profile "${profile}" has no readable controls.txt yet. Showing standard controller mappings.`,
  });
}
