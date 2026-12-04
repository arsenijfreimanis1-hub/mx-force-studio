/**
 * The two standalone films. Times are seconds. The strip reuses the garage
 * reveal; this file is only the mount onto the sim.
 */

import { REVEAL_DROPS, type Shot } from "./reveal.ts";

export const STRIPPED_PART_IDS = REVEAL_DROPS.flatMap((drop) => drop.parts);

export const MOUNT_SECONDS = 6.4;

export type MountFrame = {
  /** Extra metres above the jaws. */
  lift: number;
  /** 1 is caps swung open, 0 is pinched shut. */
  caps: number;
  shot: Shot;
  done: boolean;
};

const KEYS: { t: number; shot: Shot }[] = [
  { t: 0, shot: { eye: [4.4, 2.05, 3.0], target: [0, 1.3, 0.05] } },
  { t: 0.8, shot: { eye: [4.15, 1.9, 2.7], target: [0, 1.38, 0.08] } },
  { t: 3.5, shot: { eye: [4.05, 1.65, 2.75], target: [0, 1.1, 0.02] } },
  { t: 6.4, shot: { eye: [4.5, 1.75, 3.2], target: [0, 1.08, 0] } },
];

function smooth(u: number) {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
}

function shotAt(t: number): Shot {
  if (t <= KEYS[0].t) return KEYS[0].shot;
  const last = KEYS[KEYS.length - 1];
  if (t >= last.t) return last.shot;
  for (let i = 0; i < KEYS.length - 1; i++) {
    const a = KEYS[i];
    const b = KEYS[i + 1];
    if (t < a.t || t > b.t) continue;
    const u = smooth((t - a.t) / (b.t - a.t));
    return {
      eye: [
        a.shot.eye[0] + (b.shot.eye[0] - a.shot.eye[0]) * u,
        a.shot.eye[1] + (b.shot.eye[1] - a.shot.eye[1]) * u,
        a.shot.eye[2] + (b.shot.eye[2] - a.shot.eye[2]) * u,
      ],
      target: [
        a.shot.target[0] + (b.shot.target[0] - a.shot.target[0]) * u,
        a.shot.target[1] + (b.shot.target[1] - a.shot.target[1]) * u,
        a.shot.target[2] + (b.shot.target[2] - a.shot.target[2]) * u,
      ],
    };
  }
  return last.shot;
}

export function mountAt(t: number): MountFrame {
  const time = Math.max(0, t);
  const drop = smooth((time - 0.8) / 2.4);
  const close = smooth((time - 3.4) / 1.1);
  return {
    lift: 0.46 * (1 - drop),
    caps: 1 - close,
    shot: shotAt(time),
    done: time >= MOUNT_SECONDS,
  };
}
