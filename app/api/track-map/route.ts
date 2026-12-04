import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { findTrackMap, mimeForMap } from "@/lib/mxb/track-map";
import { tgaToPng } from "@/lib/mxb/tga";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const trackId = url.searchParams.get("trackId") ?? "";
  const trackName = url.searchParams.get("trackName") ?? "";
  const hit = findTrackMap(trackId, trackName);
  if (!hit) {
    return NextResponse.json({ ok: false, found: false, trackId, trackName });
  }
  if (url.searchParams.get("meta") === "1") {
    return NextResponse.json({
      ok: true,
      found: true,
      trackId: hit.trackId,
      trackName: hit.trackName,
      folder: hit.folder,
      file: hit.file,
      bounds: hit.bounds,
    });
  }
  try {
    const raw = fs.readFileSync(hit.file);
    const ext = path.extname(hit.file).toLowerCase();
    if (ext === ".tga") {
      const png = tgaToPng(raw);
      return new NextResponse(new Uint8Array(png), {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=60",
        },
      });
    }
    return new NextResponse(new Uint8Array(raw), {
      headers: {
        "Content-Type": mimeForMap(hit.file),
        "Cache-Control": "public, max-age=60",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Could not read map." },
      { status: 500 },
    );
  }
}
