import type { Metadata } from "next";
import { BikeInspector } from "@/components/inspect/bike-inspector";

export const metadata: Metadata = {
  title: "450 EXC inspector · Force Studio",
  description: "KTM 450 EXC model from Sketchfab. Explode it and inspect every part group.",
};

export default function InspectPage() {
  return <BikeInspector />;
}
