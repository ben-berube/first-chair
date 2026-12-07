"use client";

import type { Camera } from "@firstchair/adapters";
import { useEffect, useMemo, useState } from "react";

import { ARCHIVE_INTERVAL_MINUTES, type ArchiveFrame, type CameraFramesResponse } from "./archive";

export const cameraFramesUrl = (cameraId: string, from: number, to?: number) => {
  const query = new URLSearchParams({ from: new Date(from).toISOString() });
  if (to !== undefined) query.set("to", new Date(to).toISOString());
  return `/api/cameras/${encodeURIComponent(cameraId)}/frames?${query}`;
};

const REFRESH_MS = ARCHIVE_INTERVAL_MINUTES * 60_000;

export type CameraArchive = {
  /** Oldest first. */
  frames: readonly ArchiveFrame[];
  /** `frames`' capture times, epoch milliseconds, for searching. */
  times: readonly number[];
  /** When the list was fetched; the viewer's own scrub ends here. Null until it arrives. */
  loadedAt: number | null;
  error: boolean;
};

type Loaded = { cameraId: string; frames: ArchiveFrame[]; loadedAt: number; error: boolean };

const NONE: CameraArchive = { frames: [], times: [], loadedAt: null, error: false };

/**
 * The camera's archived frames since `from`, refetched as the archive grows. Nothing is fetched for a camera that is
 * not on the archive allowlist.
 */
export function useCameraArchive(camera: Camera, from: number): CameraArchive {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const archived = camera.archive === true;

  useEffect(() => {
    if (!archived) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      fetch(cameraFramesUrl(camera.id, from), { signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error(`frames ${res.status}`);
          return (await res.json()) as CameraFramesResponse;
        })
        .then(
          (data) =>
            setLoaded({
              cameraId: camera.id,
              frames: data.frames,
              loadedAt: Date.now(),
              error: false,
            }),
          () => {
            if (controller.signal.aborted) return;
            setLoaded((prev) =>
              prev?.cameraId === camera.id
                ? { ...prev, error: true }
                : { cameraId: camera.id, frames: [], loadedAt: Date.now(), error: true },
            );
          },
        )
        .finally(() => {
          if (!controller.signal.aborted) timer = setTimeout(load, REFRESH_MS);
        });
    };
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [archived, camera.id, from]);

  const current = archived && loaded?.cameraId === camera.id ? loaded : null;
  const times = useMemo(
    () => current?.frames.map((f) => Date.parse(f.at)) ?? [],
    [current?.frames],
  );
  if (!current) return NONE;
  return { frames: current.frames, times, loadedAt: current.loadedAt, error: current.error };
}
