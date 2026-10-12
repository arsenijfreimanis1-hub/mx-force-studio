import type { RecordingFrame } from "./recording";
import { recordingDuration } from "./recording";

export type SavedTake = {
  id: string;
  name: string;
  createdAt: number;
  duration: number;
  frameCount: number;
  frames: RecordingFrame[];
};

const STORAGE_KEY = "mxb-force-studio-takes-v1";
const MAX_TAKES = 12;

type Listener = () => void;
const listeners = new Set<Listener>();

function emitTakes() {
  for (const listener of listeners) listener();
}

export function subscribeTakes(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function canUseStorage() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

const NO_TAKES: SavedTake[] = [];
let cachedRaw: string | null = null;
let cachedTakes: SavedTake[] = NO_TAKES;

function parseTakes(raw: string | null): SavedTake[] {
  if (!raw) return NO_TAKES;
  try {
    const parsed = JSON.parse(raw) as SavedTake[];
    if (!Array.isArray(parsed)) return NO_TAKES;
    return parsed.filter((take) => take && Array.isArray(take.frames) && take.frames.length > 0);
  } catch {
    return NO_TAKES;
  }
}

/** useSyncExternalStore snapshot: same array until storage changes, or React loops forever. */
export function loadSavedTakes(): SavedTake[] {
  if (!canUseStorage()) return NO_TAKES;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedTakes = parseTakes(raw);
  }
  return cachedTakes;
}

export function serverTakes(): SavedTake[] {
  return NO_TAKES;
}

export function persistSavedTakes(takes: SavedTake[]) {
  if (!canUseStorage()) return;
  const trimmed = takes.slice(0, MAX_TAKES);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  emitTakes();
}

export function makeTakeName(existing: readonly SavedTake[]) {
  const stamp = new Date();
  const label = stamp.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const base = `Take ${label}`;
  if (!existing.some((take) => take.name === base)) return base;
  return `${base} (${existing.length + 1})`;
}

export function saveTakeFromFrames(
  frames: RecordingFrame[],
  existing: readonly SavedTake[],
  name?: string,
): SavedTake {
  return {
    id: `take-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: name ?? makeTakeName(existing),
    createdAt: Date.now(),
    duration: recordingDuration(frames),
    frameCount: frames.length,
    frames: frames.map((frame) => ({
      ...frame,
      telemetry: structuredClone(frame.telemetry),
      pose: { ...frame.pose },
      rider: {
        ...frame.rider,
        hip: [...frame.rider.hip],
        throwOffset: [...frame.rider.throwOffset],
      },
      crash: {
        ...frame.crash,
        reasons: [...frame.crash.reasons],
        throwDir: { ...frame.crash.throwDir },
      },
    })),
  };
}
