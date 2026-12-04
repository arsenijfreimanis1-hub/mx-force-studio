"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { FilmStage, type FilmClip } from "@/components/visualizer/film-stage";

const CLIPS = new Set<FilmClip>(["front", "rear", "finish", "sim"]);

function Film() {
  const params = useSearchParams();
  const asked = params.get("clip");
  const clip: FilmClip = asked && CLIPS.has(asked as FilmClip) ? (asked as FilmClip) : "front";
  return <FilmStage clip={clip} record={params.get("record") === "1"} />;
}

export default function FilmPage() {
  return (
    <Suspense fallback={null}>
      <Film />
    </Suspense>
  );
}
