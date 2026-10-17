"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Boxes,
  Circle,
  Gauge,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  SlidersHorizontal,
  Square,
  Unplug,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  DEFAULT_XINPUT_BINDINGS,
  EMPTY_RIDER_CONTROLS,
  mergeLiveControls,
  sampleBindings,
  type ControlBinding,
  type RiderControlState,
} from "@/lib/mxb/controls";
import { DEFAULT_EVENT, DEFAULT_SANDBOX, restTelemetry } from "@/lib/mxb/defaults";
import { SCENARIOS, telemetryForScenario } from "@/lib/mxb/demo";
import { FORCE_META, buildForceModel, formatG, formatNewtons, speedKph } from "@/lib/mxb/forces";
import { ACTUATOR_LIMIT, ACTUATOR_META } from "@/lib/mxb/motion";
import {
  frameAt,
  MAX_RECORD_SECONDS,
  recordingDuration,
  type RecordingFrame,
} from "@/lib/mxb/recording";
import { neutralRider } from "@/lib/mxb/rider";
import { createSim, stepSim, type SimView } from "@/lib/mxb/sim";
import {
  loadSavedTakes,
  persistSavedTakes,
  saveTakeFromFrames,
  serverTakes,
  subscribeTakes,
  type SavedTake,
} from "@/lib/mxb/takes";
import { normalizeTelemetry } from "@/lib/mxb/units";
import type {
  BikeEvent,
  ForceId,
  LivePacket,
  RiderBodyInputs,
  SandboxInputs,
  ScenarioId,
  SourceMode,
  Telemetry,
} from "@/lib/mxb/types";

const BikeCanvas = dynamic(
  () => import("@/components/visualizer/bike-canvas").then((mod) => mod.BikeCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Lighting the garage…
      </div>
    ),
  },
);

const FORCE_ORDER: ForceId[] = [
  "gravity",
  "frontNormal",
  "rearNormal",
  "drive",
  "frontBrake",
  "rearBrake",
  "longitudinal",
  "lateral",
  "vertical",
  "fork",
  "shock",
  "aero",
  "steer",
  "gyro",
];

function gearLabel(gear: number) {
  if (gear <= 0) return "N";
  return String(gear);
}

function NumberSlider({
  label,
  value,
  min,
  max,
  step = 0.01,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span className="font-mono text-foreground">{display}</span>
      </span>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(next) => {
          const n = Array.isArray(next) ? next[0] : next;
          onChange(Number(n));
        }}
      />
    </label>
  );
}

type TransportView = {
  recording: boolean;
  replaying: boolean;
  t: number;
  duration: number;
  count: number;
};

type Snapshot = {
  telemetry: Telemetry;
  view: SimView;
  transport: TransportView;
};

type Transport = {
  recording: boolean;
  recordT: number;
  frames: RecordingFrame[];
  replaying: boolean;
  replayT: number;
  scrub: boolean;
};

function restingView(): SimView {
  return {
    pose: { yaw: 0, surge: 0, sway: 0, heave: 0, pitch: 0, roll: 0 },
    crash: {
      phase: "riding",
      crashed: false,
      reasons: [],
      separation: 0,
      throwDir: { x: 0, y: 0, z: 0 },
    },
    rider: neutralRider(),
    pcgi: 0,
  };
}

function restingSnapshot(): Snapshot {
  return {
    telemetry: restTelemetry(),
    view: restingView(),
    transport: { recording: false, replaying: false, t: 0, duration: 0, count: 0 },
  };
}

function formatClock(seconds: number) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

function InputMeter({ label, value, signed = false }: { label: string; value: number; signed?: boolean }) {
  const shown = signed ? Math.min(1, Math.max(-1, value)) : Math.min(1, Math.max(0, value));
  const width = signed ? Math.abs(shown) * 50 : shown * 100;
  const left = signed ? (shown >= 0 ? 50 : 50 - width) : 0;
  return (
    <div className="grid gap-1">
      <span className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{label}</span>
        <span className="font-mono text-foreground">
          {signed ? shown.toFixed(2) : `${Math.round(shown * 100)}%`}
        </span>
      </span>
      <span className="relative h-1.5 overflow-hidden rounded-full bg-muted">
        {signed ? <span className="absolute top-0 left-1/2 h-full w-px bg-white/25" /> : null}
        <span
          className="absolute top-0 h-full rounded-full bg-sky-400"
          style={{ left: `${left}%`, width: `${width}%` }}
        />
      </span>
    </div>
  );
}

export function MxForceStudio() {
  const shellRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<SourceMode>("demo");
  const [scenario, setScenario] = useState<ScenarioId>("launch");
  const [playing, setPlaying] = useState(true);
  const [sandbox, setSandbox] = useState<SandboxInputs>(DEFAULT_SANDBOX);
  const [hidden, setHidden] = useState<Set<ForceId>>(new Set(["aero", "gyro"]));
  const [livePacket, setLivePacket] = useState<LivePacket | null>(null);
  const [liveOk, setLiveOk] = useState(false);
  const [cameraMode, setCameraMode] = useState<"orbit" | "pov">("orbit");
  const [reveal, setReveal] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>(restingSnapshot);
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const [widget, setWidget] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const takes = useSyncExternalStore(subscribeTakes, loadSavedTakes, serverTakes);
  const [bindings, setBindings] = useState<ControlBinding[]>(DEFAULT_XINPUT_BINDINGS);
  const [controlsNote, setControlsNote] = useState("Loading controller binds…");
  const [padState, setPadState] = useState<RiderControlState>(EMPTY_RIDER_CONTROLS);
  const clockRef = useRef(0);
  const simRef = useRef(createSim());
  const transportRef = useRef<Transport>({
    recording: false,
    recordT: 0,
    frames: [],
    replaying: false,
    replayT: 0,
    scrub: false,
  });
  const resetRef = useRef(`${mode}:${scenario}`);
  const padRef = useRef<RiderControlState>(EMPTY_RIDER_CONTROLS);
  const sitDownRef = useRef(false);
  const bindingsRef = useRef(bindings);
  const inputsRef = useRef({
    mode,
    scenario,
    playing,
    sandbox,
    liveOk,
    livePacket,
    resetKey: `${mode}:${scenario}`,
  });

  useEffect(() => {
    bindingsRef.current = bindings;
  }, [bindings]);

  useEffect(() => {
    inputsRef.current = {
      mode,
      scenario,
      playing,
      sandbox,
      liveOk,
      livePacket,
      resetKey: `${mode}:${scenario}`,
    };
  }, [mode, scenario, playing, sandbox, liveOk, livePacket]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch("/api/controls", { cache: "no-store" });
        const body = (await response.json()) as {
          bindings?: ControlBinding[];
          message?: string;
          profile?: string | null;
          source?: string;
        };
        if (cancelled) return;
        if (body.bindings?.length) setBindings(body.bindings);
        setControlsNote(
          body.message ??
            (body.profile ? `Profile ${body.profile}` : "Using standard controller mappings"),
        );
      } catch {
        if (!cancelled) setControlsNote("Could not read MX Bikes binds. Using standard mappings.");
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const pads = typeof navigator !== "undefined" ? navigator.getGamepads?.() ?? [] : [];
      const sampled = sampleBindings(
        Array.from(pads),
        bindingsRef.current,
        padRef.current,
        sitDownRef.current,
      );
      sitDownRef.current = sampled.sitButtonDown;
      padRef.current = sampled.state;
      setPadState(sampled.state);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const input = inputsRef.current;
      if (input.resetKey !== resetRef.current) {
        resetRef.current = input.resetKey;
        simRef.current = createSim();
        clockRef.current = 0;
      }
      const transport = transportRef.current;
      const transportView = (): TransportView => ({
        recording: transport.recording,
        replaying: transport.replaying,
        t: transport.replaying ? transport.replayT : transport.recordT,
        duration: recordingDuration(transport.frames),
        count: transport.frames.length,
      });

      const bodyFromSandbox = (): RiderBodyInputs => ({
        sit: input.sandbox.sit,
        leanFB: input.sandbox.leanFB,
        leanLR: input.sandbox.leanLR,
      });

      if (transport.replaying && transport.frames.length) {
        const length = recordingDuration(transport.frames);
        if (input.playing && !transport.scrub && transport.replayT < length) {
          transport.replayT = Math.min(length, transport.replayT + dt);
        }
        const sample = frameAt(transport.frames, transport.replayT);
        if (sample) {
          setSnapshot({
            telemetry: sample.telemetry,
            view: {
              pose: sample.pose,
              rider: sample.rider,
              crash: sample.crash,
              pcgi: sample.pcgi,
            },
            transport: transportView(),
          });
        }
        frame = requestAnimationFrame(tick);
        return;
      }

      if (input.playing && input.mode !== "live") clockRef.current += dt;
      const raw: Telemetry =
        input.mode === "live"
          ? input.liveOk && input.livePacket
            ? input.livePacket.telemetry
            : restTelemetry({ rpm: 0, wheelMaterial: [0, 0] })
          : telemetryForScenario(
              input.mode === "sandbox" ? "sandbox" : input.scenario,
              clockRef.current,
              input.sandbox,
            );
      const telemetry = normalizeTelemetry(raw);
      const body: RiderBodyInputs =
        input.mode === "live"
          ? {
              sit: padRef.current.sit,
              leanFB: padRef.current.leanFB,
              leanLR: padRef.current.leanLR,
            }
          : input.mode === "sandbox"
            ? bodyFromSandbox()
            : { sit: 0, leanFB: 0, leanLR: 0 };
      const view = stepSim(simRef.current, telemetry, dt, body);
      if (transport.recording) {
        transport.recordT += dt;
        if (transport.recordT <= MAX_RECORD_SECONDS) {
          transport.frames.push({
            t: transport.recordT,
            telemetry: structuredClone(telemetry),
            pose: { ...view.pose },
            rider: {
              ...view.rider,
              hip: [...view.rider.hip],
              throwOffset: [...view.rider.throwOffset],
            },
            crash: {
              ...view.crash,
              reasons: [...view.crash.reasons],
              throwDir: { ...view.crash.throwDir },
            },
            pcgi: view.pcgi,
          });
        } else {
          transport.recording = false;
        }
      }
      setSnapshot({ telemetry, view, transport: transportView() });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await fetch("/api/telemetry", { cache: "no-store" });
        const body = (await response.json()) as {
          live: boolean;
          packet: LivePacket | null;
        };
        if (!cancelled) {
          setLiveOk(body.live);
          setLivePacket(body.packet);
        }
      } catch {
        if (!cancelled) setLiveOk(false);
      }
    };
    poll();
    const id = window.setInterval(poll, 80);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const usingLive = Boolean(mode === "live" && liveOk && livePacket);
  const telemetry = snapshot.telemetry;
  const { pose, crash, rider, pcgi } = snapshot.view;
  const transport = snapshot.transport;
  const event: BikeEvent = usingLive && livePacket ? livePacket.event : DEFAULT_EVENT;
  const model = useMemo(() => buildForceModel(telemetry, event), [telemetry, event]);
  const shownControls = usingLive
    ? mergeLiveControls(telemetry, padState)
    : mode === "sandbox"
      ? {
          ...EMPTY_RIDER_CONTROLS,
          throttle: sandbox.throttle,
          frontBrake: sandbox.frontBrake,
          rearBrake: sandbox.rearBrake,
          clutch: sandbox.gear === 0 ? 0.85 : 0,
          lean: Math.sin((-sandbox.lean * Math.PI) / 180),
          leanFB: sandbox.leanFB,
          leanLR: sandbox.leanLR,
          sit: sandbox.sit,
          steer: sandbox.steer / 40,
        }
      : {
          ...EMPTY_RIDER_CONTROLS,
          throttle: telemetry.throttle,
          frontBrake: telemetry.frontBrake,
          rearBrake: telemetry.rearBrake,
          clutch: telemetry.clutch,
          lean: Math.sin((telemetry.roll * Math.PI) / 180),
          steer: telemetry.steer / 40,
        };

  const toggleForce = (id: ForceId) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const patchSandbox = (partial: Partial<SandboxInputs>) => {
    setMode("sandbox");
    setScenario("sandbox");
    setSandbox((prev) => ({ ...prev, ...partial }));
  };

  const persistTakes = (next: SavedTake[]) => {
    persistSavedTakes(next);
  };

  const startRecording = () => {
    const take = transportRef.current;
    take.recording = true;
    take.replaying = false;
    take.recordT = 0;
    take.replayT = 0;
    take.scrub = false;
    take.frames = [];
  };

  const stopRecording = (save = true) => {
    const take = transportRef.current;
    take.recording = false;
    if (save && take.frames.length > 1) {
      const saved = saveTakeFromFrames(take.frames, takes);
      persistTakes([saved, ...takes]);
    }
  };

  const startReplay = (frames?: RecordingFrame[]) => {
    const take = transportRef.current;
    if (frames?.length) take.frames = frames.map((frame) => structuredClone(frame));
    if (!take.frames.length) return;
    take.recording = false;
    take.replaying = true;
    take.scrub = false;
    take.replayT = 0;
    setPlaying(true);
  };

  const exitReplay = () => {
    transportRef.current.replaying = false;
    transportRef.current.scrub = false;
  };

  const togglePlayback = () => {
    const take = transportRef.current;
    if (take.replaying && !playing) {
      const length = recordingDuration(take.frames);
      if (take.replayT >= length - 0.05) take.replayT = 0;
    }
    setPlaying((value) => !value);
  };

  const toggleFullscreen = async () => {
    const node = shellRef.current;
    if (!node) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    setWidget(false);
    await node.requestFullscreen();
  };

  const shellClass = widget
    ? "fixed right-4 bottom-4 z-50 flex h-[min(42vh,420px)] w-[min(92vw,520px)] flex-col overflow-hidden rounded-xl border border-border bg-background text-foreground shadow-2xl"
    : "flex h-dvh min-h-0 flex-col bg-background text-foreground";

  return (
    <div ref={shellRef} className={shellClass}>
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium tracking-[0.18em] text-sky-400 uppercase">
            Force Studio
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={usingLive ? "default" : "outline"} className="gap-1.5">
            {usingLive ? <Radio className="size-3" /> : <Unplug className="size-3" />}
            {usingLive ? "Live" : liveOk ? "Ready" : "Demo"}
          </Badge>
          <Button size="sm" variant="ghost" title="Inspect the 450 EXC model" render={<Link href="/inspect" />} nativeButton={false}>
            <Boxes />
            Inspect
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setLeftOpen((v) => !v)} title="Left panel">
            <PanelLeft />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setRightOpen((v) => !v)} title="Right panel">
            <PanelRight />
          </Button>
          <Button
            size="sm"
            variant={widget ? "default" : "ghost"}
            onClick={() => {
              setWidget((v) => !v);
              if (document.fullscreenElement) void document.exitFullscreen();
            }}
            title="Widget view"
          >
            <PictureInPicture2 />
          </Button>
          <Button size="sm" variant={fullscreen ? "default" : "ghost"} onClick={() => void toggleFullscreen()} title="Fullscreen">
            {fullscreen ? <Minimize2 /> : <Maximize2 />}
          </Button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <section className="absolute inset-0">
          <BikeCanvas
            telemetry={telemetry}
            model={model}
            hidden={hidden}
            cameraMode={cameraMode}
            pose={pose}
            rider={rider}
            engaged={crash.phase === "riding"}
            reveal={reveal}
          />

          <div className="pointer-events-none absolute top-3 left-3 z-10 flex w-[min(92vw,18rem)] flex-col gap-2">
            <div className="pointer-events-auto rounded-lg border border-white/10 bg-black/60 p-2 backdrop-blur-sm">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[10px] tracking-wide text-white/55 uppercase">Recording</p>
                <span className="font-mono text-xs text-white">
                  {transport.recording || transport.replaying
                    ? formatClock(transport.t)
                    : transport.count
                      ? formatClock(transport.duration)
                      : "0:00"}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {transport.replaying ? null : transport.recording ? (
                  <Button size="sm" variant="secondary" onClick={() => stopRecording(true)}>
                    <Square />
                    Stop
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={startRecording}>
                    <Circle />
                    Record
                  </Button>
                )}
                {transport.count > 0 && !transport.recording ? (
                  transport.replaying ? (
                    <Button size="sm" variant="secondary" onClick={exitReplay}>
                      Exit
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => startReplay()}>
                      Replay
                    </Button>
                  )
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={togglePlayback}
                  disabled={mode === "live" && !transport.replaying}
                >
                  {playing ? <Pause /> : <Play />}
                </Button>
              </div>
              {transport.count > 0 && !transport.recording ? (
                <div
                  className="mt-2"
                  onPointerDown={() => {
                    transportRef.current.scrub = true;
                  }}
                  onPointerUp={() => {
                    transportRef.current.scrub = false;
                  }}
                  onPointerCancel={() => {
                    transportRef.current.scrub = false;
                  }}
                >
                  <Slider
                    value={[transport.replaying ? transport.t : 0]}
                    min={0}
                    max={Math.max(transport.duration, 0.01)}
                    step={0.01}
                    onValueChange={(next) => {
                      const n = Array.isArray(next) ? next[0] : next;
                      const take = transportRef.current;
                      take.replaying = true;
                      take.recording = false;
                      take.scrub = true;
                      take.replayT = Number(n);
                    }}
                  />
                </div>
              ) : null}
            </div>

            <div className="pointer-events-none flex flex-wrap gap-1.5">
              <HudChip label="Speed" value={`${speedKph(telemetry.speedMs).toFixed(0)}`} />
              <HudChip label="Gear" value={gearLabel(telemetry.gear)} />
              <HudChip label="Lean" value={`${telemetry.roll.toFixed(0)}°`} />
              {pcgi > 0.35 && crash.phase === "riding" ? <HudChip label="PCGI" value="Limit" warn /> : null}
              {crash.crashed ? <HudChip label="Rig" value={crash.phase} warn /> : null}
              {crash.crashed && crash.reasons[0] ? (
                <HudChip label="Why" value={crash.reasons[0]} warn />
              ) : null}
            </div>
          </div>

          <div className="pointer-events-none absolute top-3 right-3 z-10 flex flex-col items-end gap-2">
            <div className="pointer-events-auto flex gap-1.5">
              <Button
                size="sm"
                variant={cameraMode === "pov" ? "default" : "secondary"}
                onClick={() => setCameraMode("pov")}
              >
                POV
              </Button>
              <Button
                size="sm"
                variant={cameraMode === "orbit" ? "default" : "secondary"}
                onClick={() => setCameraMode("orbit")}
              >
                Orbit
              </Button>
              <Button
                size="sm"
                variant={reveal ? "default" : "secondary"}
                onClick={() => setReveal((v) => !v)}
                title="Hide the motion rig and garage pad"
              >
                Reveal
              </Button>
            </div>
            <HudChip label="G" value={`${formatG(telemetry.accelG.z)} / ${formatG(telemetry.accelG.x)}`} />
          </div>
        </section>

        <aside
          className={`absolute inset-y-0 left-0 z-20 flex w-[min(92vw,20rem)] flex-col border-r border-border bg-card/95 backdrop-blur-md transition-transform duration-200 ${
            leftOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Controls</p>
            <Button size="sm" variant="ghost" onClick={() => setLeftOpen(false)}>
              Close
            </Button>
          </div>
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-4 p-3">
              <div className="grid gap-2">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Source</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <Button
                    size="sm"
                    variant={mode === "demo" ? "default" : "outline"}
                    onClick={() => {
                      setMode("demo");
                      if (scenario === "sandbox") setScenario("launch");
                    }}
                  >
                    <Gauge />
                    Demo
                  </Button>
                  <Button
                    size="sm"
                    variant={mode === "sandbox" ? "default" : "outline"}
                    onClick={() => {
                      setMode("sandbox");
                      setScenario("sandbox");
                    }}
                  >
                    <SlidersHorizontal />
                    Box
                  </Button>
                  <Button size="sm" variant={mode === "live" ? "default" : "outline"} onClick={() => setMode("live")}>
                    <Radio />
                    Live
                  </Button>
                </div>
              </div>

              {mode !== "live" ? (
                <div className="grid gap-2">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Cases</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SCENARIOS.filter((item) => item.id !== "sandbox").map((item) => (
                      <Button
                        key={item.id}
                        size="sm"
                        variant={mode === "demo" && scenario === item.id ? "default" : "outline"}
                        className="h-auto justify-start py-1.5 text-left whitespace-normal"
                        onClick={() => {
                          setMode("demo");
                          setScenario(item.id);
                          setPlaying(true);
                        }}
                      >
                        {item.name}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="grid gap-2">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Inputs</p>
                <p className="text-[11px] leading-4 text-muted-foreground">{controlsNote}</p>
                <InputMeter label="Throttle" value={shownControls.throttle} />
                <InputMeter label="Front brake" value={shownControls.frontBrake} />
                <InputMeter label="Rear brake" value={shownControls.rearBrake} />
                <InputMeter label="Clutch" value={shownControls.clutch} />
                <InputMeter label="Lean L/R" value={shownControls.lean} signed />
                <InputMeter label="Lean F/B" value={shownControls.leanFB} signed />
                <InputMeter label="Rider L/R" value={shownControls.leanLR} signed />
                <InputMeter label="Sit" value={shownControls.sit} />
                <InputMeter label="Steer" value={shownControls.steer} signed />
              </div>

              {mode === "sandbox" ? (
                <div className="grid gap-3">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Sandbox</p>
                  <NumberSlider
                    label="Throttle"
                    value={sandbox.throttle}
                    min={0}
                    max={1}
                    display={`${Math.round(sandbox.throttle * 100)}%`}
                    onChange={(throttle) => patchSandbox({ throttle })}
                  />
                  <NumberSlider
                    label="Front brake"
                    value={sandbox.frontBrake}
                    min={0}
                    max={1}
                    display={`${Math.round(sandbox.frontBrake * 100)}%`}
                    onChange={(frontBrake) => patchSandbox({ frontBrake })}
                  />
                  <NumberSlider
                    label="Rear brake"
                    value={sandbox.rearBrake}
                    min={0}
                    max={1}
                    display={`${Math.round(sandbox.rearBrake * 100)}%`}
                    onChange={(rearBrake) => patchSandbox({ rearBrake })}
                  />
                  <NumberSlider
                    label="Lean right"
                    value={sandbox.lean}
                    min={-45}
                    max={45}
                    step={0.5}
                    display={`${sandbox.lean.toFixed(0)}°`}
                    onChange={(lean) => patchSandbox({ lean })}
                  />
                  <NumberSlider
                    label="Sit"
                    value={sandbox.sit}
                    min={0}
                    max={1}
                    display={sandbox.sit > 0.5 ? "Sit" : "Stand"}
                    onChange={(sit) => patchSandbox({ sit })}
                  />
                  <NumberSlider
                    label="Lean F/B"
                    value={sandbox.leanFB}
                    min={-1}
                    max={1}
                    display={sandbox.leanFB.toFixed(2)}
                    onChange={(leanFB) => patchSandbox({ leanFB })}
                  />
                  <NumberSlider
                    label="Rider L/R"
                    value={sandbox.leanLR}
                    min={-1}
                    max={1}
                    display={sandbox.leanLR.toFixed(2)}
                    onChange={(leanLR) => patchSandbox({ leanLR })}
                  />
                  <NumberSlider
                    label="Steer"
                    value={sandbox.steer}
                    min={-40}
                    max={40}
                    step={0.5}
                    display={`${sandbox.steer.toFixed(0)}°`}
                    onChange={(steer) => patchSandbox({ steer })}
                  />
                  <NumberSlider
                    label="Pitch"
                    value={sandbox.pitch}
                    min={-20}
                    max={35}
                    step={0.5}
                    display={`${sandbox.pitch.toFixed(0)}°`}
                    onChange={(pitch) => patchSandbox({ pitch })}
                  />
                  <NumberSlider
                    label="Speed"
                    value={sandbox.speedKph}
                    min={0}
                    max={90}
                    step={1}
                    display={`${sandbox.speedKph.toFixed(0)}`}
                    onChange={(speedKphValue) => patchSandbox({ speedKph: speedKphValue })}
                  />
                </div>
              ) : null}
            </div>
          </ScrollArea>
        </aside>

        <aside
          className={`absolute inset-y-0 right-0 z-20 flex w-[min(92vw,20rem)] flex-col border-l border-border bg-card/95 backdrop-blur-md transition-transform duration-200 ${
            rightOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Garage</p>
            <Button size="sm" variant="ghost" onClick={() => setRightOpen(false)}>
              Close
            </Button>
          </div>
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-4 p-3">
              <div className="grid gap-2">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Recordings</p>
                {takes.length === 0 ? (
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    Stop a recording to save it here. Replay keeps the camera yours.
                  </p>
                ) : (
                  takes.map((take) => (
                    <div key={take.id} className="rounded-lg border border-border px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{take.name}</p>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            {formatClock(take.duration)} · {take.frameCount} frames
                          </p>
                        </div>
                        <div className="flex gap-1">
                          <Button size="sm" variant="secondary" onClick={() => startReplay(take.frames)}>
                            Play
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => persistTakes(takes.filter((item) => item.id !== take.id))}
                          >
                            Del
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <Separator />

              <div className="grid gap-2">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Motion rig</p>
                <p className={`text-xs font-medium ${crash.crashed || pcgi > 0.35 ? "text-amber-300" : "text-foreground"}`}>
                  {transport.replaying
                    ? "Replay"
                    : pcgi > 0.35 && crash.phase === "riding"
                      ? "PCGI limiting"
                      : crash.phase === "homing"
                        ? "Homing"
                        : crash.phase === "holding"
                          ? "At base"
                          : "Tracking"}
                </p>
                {crash.reasons.length ? (
                  <p className="text-[11px] text-amber-200/90">{crash.reasons.join(" · ")}</p>
                ) : null}
                <div className="grid gap-2">
                  {ACTUATOR_META.map((actuator) => (
                    <ActuatorBar
                      key={actuator.id}
                      name={actuator.name}
                      value={pose[actuator.id]}
                      limit={ACTUATOR_LIMIT[actuator.id]}
                      unit={actuator.unit}
                    />
                  ))}
                </div>
              </div>

              <Separator />

              <div className="grid gap-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Forces</p>
                  <Button size="xs" variant="ghost" onClick={() => setHidden(new Set())}>
                    All
                  </Button>
                </div>
                <div className="grid gap-1.5">
                  {FORCE_ORDER.map((id) => {
                    const force = model.forces.find((item) => item.id === id);
                    if (!force) return null;
                    const meta = FORCE_META[id];
                    return (
                      <div key={id} className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5">
                        <span className="size-2 rounded-full" style={{ background: meta.color }} />
                        <span className="flex-1 truncate text-xs font-medium">{force.shortName}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {force.kind === "moment"
                            ? `${force.magnitude.toFixed(0)}`
                            : formatNewtons(force.magnitude)}
                        </span>
                        <Switch checked={!hidden.has(id)} onCheckedChange={() => toggleForce(id)} size="sm" />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </ScrollArea>
        </aside>
      </div>
    </div>
  );
}

function ActuatorBar({
  name,
  value,
  limit,
  unit,
}: {
  name: string;
  value: number;
  limit: number;
  unit: string;
}) {
  const fraction = Math.min(1, Math.max(-1, value / limit));
  const shown = unit === "m" ? `${(value * 100).toFixed(1)} cm` : `${value.toFixed(1)}${unit}`;
  return (
    <div className="grid gap-1">
      <span className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{name}</span>
        <span className="font-mono text-foreground">{shown}</span>
      </span>
      <span className="relative h-1.5 overflow-hidden rounded-full bg-muted">
        <span className="absolute top-0 left-1/2 h-full w-px bg-white/30" />
        <span
          className="absolute top-0 h-full w-1.5 rounded-full bg-amber-400"
          style={{ left: `calc(50% + ${fraction * 50}% - 3px)` }}
        />
      </span>
    </div>
  );
}

function HudChip({
  label,
  value,
  warn = false,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="pointer-events-auto rounded-md border border-white/10 bg-black/55 px-2 py-1 backdrop-blur-sm">
      <p className="text-[9px] tracking-wide text-white/55 uppercase">{label}</p>
      <p className={`font-mono text-xs ${warn ? "text-amber-300" : "text-white"}`}>{value}</p>
    </div>
  );
}
