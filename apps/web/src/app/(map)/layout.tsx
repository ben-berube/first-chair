import type { ReactNode } from "react";

import { MapStage } from "@/components/map/map-stage";

/** The globe at `/` and every resort page share this layout, so one map survives the fly-in between them. */
export default function MapLayout({ children }: { children: ReactNode }) {
  return <MapStage>{children}</MapStage>;
}
