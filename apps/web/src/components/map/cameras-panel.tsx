"use client";

import type { Camera, CameraKind } from "@firstchair/adapters";
import { getResort } from "@firstchair/resorts";
import {
  ExternalLinkIcon,
  FilmIcon,
  ImageIcon,
  MonitorPlayIcon,
  PlayIcon,
  RadioIcon,
} from "lucide-react";
import { useCallback, useState } from "react";

import { useResortScene } from "@/components/map/map-stage";
import { frameUrl, hasThumbnail } from "@/lib/cameras/frame";
import { formatElevation, defaultUnitSystem } from "@/lib/conditions/units";
import { useUnitSystem } from "@/lib/conditions/use-units";
import { cn } from "@/lib/utils";

import { CameraViewer, KindBadge } from "./camera-viewer";

const heading = "font-mono text-[11px] tracking-widest text-muted-foreground uppercase";

const KIND_ICON = {
  jpeg: ImageIcon,
  mjpeg: FilmIcon,
  hls: RadioIcon,
  youtube: PlayIcon,
  iframe: MonitorPlayIcon,
} satisfies Record<CameraKind, unknown>;

/** A still's current frame for the kinds that have one, over the kind's icon, which shows while it loads or if it fails. */
function Thumbnail({ camera, epoch }: { camera: Camera; epoch: number }) {
  const [broken, setBroken] = useState(false);
  const Icon = KIND_ICON[camera.kind];
  return (
    <span className="relative flex h-9 w-16 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-white/5">
      <Icon className="size-3.5 text-muted-foreground" aria-hidden />
      {hasThumbnail(camera.kind) && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- resort hosts are arbitrary and the frame changes every few minutes
        <img
          data-testid="camera-thumbnail"
          src={frameUrl(camera.url, epoch, camera.refreshSeconds)}
          alt=""
          loading="lazy"
          onError={() => setBroken(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : null}
    </span>
  );
}

/** The resort's webcams in the left rail, each with a thumbnail where it has a still and its kind. One opens at a time. */
export function CamerasPanel() {
  const { cameras } = useResortScene();
  const resort = cameras.slug ? getResort(cameras.slug) : undefined;
  const [system] = useUnitSystem(resort ? defaultUnitSystem(resort.country) : "imperial");
  const [openId, setOpenId] = useState<string | null>(null);
  const [epoch] = useState(() => Date.now());
  const close = useCallback(() => setOpenId(null), []);

  const list = cameras.data?.cameras ?? [];
  const open = list.find((c) => c.id === openId) ?? null;
  const webcamsUrl = cameras.data?.webcamsUrl ?? resort?.webcamsUrl;

  return (
    <section aria-label="Cameras" className="flex flex-col gap-1.5 p-1">
      <h2 className={heading}>
        Cameras{list.length > 0 ? <span className="hud-numeric"> {list.length}</span> : null}
      </h2>
      {cameras.loading ? (
        <p className="text-xs text-muted-foreground">Loading cameras…</p>
      ) : list.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {cameras.error ? "Cameras unavailable." : "No cameras catalogued yet."}
          {webcamsUrl ? (
            <>
              {" "}
              <a
                href={webcamsUrl}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline"
              >
                Resort webcams
                <ExternalLinkIcon className="size-3" aria-hidden />
              </a>
            </>
          ) : null}
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {list.map((camera) => {
            const selected = camera.id === openId;
            return (
              <li key={camera.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setOpenId(selected ? null : camera.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md border px-1.5 py-1 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    selected
                      ? "border-primary/40 bg-primary/10"
                      : "border-transparent hover:bg-white/5",
                  )}
                >
                  <Thumbnail camera={camera} epoch={epoch} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-xs font-medium">{camera.name}</span>
                    <span className="hud-numeric text-[10px] text-muted-foreground">
                      {formatElevation(camera.position[2], system)}
                    </span>
                  </span>
                  <KindBadge kind={camera.kind} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open && resort ? (
        <CameraViewer camera={open} timeZone={resort.timezone} system={system} onClose={close} />
      ) : null}
    </section>
  );
}
