"use client";

import { useCallback, useRef } from "react";
import type { MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer } from "@react-three/drei";
import { ExcBike } from "@/components/visualizer/exc-bike";
import { MotionPedestal } from "@/components/visualizer/support-rod";
import { restTelemetry } from "@/lib/mxb/defaults";
import { MOUNT_SECONDS, STRIPPED_PART_IDS, mountAt } from "@/lib/mxb/film";
import { DEFAULT_FRAME_TRAVEL, PLATFORM_HOME_Y, identityPose, type FrameTravel, type Pose6 } from "@/lib/mxb/motion";
import { FILM_CLIPS } from "@/lib/mxb/reveal";
import type { Telemetry } from "@/lib/mxb/types";

const FILM_W = 1920;
const FILM_H = 1080;
const FPS = 24;

export type FilmClip = "front" | "rear" | "finish" | "sim";

function clipRange(clip: FilmClip) {
  if (clip === "sim") return { start: 0, end: MOUNT_SECONDS, file: "crf-sim.webm" };
  const found = FILM_CLIPS.find((item) => item.id === clip);
  if (!found) return FILM_CLIPS[0];
  return found;
}

function Lights() {
  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight position={[3.2, 6, 3]} intensity={1.8} color="#fff4e0" />
      <directionalLight position={[-3, 3.5, -2]} intensity={0.7} color="#d7e4ff" />
      <Environment resolution={64} environmentIntensity={0.55}>
        <Lightformer form="rect" intensity={2.4} position={[0, 4, 0]} rotation-x={Math.PI / 2} scale={[6, 6, 1]} />
        <Lightformer form="rect" intensity={1.2} position={[4, 1.5, 2]} rotation-y={-Math.PI / 3} scale={[4, 2, 1]} />
        <Lightformer form="rect" intensity={0.9} color="#fdba74" position={[-4, 1.5, -2]} rotation-y={Math.PI / 3} scale={[4, 2, 1]} />
      </Environment>
    </>
  );
}

function FilmClock({
  clip,
  clockRef,
  holdRef,
  timeRef,
  liftRef,
  capsRef,
}: {
  clip: FilmClip;
  clockRef: MutableRefObject<number>;
  holdRef: MutableRefObject<boolean>;
  timeRef: MutableRefObject<number | null>;
  liftRef: MutableRefObject<number>;
  capsRef: MutableRefObject<number>;
}) {
  const camera = useThree((state) => state.camera);
  const range = clipRange(clip);
  useFrame(() => {
    if (!holdRef.current) {
      const played = (performance.now() - clockRef.current) / 1000;
      timeRef.current = Math.min(range.end, range.start + Math.max(0, played));
    }
    const t = timeRef.current ?? range.start;
    if (clip !== "sim") return;
    const frame = mountAt(Math.max(0, t - range.start));
    liftRef.current = frame.lift;
    capsRef.current = frame.caps;
    camera.position.set(frame.shot.eye[0], frame.shot.eye[1], frame.shot.eye[2]);
    camera.lookAt(frame.shot.target[0], frame.shot.target[1], frame.shot.target[2]);
  });
  return null;
}

function nextFrame() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

export function FilmStage({ clip, record }: { clip: FilmClip; record: boolean }) {
  const telemetryRef = useRef<Telemetry>(restTelemetry());
  const liveRef = useRef(false);
  const padActiveRef = useRef(false);
  const poseRef = useRef<Pose6>(identityPose());
  const travelRef = useRef<FrameTravel>(DEFAULT_FRAME_TRAVEL);
  const revealStartRef = useRef(0);
  const range = clipRange(clip);
  const clockRef = useRef(0);
  const holdRef = useRef(false);
  const timeRef = useRef<number | null>(range.start);
  const liftRef = useRef(clip === "sim" ? 0.46 : 0);
  const capsRef = useRef(clip === "sim" ? 1 : 0);
  const started = useRef(false);
  const hiddenIds = clip === "sim" ? [...STRIPPED_PART_IDS] : [];
  const noop = useCallback(() => {}, []);

  const onParts = useCallback(() => {
    if (started.current) return;
    started.current = true;
    clockRef.current = performance.now();
    const root = document.documentElement;
    root.dataset.film = record ? "recording" : "playing";
    if (!record) return;
    void (async () => {
      holdRef.current = true;
      const canvas = document.querySelector("canvas");
      if (!canvas) {
        root.dataset.film = "no-canvas";
        return;
      }
      const count = Math.round((range.end - range.start) * FPS);
      try {
        for (let i = 0; i < count; i++) {
          timeRef.current = range.start + i / FPS;
          await nextFrame();
          await nextFrame();
          if (i === 0) {
            const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
            if (gl) {
              const pix = new Uint8Array(4);
              gl.readPixels(8, 8, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pix);
              root.dataset.filmAlpha = String(pix[3]);
              if (pix[3] > 8) throw new Error(`background is not transparent (${pix[3]})`);
            }
          }
          const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((file) => (file ? resolve(file) : reject(new Error("png"))), "image/png");
          });
          const posted = await fetch(`/api/film?name=${range.file}&frame=${i}`, { method: "POST", body: blob });
          if (!posted.ok) throw new Error(await posted.text());
          root.dataset.film = `${i + 1}/${count}`;
        }
        root.dataset.film = "encoding";
        const encoded = await fetch(`/api/film?name=${range.file}&encode=1`, { method: "POST" });
        const body = (await encoded.json()) as { ok?: boolean; path?: string; error?: string; bytes?: number };
        if (!encoded.ok) throw new Error(body.error || "encode failed");
        root.dataset.film = "saved";
        root.dataset.filmPath = body.path ?? "";
        root.dataset.filmBytes = String(body.bytes ?? "");
      } catch (err) {
        root.dataset.film = "error";
        root.dataset.filmPath = err instanceof Error ? err.message : "record failed";
      }
    })();
  }, [range.end, range.file, range.start, record]);

  return (
    <div style={{ width: FILM_W, height: FILM_H, background: "transparent" }}>
      <Canvas
        dpr={1}
        frameloop="always"
        gl={{
          alpha: true,
          premultipliedAlpha: false,
          antialias: true,
          preserveDrawingBuffer: true,
        }}
        camera={{
          fov: 42,
          near: 0.08,
          far: 80,
          position: clip === "sim" ? [4.4, 2.05, 3] : [4.4, 1.45, 0.6],
        }}
        style={{ width: FILM_W, height: FILM_H, background: "transparent" }}
        onCreated={({ gl, scene }) => {
          gl.setClearColor(0x000000, 0);
          scene.background = null;
        }}
      >
        <Lights />
        <FilmClock
          clip={clip}
          clockRef={clockRef}
          holdRef={holdRef}
          timeRef={timeRef}
          liftRef={liftRef}
          capsRef={capsRef}
        />
        {clip === "sim" ? (
          <>
            <MotionPedestal poseRef={poseRef} travelRef={travelRef} />
            <group position={[0, PLATFORM_HOME_Y, 0]}>
              <ExcBike
                telemetryRef={telemetryRef}
                liveRef={liveRef}
                padActiveRef={padActiveRef}
                poseRef={poseRef}
                travelRef={travelRef}
                hiddenIds={hiddenIds}
                onParts={onParts}
                showRider={false}
                revealStartRef={revealStartRef}
                trimmed
                onRevealDone={noop}
                liftRef={liftRef}
                capsRef={capsRef}
              />
            </group>
          </>
        ) : (
          <ExcBike
            telemetryRef={telemetryRef}
            liveRef={liveRef}
            padActiveRef={padActiveRef}
            poseRef={poseRef}
            travelRef={travelRef}
            hiddenIds={hiddenIds}
            onParts={onParts}
            showRider={false}
            revealing
            revealStartRef={revealStartRef}
            onRevealDone={noop}
            bare
            filmTimeRef={timeRef}
          />
        )}
      </Canvas>
    </div>
  );
}
