"use client";

import { MountainSnowIcon, RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

export type MapStatus = "loading" | "ready" | "context-lost" | "unsupported";

/** Failed tile loads since the camera last targeted the pose with this key. */
export type TileErrors = { key: string; imagery: number; terrain: number };

/** Quiet notices for the map: never a white screen, never a modal. */
export function MapStatusOverlay({
  status,
  tileErrors,
}: {
  status: MapStatus;
  tileErrors?: TileErrors;
}) {
  switch (status) {
    case "loading":
      return (
        <p
          role="status"
          className="hud-numeric pointer-events-none absolute inset-0 flex animate-pulse items-center justify-center text-xs tracking-widest text-muted-foreground uppercase"
        >
          Loading terrain…
        </p>
      );
    case "unsupported":
      return (
        <Notice
          icon={<MountainSnowIcon className="size-5 text-primary" aria-hidden />}
          title="3D terrain needs WebGL"
          body="This browser or device can't start WebGL, so the mountain can't render. Try a recent Chrome, Safari, or Firefox with hardware acceleration on."
        />
      );
    case "context-lost":
      return <ContextLostNotice />;
    case "ready":
      return tileErrors ? <TileErrorChip errors={tileErrors} /> : null;
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

function ContextLostNotice() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(t);
  }, []);
  return (
    <Notice
      icon={<RotateCwIcon className="size-5 animate-spin text-primary" aria-hidden />}
      title="Restoring the 3D view"
      body="The graphics context was lost, often after the GPU was busy elsewhere. The map rebuilds itself when it comes back."
      action={
        slow ? (
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            Reload
          </Button>
        ) : null
      }
    />
  );
}

function Notice({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
      <div
        role="status"
        className="hud-glass pointer-events-auto flex max-w-sm flex-col items-center gap-2 rounded-lg p-5 text-center"
      >
        {icon}
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{body}</p>
        {action}
      </div>
    </div>
  );
}

/** Below this, a failure is usually one tile at the edge of coverage and not worth a notice. */
const TILE_ERROR_THRESHOLD = 3;

function TileErrorChip({ errors }: { errors: TileErrors }) {
  const parts = [
    errors.imagery >= TILE_ERROR_THRESHOLD ? "imagery" : null,
    errors.terrain >= TILE_ERROR_THRESHOLD ? "elevation" : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <p
      role="status"
      className="hud-glass pointer-events-none absolute top-20 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3 py-1 text-xs text-muted-foreground"
    >
      <TriangleAlertIcon className="size-3.5 text-warning" aria-hidden />
      Some {parts.join(" and ")} tiles didn&apos;t load; parts of the view may be flat or blank.
    </p>
  );
}
