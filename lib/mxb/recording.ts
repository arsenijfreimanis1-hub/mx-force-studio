import type { CrashAssessment } from "./crash";
import type { RigPose } from "./motion";
import type { RiderPose } from "./rider";
import type { Telemetry } from "./types";

/** One sample of a recorded session. Replay holds these; it does not resimulate. */
export type RecordingFrame = {
  t: number;
  telemetry: Telemetry;
  pose: RigPose;
  rider: RiderPose;
  crash: CrashAssessment;
  pcgi: number;
};

export const MAX_RECORD_SECONDS = 8 * 60;

export function recordingDuration(frames: readonly RecordingFrame[]) {
  if (!frames.length) return 0;
  return frames[frames.length - 1].t;
}

/** Zero-order hold. The sample at or before `t` is the pose on screen. */
export function frameAt(frames: readonly RecordingFrame[], t: number): RecordingFrame | null {
  if (!frames.length) return null;
  if (t <= frames[0].t) return frames[0];
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return frames[lo];
}
