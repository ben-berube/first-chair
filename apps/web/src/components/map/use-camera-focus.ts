"use client";

import type { Camera } from "@firstchair/adapters";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";

import type { MountainMapHandle } from "@/components/map/mountain-map";
import {
  cameraFocusPose,
  canLookThrough,
  CLUSTER_MAX_ZOOM,
  DEFAULT_FRAME_ASPECT,
} from "@/lib/map/camera-geometry";
import type { CameraPose } from "@/lib/map/pose";

export type LookingThrough = { id: string; arrived: boolean };

export type CameraFocus = {
  /** The camera whose viewer is open. */
  openId: string | null;
  /** The camera the map is looking through, and whether the swing into it has landed. */
  lookingThrough: LookingThrough | null;
  /** Opens a camera's viewer; `fly` also brings its billboard into view, e.g. from the Cameras panel. */
  open(id: string, opts?: { fly?: boolean }): void;
  /** Closes the viewer and puts the map back where it was before a camera moved it. */
  close(): void;
  lookThrough(id: string): void;
  /** Leaves the camera's view for the map as it was, keeping the viewer open. */
  exitLookThrough(): void;
  /** Records a camera's frame shape once its picture loads, so looking through it frames the same view. */
  setAspect(id: string, aspect: number): void;
  /** Zooms in on a folded billboard until its cameras stand apart. */
  expand(id: string): void;
  /** Opens a camera, looking through it when it has a bearing. False for a camera the resort doesn't have. */
  show(id: string): boolean;
};

const FOCUS_FLY_MS = 1400;
/** Zoom past the clustering threshold by this much, so the cameras of a folded billboard land clear of each other. */
const EXPAND_MARGIN = 0.4;

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The open webcam and the map moves it makes: flying to its billboard, looking through it, and back. The pose before
 * the first such move is kept, so closing returns there however many cameras were visited in between. Resets when
 * `resortKey` changes.
 */
export function useCameraFocus(
  handleRef: RefObject<MountainMapHandle | null>,
  cameras: readonly Camera[],
  resortKey: string,
): CameraFocus {
  const [openId, setOpenId] = useState<string | null>(null);
  const [looking, setLooking] = useState<LookingThrough | null>(null);
  const [shownKey, setShownKey] = useState(resortKey);
  if (shownKey !== resortKey) {
    setShownKey(resortKey);
    setOpenId(null);
    setLooking(null);
  }
  const lookRef = useRef<LookingThrough | null>(null);
  const saved = useRef<CameraPose | null>(null);
  const aspects = useRef(new Map<string, number>());
  const camerasRef = useRef(cameras);
  useEffect(() => {
    camerasRef.current = cameras;
  });

  useEffect(
    () => () => {
      lookRef.current = null;
      saved.current = null;
      handleRef.current?.endLookThrough();
    },
    [resortKey, handleRef],
  );

  const actions = useMemo(() => {
    const find = (id: string) => camerasRef.current.find((c) => c.id === id);
    const fly = (pose: CameraPose) =>
      handleRef.current?.flyTo(
        pose,
        prefersReducedMotion() ? { animate: false } : { duration: FOCUS_FLY_MS },
      );
    const remember = () => {
      saved.current ??= handleRef.current?.getPose() ?? null;
    };
    const restore = () => {
      const pose = saved.current;
      saved.current = null;
      if (pose) fly(pose);
    };
    const setLook = (next: LookingThrough | null) => {
      lookRef.current = next;
      setLooking(next);
    };
    const endLook = () => {
      if (!lookRef.current) return false;
      handleRef.current?.endLookThrough();
      setLook(null);
      return true;
    };

    const open = (id: string, { fly: flyThere = false }: { fly?: boolean } = {}) => {
      const camera = find(id);
      if (!camera) return;
      if (endLook() && !flyThere) restore();
      if (flyThere) {
        remember();
        fly(cameraFocusPose(camera, handleRef.current?.getPose() ?? null));
      }
      setOpenId(id);
    };
    const lookThrough = (id: string) => {
      const camera = find(id);
      const handle = handleRef.current;
      if (!camera || !handle || !canLookThrough(camera)) return;
      remember();
      const look = { id, arrived: false };
      setLook(look);
      setOpenId(id);
      void handle
        .lookThrough(camera, aspects.current.get(id) ?? DEFAULT_FRAME_ASPECT)
        .then((arrived) => {
          if (arrived && lookRef.current === look) setLook({ id, arrived: true });
        });
    };
    return {
      open,
      lookThrough,
      close: () => {
        endLook();
        restore();
        setOpenId(null);
      },
      exitLookThrough: () => {
        if (endLook()) restore();
      },
      setAspect: (id: string, aspect: number) => {
        if (Number.isFinite(aspect) && aspect > 0) aspects.current.set(id, aspect);
      },
      expand: (id: string) => {
        const camera = find(id);
        const pose = handleRef.current?.getPose();
        if (!camera || !pose) return;
        fly({
          ...pose,
          center: [camera.position[0], camera.position[1]],
          zoom: Math.max(CLUSTER_MAX_ZOOM + EXPAND_MARGIN, pose.zoom + 1),
        });
      },
      show: (id: string) => {
        const camera = find(id);
        if (!camera) return false;
        if (canLookThrough(camera)) lookThrough(id);
        else open(id, { fly: true });
        return true;
      },
    };
  }, [handleRef]);

  return useMemo(
    () => ({ openId, lookingThrough: looking, ...actions }),
    [openId, looking, actions],
  );
}
