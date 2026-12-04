"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Crosshair, Eye, EyeOff, Maximize, Minimize, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ASSEMBLY_ORDER, BIKE_SPECS, MODEL_CREDIT, type PartInfo } from "@/components/inspect/parts";
import type { FocusRequest } from "@/components/inspect/inspect-canvas";

const InspectCanvas = dynamic(
  () => import("@/components/inspect/inspect-canvas").then((mod) => mod.InspectCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Loading the 450 EXC…</div>
    ),
  },
);

function assemblyRank(name: string) {
  const i = ASSEMBLY_ORDER.indexOf(name);
  return i === -1 ? ASSEMBLY_ORDER.length : i;
}

export function BikeInspector() {
  const [parts, setParts] = useState<PartInfo[]>([]);
  const [explode, setExplode] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [ghost, setGhost] = useState(false);
  const [focus, setFocus] = useState<FocusRequest>({ id: null, nonce: 0 });

  const groups = useMemo(() => {
    const map = new Map<string, PartInfo[]>();
    for (const part of parts) {
      const list = map.get(part.assembly) ?? [];
      list.push(part);
      map.set(part.assembly, list);
    }
    return [...map.entries()]
      .sort((a, b) => assemblyRank(a[0]) - assemblyRank(b[0]))
      .map(([name, list]) => ({ name, parts: list.sort((a, b) => a.label.localeCompare(b.label)) }));
  }, [parts]);

  const selectedPart = parts.find((part) => part.id === selected) ?? null;
  const hoveredPart = parts.find((part) => part.id === hovered) ?? null;

  const onParts = useCallback((list: PartInfo[]) => setParts(list), []);
  const onHover = useCallback((id: string | null) => setHovered(id), []);
  const onSelect = useCallback((id: string | null) => setSelected(id), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
      if (event.key.toLowerCase() === "e" && !(event.target instanceof HTMLInputElement)) {
        setExplode((value) => (value > 0.5 ? 0 : 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleAssembly = (name: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
    if (selectedPart?.assembly === name) setSelected(null);
  };

  const soloAssembly = (name: string) => {
    setHidden(new Set(groups.map((group) => group.name).filter((group) => group !== name)));
  };

  const selectFromList = (part: PartInfo) => {
    setSelected(part.id);
    if (hidden.has(part.assembly)) {
      setHidden((prev) => {
        const next = new Set(prev);
        next.delete(part.assembly);
        return next;
      });
    }
  };

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-background text-foreground md:flex-row">
      <section className="relative min-h-0 flex-1">
        <InspectCanvas
          explode={explode}
          selected={selected}
          hovered={hovered}
          hidden={hidden}
          ghost={ghost}
          focus={focus}
          onParts={onParts}
          onSelect={onSelect}
          onHover={onHover}
        />

        <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2">
          <Button size="sm" variant="secondary" className="pointer-events-auto" render={<Link href="/" />} nativeButton={false}>
            <ArrowLeft />
            Garage
          </Button>
          <div className="rounded-md border border-white/10 bg-black/55 px-2 py-1 backdrop-blur-sm">
            <p className="text-[9px] tracking-wide text-white/55 uppercase">Sketchfab model</p>
            <p className="font-mono text-xs text-white">450 EXC</p>
          </div>
        </div>

        <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex justify-center">
          <div className="pointer-events-auto flex w-[min(100%,26rem)] items-center gap-3 rounded-lg border border-white/10 bg-black/60 px-3 py-2 backdrop-blur-sm">
            <Button size="icon-sm" variant="ghost" title="Assemble" onClick={() => setExplode(0)}>
              <Minimize />
            </Button>
            <div className="grid flex-1 gap-1">
              <span className="flex justify-between text-[10px] tracking-wide text-white/60 uppercase">
                <span>Explode</span>
                <span className="font-mono text-white">{Math.round(explode * 100)}%</span>
              </span>
              <Slider
                value={[explode]}
                min={0}
                max={1}
                step={0.01}
                onValueChange={(next) => setExplode(Number(Array.isArray(next) ? next[0] : next))}
              />
            </div>
            <Button size="icon-sm" variant="ghost" title="Explode (E)" onClick={() => setExplode(1)}>
              <Maximize />
            </Button>
          </div>
        </div>

        {hoveredPart && hoveredPart.id !== selected ? (
          <div className="pointer-events-none absolute top-3 right-3 rounded-md border border-white/10 bg-black/60 px-2 py-1 backdrop-blur-sm">
            <p className="text-[9px] tracking-wide text-white/55 uppercase">{hoveredPart.assembly}</p>
            <p className="text-xs text-white">{hoveredPart.label}</p>
          </div>
        ) : null}
      </section>

      <aside className="flex max-h-[45dvh] min-h-0 w-full flex-col border-t border-border bg-card md:max-h-none md:w-80 md:border-t-0 md:border-l">
        <div className="border-b border-border px-3 py-2.5">
          {selectedPart ? (
            <div className="grid gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] tracking-wide text-sky-400 uppercase">{selectedPart.assembly}</p>
                  <p className="text-sm font-medium">{selectedPart.label}</p>
                </div>
                <div className="flex gap-1">
                  <Button size="icon-xs" variant="ghost" title="Focus camera" onClick={() => setFocus((f) => ({ id: selectedPart.id, nonce: f.nonce + 1 }))}>
                    <Crosshair />
                  </Button>
                  <Button size="icon-xs" variant="ghost" title="Deselect (Esc)" onClick={() => setSelected(null)}>
                    ×
                  </Button>
                </div>
              </div>
              <p className="text-xs leading-5 text-muted-foreground">{selectedPart.spec}</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Material</dt>
                <dd>{selectedPart.material}</dd>
                <dt className="text-muted-foreground">Envelope</dt>
                <dd className="font-mono">
                  {selectedPart.sizeMm[2]} L × {selectedPart.sizeMm[0]} W × {selectedPart.sizeMm[1]} H mm
                </dd>
                <dt className="text-muted-foreground">Part id</dt>
                <dd className="font-mono text-muted-foreground">{selectedPart.id}</dd>
              </dl>
              <label className="flex items-center justify-between text-xs text-muted-foreground">
                Ghost the rest
                <Switch checked={ghost} onCheckedChange={setGhost} size="sm" />
              </label>
            </div>
          ) : (
            <div className="grid gap-1">
              <p className="text-sm font-medium">Click any part</p>
              <p className="text-xs leading-5 text-muted-foreground">
                Orbit with drag, pan with right-drag, zoom with scroll. Slide to explode, or press E.
              </p>
            </div>
          )}
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="grid gap-4 p-3">
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Assemblies</p>
                <div className="flex gap-1">
                  <Button size="xs" variant="ghost" onClick={() => setFocus((f) => ({ id: null, nonce: f.nonce + 1 }))}>
                    <RotateCcw />
                    Recenter
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setHidden(new Set())}>
                    All
                  </Button>
                </div>
              </div>
              {groups.map((group) => {
                const off = hidden.has(group.name);
                return (
                  <div key={group.name} className="grid gap-1">
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        title={off ? "Show" : "Hide"}
                        onClick={() => toggleAssembly(group.name)}
                      >
                        {off ? <EyeOff /> : <Eye />}
                      </Button>
                      <button
                        type="button"
                        className={`flex-1 text-left text-xs font-medium ${off ? "text-muted-foreground line-through" : ""}`}
                        onClick={() => soloAssembly(group.name)}
                        title="Show only this assembly"
                      >
                        {group.name}
                      </button>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {group.parts.length}
                      </Badge>
                    </div>
                    {off ? null : (
                      <div className="grid gap-0.5 pl-7">
                        {group.parts.map((part) => (
                          <button
                            key={part.id}
                            type="button"
                            onClick={() => selectFromList(part)}
                            onPointerEnter={() => setHovered(part.id)}
                            onPointerLeave={() => setHovered(null)}
                            className={`truncate rounded px-1.5 py-0.5 text-left text-xs transition-colors ${
                              part.id === selected
                                ? "bg-sky-500/20 text-sky-200"
                                : part.id === hovered
                                  ? "bg-muted text-foreground"
                                  : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {part.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <Separator />

            <div className="grid gap-1.5">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Model</p>
              <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs">
                {BIKE_SPECS.map((spec) => (
                  <div key={spec.label} className="contents">
                    <dt className="text-muted-foreground">{spec.label}</dt>
                    <dd className="text-right font-mono">{spec.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-[11px] leading-4 text-muted-foreground">
                {parts.length} selectable groups (one mesh per material). Explode offsets are generated from each
                group&apos;s center.
              </p>
              <p className="text-[11px] leading-4 text-muted-foreground">
                <a className="text-sky-400 underline-offset-2 hover:underline" href={MODEL_CREDIT.url} target="_blank" rel="noreferrer">
                  {MODEL_CREDIT.title}
                </a>
                {" by "}
                {MODEL_CREDIT.author}
                {" · "}
                <a className="text-sky-400 underline-offset-2 hover:underline" href={MODEL_CREDIT.licenseUrl} target="_blank" rel="noreferrer">
                  {MODEL_CREDIT.license}
                </a>
              </p>
            </div>
          </div>
        </ScrollArea>
      </aside>
    </div>
  );
}
