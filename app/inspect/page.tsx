import type { Metadata } from "next";
import { BikeInspector } from "@/components/inspect/bike-inspector";

export const metadata: Metadata = {
  title: "250 SX inspector · Force Studio",
  description: "1:1 KTM 250 SX (2023) model. Explode it and inspect every part.",
};

export default function InspectPage() {
  return <BikeInspector />;
}
