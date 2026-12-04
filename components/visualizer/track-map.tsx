"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Telemetry } from "@/lib/mxb/types";
import { projectWorldToMap, type MapBounds } from "@/lib/mxb/map-project";

type Pt = { x: number; z: number };

/**
 * Corner track map: the MX Bikes track-folder map image with the rider
 * projected through world bounds (sidecar or first-lap fit).
 */
export function TrackMap({
  trackId,
  trackName,
  telemetry,
  live,
  className = "",
}: {
  trackId: string;
  trackName: string;
  telemetry: Telemetry;
  live: boolean;
  className?: string;
}) {
  const [hasImage, setHasImage] = useState(false);
  const [imgKey, setImgKey] = useState("");
  const [fileBounds, setFileBounds] = useState<MapBounds | null>(null);
  const [fitBounds, setFitBounds] = useState<MapBounds | null>(null);
  const path = useRef<Pt[]>([]);
  const fitLocked = useRef(false);
  const lastTrackPos = useRef(-1);

  useEffect(() => {
    if (!trackId && !trackName) {
      setHasImage(false);
      setImgKey("");
      setFileBounds(null);
      setFitBounds(null);
      fitLocked.current = false;
      path.current = [];
      return;
    }
    const key = `${trackId}|${trackName}`;
    let cancelled = false;
    void fetch(
      `/api/track-map?meta=1&trackId=${encodeURIComponent(trackId)}&trackName=${encodeURIComponent(trackName)}`,
    )
      .then((r) => r.json())
      .then((body: { found?: boolean; bounds?: MapBounds | null }) => {
        if (cancelled) return;
        setHasImage(Boolean(body.found));
        setFileBounds(body.bounds ?? null);
        setFitBounds(null);
        fitLocked.current = Boolean(body.bounds);
        setImgKey(key);
        path.current = [];
        lastTrackPos.current = -1;
      })
      .catch(() => {
        if (!cancelled) setHasImage(false);
      });
    return () => {
      cancelled = true;
    };
  }, [trackId, trackName]);

  useEffect(() => {
    if (!live || !hasImage || fileBounds) return;
    const p = telemetry.position;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    const list = path.current;
    const last = list[list.length - 1];
    if (last && Math.hypot(last.x - p.x, last.z - p.z) < 1.2) return;
    list.push({ x: p.x, z: p.z });
    if (list.length > 1200) list.splice(0, list.length - 1200);

    // Lock bounds after the first full lap (trackPos wraps past 0.95 → under 0.1).
    const tp = telemetry.trackPos;
    if (
      !fitLocked.current &&
      list.length > 40 &&
      Number.isFinite(tp) &&
      lastTrackPos.current > 0.9 &&
      tp < 0.15
    ) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const pt of list) {
        minX = Math.min(minX, pt.x);
        maxX = Math.max(maxX, pt.x);
        minZ = Math.min(minZ, pt.z);
        maxZ = Math.max(maxZ, pt.z);
      }
      const pad = Math.max(6, Math.max(maxX - minX, maxZ - minZ) * 0.06);
      setFitBounds({ minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad });
      fitLocked.current = true;
    }
    lastTrackPos.current = Number.isFinite(tp) ? tp : lastTrackPos.current;
  }, [
    live,
    hasImage,
    fileBounds,
    telemetry.position.x,
    telemetry.position.z,
    telemetry.trackPos,
    telemetry.time,
  ]);

  const bounds = fileBounds ?? fitBounds;

  const provisional = useMemo(() => {
    if (bounds) return null;
    const pts = path.current;
    if (pts.length < 2) {
      const p = telemetry.position;
      return { minX: p.x - 40, maxX: p.x + 40, minZ: p.z - 40, maxZ: p.z + 40 };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const pt of pts) {
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minZ = Math.min(minZ, pt.z);
      maxZ = Math.max(maxZ, pt.z);
    }
    const pad = Math.max(8, Math.max(maxX - minX, maxZ - minZ) * 0.08);
    return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
  }, [bounds, telemetry.position.x, telemetry.position.z, telemetry.time, hasImage]);

  const label = trackName || trackId || "Track";
  const imgSrc =
    hasImage && imgKey
      ? `/api/track-map?trackId=${encodeURIComponent(trackId)}&trackName=${encodeURIComponent(trackName)}&t=${encodeURIComponent(imgKey)}`
      : "";

  const active = bounds ?? provisional;
  if (!hasImage || !active) return null;

  const { xPct, yPct } = projectWorldToMap(telemetry.position.x, telemetry.position.z, active);
  const yaw = ((telemetry.yaw % 360) + 360) % 360;

  if (!live && !hasImage) return null;

  return (
    <div
      className={`pointer-events-none absolute bottom-3 z-20 w-44 overflow-hidden rounded-md border border-white/15 bg-black/55 shadow-lg backdrop-blur-sm ${className}`}
    >
      <div className="relative aspect-square w-full">
        {imgSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imgSrc} alt={label} className="absolute inset-0 h-full w-full object-contain opacity-90" />
        ) : null}
        <div
          className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black bg-amber-300 shadow"
          style={{
            left: `${Math.min(100, Math.max(0, xPct))}%`,
            top: `${Math.min(100, Math.max(0, yPct))}%`,
            transform: `translate(-50%, -50%) rotate(${yaw}deg)`,
          }}
        />
      </div>
      <p className="truncate px-1.5 py-1 font-mono text-[9px] text-white/80">{label}</p>
    </div>
  );
}
