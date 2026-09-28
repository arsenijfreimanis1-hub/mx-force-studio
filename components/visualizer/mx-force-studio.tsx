"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Circle,
  Gauge,
  Pause,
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
import { normalizeTelemetry } from "@/lib/mxb/units";
import type {
  BikeEvent,
  ForceId,
  LivePacket,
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

export function MxForceStudio() {
  const [mode, setMode] = useState<SourceMode>("demo");
  const [scenario, setScenario] = useState<ScenarioId>("launch");
  const [playing, setPlaying] = useState(true);
  const [sandbox, setSandbox] = useState<SandboxInputs>(DEFAULT_SANDBOX);
  const [hidden, setHidden] = useState<Set<ForceId>>(new Set(["aero", "gyro"]));
  const [livePacket, setLivePacket] = useState<LivePacket | null>(null);
  const [liveOk, setLiveOk] = useState(false);
  const [cameraMode, setCameraMode] = useState<"orbit" | "pov">("orbit");
  const [snapshot, setSnapshot] = useState<Snapshot>(restingSnapshot);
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
      const view = stepSim(simRef.current, telemetry, dt);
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

  const usingLive = Boolean(mode === "live" && liveOk && livePacket);
  const telemetry = snapshot.telemetry;
  const { pose, crash, rider, pcgi } = snapshot.view;
  const transport = snapshot.transport;
  const event: BikeEvent = usingLive && livePacket ? livePacket.event : DEFAULT_EVENT;
  const model = useMemo(() => buildForceModel(telemetry, event), [telemetry, event]);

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

  const startRecording = () => {
    const take = transportRef.current;
    take.recording = true;
    take.replaying = false;
    take.recordT = 0;
    take.replayT = 0;
    take.scrub = false;
    take.frames = [];
  };

  const stopRecording = () => {
    transportRef.current.recording = false;
  };

  const startReplay = () => {
    const take = transportRef.current;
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

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-6">
        <div>
          <p className="text-[11px] font-medium tracking-[0.22em] text-sky-400 uppercase">
            MX Bikes · 250F Force Studio
          </p>
          <h1 className="text-lg font-semibold tracking-tight md:text-xl">
            250F forces on a six-joint rig
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={usingLive ? "default" : "outline"} className="gap-1.5">
            {usingLive ? <Radio className="size-3" /> : <Unplug className="size-3" />}
            {usingLive ? "MX Bikes live" : liveOk ? "Live ready" : "Demo physics"}
          </Badge>
          <Badge variant="secondary">
            {event.bikeName}
            {event.trackName ? ` · ${event.trackName}` : ""}
          </Badge>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="relative min-h-[52vh] border-b border-border lg:border-r lg:border-b-0">
          <BikeCanvas
            telemetry={telemetry}
            model={model}
            hidden={hidden}
            cameraMode={cameraMode}
            pose={pose}
            rider={rider}
            engaged={crash.phase === "riding"}
          />

          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap gap-2 p-3 md:p-4">
            <HudChip label="Speed" value={`${speedKph(telemetry.speedMs).toFixed(0)} km/h`} />
            <HudChip label="RPM" value={Math.round(telemetry.rpm).toLocaleString()} />
            <HudChip label="Gear" value={gearLabel(telemetry.gear)} />
            <HudChip label="Lean" value={`${telemetry.roll.toFixed(0)}°`} />
            <HudChip label="Long G" value={formatG(telemetry.accelG.z)} />
            <HudChip label="Lat G" value={formatG(telemetry.accelG.x)} />
            <HudChip label="Vert G" value={formatG(telemetry.accelG.y)} />
            {model.airborne ? <HudChip label="Contact" value="Airborne" warn /> : null}
            <HudChip
              label="Rig"
              value={
                transport.replaying
                  ? "Replay"
                  : crash.phase === "homing"
                    ? "Homing"
                    : crash.phase === "holding"
                      ? "At base"
                      : "Tracking"
              }
              warn={crash.crashed}
            />
            {pcgi > 0.35 && crash.phase === "riding" ? (
              <HudChip label="PCGI" value="Limiting" warn />
            ) : null}
            {transport.recording ? (
              <HudChip label="Record" value={formatClock(transport.t)} warn />
            ) : null}
          </div>

          <div className="absolute inset-x-3 bottom-3 flex flex-col items-end gap-2 md:inset-x-4 md:bottom-4">
            {transport.count > 0 && !transport.recording ? (
              <div
                className="pointer-events-auto w-full max-w-md rounded-lg border border-white/10 bg-black/55 px-3 py-2 backdrop-blur-sm"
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
                <div className="mb-1 flex items-center justify-between text-[10px] tracking-wide text-white/55 uppercase">
                  <span>{transport.replaying ? "Replay" : "Take"}</span>
                  <span className="font-mono text-white">
                    {formatClock(transport.replaying ? transport.t : 0)} / {formatClock(transport.duration)}
                  </span>
                </div>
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
            <div className="flex flex-wrap justify-end gap-2">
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
              {transport.replaying ? null : transport.recording ? (
                <Button size="sm" variant="secondary" onClick={stopRecording}>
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
                    Exit replay
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={startReplay}>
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
                {playing ? "Pause" : "Play"}
              </Button>
            </div>
          </div>
        </section>

        <aside className="flex min-h-0 flex-col bg-card">
          <ScrollArea className="min-h-0 flex-1">
            <div className="flex flex-col gap-5 p-4">
              <div className="grid gap-2">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Source
                </p>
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
                    Sandbox
                  </Button>
                  <Button
                    size="sm"
                    variant={mode === "live" ? "default" : "outline"}
                    onClick={() => setMode("live")}
                  >
                    <Radio />
                    Live
                  </Button>
                </div>
                {mode === "live" ? (
                  <p className="text-xs leading-5 text-muted-foreground">
                    {liveOk
                      ? "Receiving MX Bikes telemetry. The bike stays in the garage while the forces update from your session."
                      : "Waiting for mxb_force_studio.dlo. Copy it into the MX Bikes plugins folder, run npm run bridge, then go on track."}
                  </p>
                ) : null}
              </div>

              {mode !== "live" ? (
                <div className="grid gap-2">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Riding case
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SCENARIOS.filter((item) => item.id !== "sandbox").map((item) => (
                      <Button
                        key={item.id}
                        size="sm"
                        variant={mode === "demo" && scenario === item.id ? "default" : "outline"}
                        className="h-auto justify-start py-2 text-left whitespace-normal"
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
                  <p className="text-xs leading-5 text-muted-foreground">
                    {SCENARIOS.find((item) => item.id === (mode === "sandbox" ? "sandbox" : scenario))?.blurb}
                  </p>
                </div>
              ) : null}

              {mode === "sandbox" ? (
                <div className="grid gap-3">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Simulate each input
                  </p>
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
                    label="Steer (neg = right)"
                    value={sandbox.steer}
                    min={-40}
                    max={40}
                    step={0.5}
                    display={`${sandbox.steer.toFixed(0)}°`}
                    onChange={(steer) => patchSandbox({ steer })}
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
                    label="Pitch (wheelie +)"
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
                    display={`${sandbox.speedKph.toFixed(0)} km/h`}
                    onChange={(speedKphValue) => patchSandbox({ speedKph: speedKphValue })}
                  />
                  <NumberSlider
                    label="Fork travel"
                    value={sandbox.frontTravel}
                    min={0}
                    max={0.95}
                    display={`${Math.round(sandbox.frontTravel * 100)}%`}
                    onChange={(frontTravel) => patchSandbox({ frontTravel })}
                  />
                  <NumberSlider
                    label="Shock travel"
                    value={sandbox.rearTravel}
                    min={0}
                    max={0.95}
                    display={`${Math.round(sandbox.rearTravel * 100)}%`}
                    onChange={(rearTravel) => patchSandbox({ rearTravel })}
                  />
                  <NumberSlider
                    label="RPM"
                    value={sandbox.rpm}
                    min={1500}
                    max={14000}
                    step={50}
                    display={`${Math.round(sandbox.rpm)}`}
                    onChange={(rpm) => patchSandbox({ rpm })}
                  />
                  <NumberSlider
                    label="Gear"
                    value={sandbox.gear}
                    min={0}
                    max={5}
                    step={1}
                    display={gearLabel(sandbox.gear)}
                    onChange={(gear) => patchSandbox({ gear: Math.round(gear) })}
                  />
                </div>
              ) : null}

              <div className="grid gap-2">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Motion rig
                </p>
                <p className="text-xs leading-5 text-muted-foreground">
                  Six joints, one actuator each, stacked from the floor up: yaw, surge, sway,
                  heave, pitch, roll. A four-post deck only spans heave, pitch, and roll — the
                  fourth post is fixed by the other three — and it cannot surge, sway, or yaw.
                  These joints are in series, not a hexapod.
                </p>
                <p className={`text-xs font-medium ${crash.crashed || pcgi > 0.35 ? "text-amber-300" : "text-foreground"}`}>
                  {transport.replaying
                    ? "Replaying the recorded take. The camera stays yours."
                    : pcgi > 0.35 && crash.phase === "riding"
                      ? "PCGI — slowing pitch, roll, and heave so a hard hit cannot snap the bars"
                      : crash.phase === "homing"
                        ? "Crash — driving every actuator back to base"
                        : crash.phase === "holding"
                          ? "Holding at base until the bike is upright"
                          : "Tracking the bike"}
                  {crash.reasons.length ? ` · ${crash.reasons.join(", ")}` : ""}
                </p>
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
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Forces
                  </p>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => setHidden(new Set())}
                  >
                    Show all
                  </Button>
                </div>
                <div className="grid gap-2">
                  {FORCE_ORDER.map((id) => {
                    const force = model.forces.find((item) => item.id === id);
                    if (!force) return null;
                    const meta = FORCE_META[id];
                    return (
                      <div
                        key={id}
                        className="rounded-lg border border-border bg-background/60 px-3 py-2"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="size-2.5 rounded-full"
                            style={{ background: meta.color }}
                          />
                          <span className="flex-1 text-sm font-medium">{force.name}</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {force.kind === "moment"
                              ? `${force.magnitude.toFixed(0)} Nm`
                              : formatNewtons(force.magnitude)}
                          </span>
                          <Switch
                            checked={!hidden.has(id)}
                            onCheckedChange={() => toggleForce(id)}
                            size="sm"
                          />
                        </div>
                        <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                          {force.description}
                        </p>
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
    <div className="pointer-events-auto rounded-lg border border-white/10 bg-black/55 px-2.5 py-1.5 backdrop-blur-sm">
      <p className="text-[10px] tracking-wide text-white/55 uppercase">{label}</p>
      <p className={`font-mono text-sm ${warn ? "text-amber-300" : "text-white"}`}>{value}</p>
    </div>
  );
}
