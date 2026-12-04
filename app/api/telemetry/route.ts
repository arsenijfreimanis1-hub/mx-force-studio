import { NextResponse } from "next/server";
import { ingestLivePacket } from "@/lib/mxb/live-store";
import { liveFromHydrated, persistLivePacket } from "@/lib/mxb/live-persist";
import { parsePluginJson } from "@/lib/mxb/plugin-json";
import type { LivePacket, Telemetry } from "@/lib/mxb/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isTelemetry(value: unknown): value is Telemetry {
  if (!value || typeof value !== "object") return false;
  const t = value as Record<string, unknown>;
  return typeof t.speedMs === "number" && typeof t.throttle === "number";
}

export async function GET() {
  return NextResponse.json(liveFromHydrated());
}

export async function POST(request: Request) {
  let body: Partial<LivePacket>;
  try {
    body = parsePluginJson<Partial<LivePacket>>(await request.text());
  } catch {
    return NextResponse.json({ error: "Body is not JSON." }, { status: 400 });
  }

  const leavingTrack = typeof body.state === "number" && body.state < 1;
  if (!leavingTrack && !isTelemetry(body.telemetry)) {
    return NextResponse.json(
      { error: "Body must include a telemetry object with speedMs and throttle." },
      { status: 400 },
    );
  }

  const seq = (body as { seq?: number }).seq;
  const packet = ingestLivePacket({
    state: body.state,
    event: body.event,
    session: body.session,
    telemetry: body.telemetry,
    seq: typeof seq === "number" ? seq : undefined,
  });

  persistLivePacket(packet);
  return NextResponse.json({ ok: true, receivedAt: packet.receivedAt });
}
