import type { PadTrace } from "./gamepad.ts";
import type { Pose6 } from "./motion.ts";
import type { BikeEvent, LivePacket, SessionInfo, Telemetry } from "./types.ts";

export type RecFrame = {
  t: number;
  telemetry: Telemetry;
  pad: PadTrace;
  /** Optional rich capture for later analysis — old files omit these. */
  state?: number;
  event?: BikeEvent;
  session?: SessionInfo;
  receivedAt?: number;
  pose?: Pose6;
  seq?: number;
};

export type RecordingFile = {
  id: string;
  name: string;
  startedAt: number;
  durationMs: number;
  samples: RecFrame[];
  /** Full-rate archive of every live packet seen while recording. */
  archive?: RecFrame[];
};

export type RecordingMeta = {
  id: string;
  name: string;
  startedAt: number;
  durationMs: number;
  frames: number;
  archiveFrames?: number;
};

export function newRecordingId() {
  const d = new Date();
  const stamp = d.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `rec-${stamp}`;
}

export function recordingMeta(rec: RecordingFile): RecordingMeta {
  return {
    id: rec.id,
    name: rec.name,
    startedAt: rec.startedAt,
    durationMs: rec.durationMs,
    frames: rec.samples.length,
    archiveFrames: rec.archive?.length,
  };
}

/** Snapshot one archive row from the live path. */
export function archiveFrameFromLive(opts: {
  t: number;
  packet: LivePacket;
  pad: PadTrace;
  pose: Pose6;
  seq?: number;
}): RecFrame {
  return {
    t: opts.t,
    telemetry: opts.packet.telemetry,
    pad: opts.pad,
    state: opts.packet.state,
    event: opts.packet.event,
    session: opts.packet.session,
    receivedAt: opts.packet.receivedAt,
    pose: { ...opts.pose },
    seq: opts.seq,
  };
}
