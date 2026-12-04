/**
 * Locate the MX Bikes track map image for a live session.
 * Looks next to mxbikes.exe and under the user's PiBoSo Documents tree.
 */

import fs from "node:fs";
import path from "node:path";
import { resolveSheetLogDir } from "./plugin-logs.ts";
import type { MapBounds } from "./map-project.ts";

export type { MapBounds } from "./map-project.ts";
export { projectWorldToMap } from "./map-project.ts";

/** Exact filenames the game / track packs use — no fuzzy “map” matches. */
const MAP_NAMES = [
  "map.png",
  "map.jpg",
  "map.jpeg",
  "minimap.png",
  "minimap.jpg",
  "trackmap.png",
  "trackmap.jpg",
  "map.tga",
  "minimap.tga",
];

function appRoot() {
  return process.cwd();
}

function readPointerPlugins(): string | null {
  try {
    const file = path.join(appRoot(), "plugin", "mxb-plugins-dir.txt");
    if (!fs.existsSync(file)) return null;
    const text = fs.readFileSync(file, "utf8").trim().replace(/^['"]|['"]$/g, "");
    return text || null;
  } catch {
    return null;
  }
}

/** Candidate roots that may contain a `tracks` folder. */
export function trackSearchRoots(): string[] {
  const roots: string[] = [];
  const push = (dir: string | null | undefined) => {
    if (!dir) return;
    const norm = path.resolve(dir);
    if (!roots.includes(norm)) roots.push(norm);
  };

  try {
    const { pluginsDir } = resolveSheetLogDir();
    push(path.dirname(pluginsDir));
    push(path.join(path.dirname(pluginsDir), "tracks"));
  } catch {
    /* ignore */
  }

  const pointer = readPointerPlugins();
  if (pointer) {
    push(path.dirname(pointer));
    push(path.join(path.dirname(pointer), "tracks"));
  }

  const env = process.env.MXB_PLUGINS_DIR?.trim();
  if (env) {
    push(path.dirname(env));
    push(path.join(path.dirname(env), "tracks"));
  }

  const home = process.env.USERPROFILE || process.env.HOME || "";
  if (home) {
    push(path.join(home, "Documents", "PiBoSo", "MX Bikes", "tracks"));
    push(path.join(home, "Documents", "PiBoSo", "MX Bikes"));
  }

  push("D:\\New folder\\steamapps\\common\\MX Bikes\\tracks");
  push("C:\\Program Files (x86)\\Steam\\steamapps\\common\\MX Bikes\\tracks");
  push("C:\\Program Files\\Steam\\steamapps\\common\\MX Bikes\\tracks");

  return roots;
}

function slugParts(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function scoreDirName(dirName: string, trackId: string, trackName: string) {
  const dir = dirName.toLowerCase();
  const id = trackId.toLowerCase();
  const name = trackName.toLowerCase();
  if (id && (dir === id || dir.includes(id) || id.includes(dir))) return 100;
  if (name && (dir === name || dir.includes(name))) return 80;
  const parts = slugParts(trackName);
  if (parts.length && parts.every((p) => dir.includes(p))) return 60;
  if (parts.some((p) => p.length > 3 && dir.includes(p))) return 30;
  return 0;
}

function findMapInDir(dir: string): string | null {
  try {
    const names = fs.readdirSync(dir);
    const lower = new Map(names.map((n) => [n.toLowerCase(), n]));
    for (const want of MAP_NAMES) {
      const hit = lower.get(want);
      if (hit) return path.join(dir, hit);
    }
  } catch {
    /* ignore */
  }
  return null;
}

function parseNum(raw: string | undefined) {
  if (raw == null) return NaN;
  const n = Number.parseFloat(raw.trim());
  return Number.isFinite(n) ? n : NaN;
}

/** Read world XZ bounds from common sidecar files next to the map image. */
export function findMapBounds(folder: string): MapBounds | null {
  const candidates = [
    "mapbounds.json",
    "bounds.json",
    "map.json",
    "map.ini",
    "map.cfg",
    "minimap.ini",
    "track.ini",
  ];
  for (const name of candidates) {
    const file = path.join(folder, name);
    try {
      if (!fs.existsSync(file)) continue;
      const text = fs.readFileSync(file, "utf8");
      if (name.endsWith(".json")) {
        const json = JSON.parse(text) as Record<string, unknown>;
        const minX = Number(json.minX ?? json.min_x ?? json.left);
        const maxX = Number(json.maxX ?? json.max_x ?? json.right);
        const minZ = Number(json.minZ ?? json.min_z ?? json.bottom ?? json.minY ?? json.min_y);
        const maxZ = Number(json.maxZ ?? json.max_z ?? json.top ?? json.maxY ?? json.max_y);
        if ([minX, maxX, minZ, maxZ].every(Number.isFinite) && maxX > minX && maxZ > minZ) {
          return { minX, maxX, minZ, maxZ };
        }
      } else {
        const get = (key: string) => {
          const re = new RegExp(`(?:^|\\n)\\s*${key}\\s*[=:]\\s*([-0-9.]+)`, "i");
          return parseNum(text.match(re)?.[1]);
        };
        const minX = get("minx") || get("min_x") || get("left");
        const maxX = get("maxx") || get("max_x") || get("right");
        const minZ = get("minz") || get("min_z") || get("bottom") || get("miny") || get("min_y");
        const maxZ = get("maxz") || get("max_z") || get("top") || get("maxy") || get("max_y");
        if ([minX, maxX, minZ, maxZ].every(Number.isFinite) && maxX > minX && maxZ > minZ) {
          return { minX, maxX, minZ, maxZ };
        }
      }
    } catch {
      /* try next */
    }
  }
  return null;
}

export type TrackMapHit = {
  file: string;
  trackId: string;
  trackName: string;
  folder: string;
  bounds: MapBounds | null;
};

/** Best map image for this track, or null when the install has none we can read. */
export function findTrackMap(trackId: string, trackName: string): TrackMapHit | null {
  const id = (trackId || "").trim();
  const name = (trackName || "").trim();
  if (!id && !name) return null;

  let best: { score: number; file: string; folder: string } | null = null;

  for (const root of trackSearchRoots()) {
    let entries: fs.Dirent[];
    try {
      if (!fs.existsSync(root)) continue;
      const st = fs.statSync(root);
      if (st.isFile()) continue;
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }

    const direct = findMapInDir(root);
    if (direct) {
      const score = scoreDirName(path.basename(root), id, name) + 10;
      if (!best || score > best.score) best = { score, file: direct, folder: root };
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const folder = path.join(root, entry.name);
      const score = scoreDirName(entry.name, id, name);
      if (score < 30) continue;
      const file = findMapInDir(folder);
      if (!file) continue;
      if (!best || score > best.score) best = { score, file, folder };
    }
  }

  if (!best) return null;
  return {
    file: best.file,
    trackId: id,
    trackName: name,
    folder: best.folder,
    bounds: findMapBounds(best.folder),
  };
}

export function mimeForMap(file: string) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".bmp") return "image/bmp";
  if (ext === ".tga") return "image/x-tga";
  return "application/octet-stream";
}
