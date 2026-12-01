import type { ReactNode } from "react";

import { ResortMapStage } from "@/components/map/resort-map-stage";

export default function ResortLayout({ children }: { children: ReactNode }) {
  return <ResortMapStage>{children}</ResortMapStage>;
}
