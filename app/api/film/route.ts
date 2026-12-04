import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function ffmpegBin() {
  return path.join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
}

const NAMES = new Set(["crf-front.webm", "crf-rear.webm", "crf-finish.webm", "crf-sim.webm"]);

function framesDir(name: string) {
  return path.join(os.tmpdir(), "crf-film", name.replace(/\.webm$/, ""));
}

function destFor(name: string) {
  return path.join(os.homedir(), "Desktop", name);
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const name = url.searchParams.get("name") ?? "";
  if (!NAMES.has(name)) return NextResponse.json({ error: "Unknown film" }, { status: 400 });
  const dir = framesDir(name);
  fs.mkdirSync(dir, { recursive: true });

  if (url.searchParams.get("encode") === "1") {
    const ffmpeg = ffmpegBin();
    if (!fs.existsSync(ffmpeg)) return NextResponse.json({ error: "ffmpeg binary is missing" }, { status: 500 });
    const dest = destFor(name);
    const pattern = path.join(dir, "%04d.png");
    const run = spawnSync(
      ffmpeg,
      [
        "-y",
        "-framerate",
        "24",
        "-start_number",
        "0",
        "-i",
        pattern,
        "-c:v",
        "libvpx-vp9",
        "-pix_fmt",
        "yuva420p",
        "-auto-alt-ref",
        "0",
        "-b:v",
        "4M",
        "-an",
        dest,
      ],
      { encoding: "utf8" },
    );
    if (run.status !== 0) {
      return NextResponse.json({ error: (run.stderr || run.stdout || "ffmpeg failed").slice(-1200) }, { status: 500 });
    }
    fs.rmSync(dir, { recursive: true, force: true });
    const bytes = fs.statSync(dest).size;
    return NextResponse.json({ ok: true, path: dest, bytes });
  }

  const frame = Number(url.searchParams.get("frame"));
  if (!Number.isInteger(frame) || frame < 0 || frame > 2000) {
    return NextResponse.json({ error: "Bad frame" }, { status: 400 });
  }
  const buf = Buffer.from(await request.arrayBuffer());
  if (buf.length < 32) return NextResponse.json({ error: "Empty frame" }, { status: 400 });
  fs.writeFileSync(path.join(dir, `${String(frame).padStart(4, "0")}.png`), buf);
  return NextResponse.json({ ok: true, frame, bytes: buf.length });
}
