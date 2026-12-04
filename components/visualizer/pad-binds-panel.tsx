"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_PAD_MAP,
  clearPadOverride,
  mergePadMap,
  savePadOverride,
  type PadMap,
} from "@/lib/mxb/mxb-binds";
import { getActivePadMap, setActivePadMap } from "@/lib/mxb/gamepad";

type BindTarget =
  | "throttleBtn"
  | "frontBrakeBtn"
  | "rearBrakeBtn"
  | "clutchBtn"
  | "throttleAxis"
  | "frontBrakeAxis"
  | "rearBrakeAxis"
  | "clutchAxis"
  | "steerAxis"
  | "leanAxis"
  | "sitAxis"
  | "sitButton";

const TARGETS: { id: BindTarget; label: string; kind: "button" | "axis" }[] = [
  { id: "throttleBtn", label: "Thr btn", kind: "button" },
  { id: "throttleAxis", label: "Thr axis", kind: "axis" },
  { id: "frontBrakeBtn", label: "F brk btn", kind: "button" },
  { id: "frontBrakeAxis", label: "F brk axis", kind: "axis" },
  { id: "rearBrakeBtn", label: "R brk btn", kind: "button" },
  { id: "rearBrakeAxis", label: "R brk axis", kind: "axis" },
  { id: "clutchBtn", label: "Clh btn", kind: "button" },
  { id: "steerAxis", label: "Steer", kind: "axis" },
  { id: "leanAxis", label: "Lean", kind: "axis" },
  { id: "sitAxis", label: "Sit", kind: "axis" },
];

export function PadBindsPanel({
  padId,
  padName,
  onSource,
}: {
  padId: string;
  padName: string;
  onSource: (source: string) => void;
}) {
  const [listening, setListening] = useState<BindTarget | null>(null);
  const [map, setMap] = useState<PadMap>(() => getActivePadMap());
  const [raw, setRaw] = useState({ axes: [] as number[], buttons: [] as number[] });
  const listenRef = useRef<BindTarget | null>(null);
  const baseline = useRef<{ axes: number[]; buttons: number[] } | null>(null);

  useEffect(() => {
    listenRef.current = listening;
  }, [listening]);

  useEffect(() => {
    setMap(getActivePadMap());
  }, [padId]);

  const applyBind = (target: BindTarget, index: number) => {
    const next = {
      ...getActivePadMap(),
      [target]: index,
      source: `Custom · ${padName || padId.slice(0, 20)}`,
    };
    setActivePadMap(next);
    savePadOverride(padId, next);
    setMap(next);
    onSource(next.source);
    setListening(null);
    baseline.current = null;
  };

  useEffect(() => {
    const id = window.setInterval(() => {
      const pads = navigator.getGamepads?.() ?? [];
      const gp = [...pads].find((p) => p && p.id === padId) ?? [...pads].find((p) => p?.connected);
      if (!gp) return;
      const axes = [...gp.axes].map((v) => (Number.isFinite(v) ? v : 0));
      const buttons = [...gp.buttons].map((b) => b?.value ?? 0);
      setRaw({ axes, buttons });

      const target = listenRef.current;
      if (!target || !baseline.current) return;
      const kind = TARGETS.find((t) => t.id === target)?.kind;
      if (kind === "button") {
        for (let i = 0; i < buttons.length; i++) {
          if (buttons[i] > 0.55 && (baseline.current.buttons[i] ?? 0) < 0.2) {
            applyBind(target, i);
            return;
          }
        }
      } else {
        for (let i = 0; i < axes.length; i++) {
          const delta = Math.abs(axes[i] - (baseline.current.axes[i] ?? 0));
          if (delta > 0.45) {
            applyBind(target, i);
            return;
          }
        }
      }
    }, 50);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- poll only; applyBind closes over latest padId
  }, [padId, padName, onSource]);

  const startListen = (target: BindTarget) => {
    const pads = navigator.getGamepads?.() ?? [];
    const gp = [...pads].find((p) => p && p.id === padId) ?? [...pads].find((p) => p?.connected);
    baseline.current = gp
      ? {
          axes: [...gp.axes].map((v) => (Number.isFinite(v) ? v : 0)),
          buttons: [...gp.buttons].map((b) => b?.value ?? 0),
        }
      : { axes: [], buttons: [] };
    setListening(target);
  };

  const reset = () => {
    clearPadOverride(padId);
    const next = mergePadMap(DEFAULT_PAD_MAP);
    setActivePadMap(next);
    setMap(next);
    onSource(next.source);
    setListening(null);
  };

  if (!padId) {
    return <p className="text-[10px] text-muted-foreground">Connect a pad to remap buttons.</p>;
  }

  return (
    <div className="grid gap-1.5">
      <p className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">Pad binds</p>
      <p className="truncate text-[9px] text-muted-foreground">{padName || padId}</p>
      <div className="grid gap-1">
        {TARGETS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`flex items-center justify-between rounded border px-1.5 py-0.5 text-left text-[10px] ${
              listening === t.id ? "border-amber-400 bg-amber-500/15" : "border-border"
            }`}
            onClick={() => startListen(t.id)}
          >
            <span>{t.label}</span>
            <span className="font-mono text-muted-foreground">
              {listening === t.id ? "…" : String(map[t.id] ?? "—")}
            </span>
          </button>
        ))}
      </div>
      <div className="flex gap-1">
        <Button size="xs" variant="outline" onClick={reset}>
          Reset
        </Button>
        <Button
          size="xs"
          variant={map.invertSteer ? "default" : "outline"}
          onClick={() => {
            const next = { ...getActivePadMap(), invertSteer: !getActivePadMap().invertSteer };
            setActivePadMap(next);
            savePadOverride(padId, next);
            setMap(next);
          }}
        >
          Inv steer
        </Button>
      </div>
      <p className="font-mono text-[9px] leading-3 text-muted-foreground">
        A[{raw.axes.slice(0, 6).map((v) => v.toFixed(1)).join(" ")}]
      </p>
    </div>
  );
}
