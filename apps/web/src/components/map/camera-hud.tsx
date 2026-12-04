"use client";

import type { Camera } from "@firstchair/adapters";
import type { Resort } from "@firstchair/resorts";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";

import type { HoverStore } from "@/components/map/feature-tooltip";
import type { MountainMapHandle } from "@/components/map/mountain-map";
import type { CameraFocus } from "@/components/map/use-camera-focus";
import { CAMERA_KIND_TITLE, formatFrameTime } from "@/lib/cameras/frame";
import type { FrameState } from "@/lib/cameras/frame-refresher";
import { defaultUnitSystem } from "@/lib/conditions/units";
import { useUnitSystem } from "@/lib/conditions/use-units";
import type { CameraMarker } from "@/lib/map/camera-billboards";
import {
  anchorPanel,
  cameraFov,
  canLookThrough,
  comparisonFrame,
  DEFAULT_FRAME_ASPECT,
  type Rect,
} from "@/lib/map/camera-geometry";
import type { CameraHover } from "@/lib/map/feature-overlay";
import { cn } from "@/lib/utils";

import { CameraViewer, type ViewerPlacement } from "./camera-viewer";

/** The page's header and timeline cover the map's top and bottom; an anchored viewer stays clear of them. */
const HUD_INSET = { top: 80, bottom: 96, side: 12 } as const;
const TOOLTIP_GAP_PX = 8;

/** A billboard's place in the HUD, without its screen position, which moves every frame and is applied directly. */
type Slot = { camera: Camera; members: Camera[]; frame: FrameState | null };

const slotKey = (markers: readonly CameraMarker[]) =>
  markers
    .map(
      (m) =>
        `${m.camera.id}:${m.members.map((c) => c.id).join("+")}:${m.frame?.at ?? ""}:${m.frame?.failed ?? ""}`,
    )
    .join("|");

const noHover = () => null;

function frameNote(camera: Camera, frame: FrameState | null, timeZone: string): string {
  if (camera.kind !== "jpeg") return CAMERA_KIND_TITLE[camera.kind];
  if (frame?.at != null) {
    return `${frame.failed ? "Couldn't refresh · " : ""}Last frame ${formatFrameTime(frame.at, timeZone)}`;
  }
  return frame?.failed ? "Frame unavailable" : "Loading frame…";
}

function markerLabel({ camera, members }: Slot): string {
  if (members.length === 0) return `${camera.name} camera on the map`;
  const more = members.length === 1 ? "1 more camera" : `${members.length} more cameras`;
  return `${camera.name} and ${more} on the map, zoom in`;
}

/**
 * The HTML over the camera billboards: a focusable button on each, so Tab walks the cameras and Enter opens one; a
 * tooltip with the camera's name and frame time while it is hovered or focused; and the open camera's viewer, beside
 * its billboard or, while the map looks through it, laid over the map.
 */
export function CameraHud({
  handleRef,
  resort,
  cameras,
  focus,
  hover,
}: {
  handleRef: RefObject<MountainMapHandle | null>;
  resort: Resort;
  cameras: readonly Camera[];
  focus: CameraFocus;
  hover: HoverStore<CameraHover>;
}) {
  const [system] = useUnitSystem(defaultUnitSystem(resort.country));
  const timeZone = resort.timezone;
  const [slots, setSlots] = useState<Slot[]>([]);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [aspects, setAspects] = useState<ReadonlyMap<string, number>>(new Map());
  const [, setViewportVersion] = useState(0);
  const boxes = useRef(new Map<string, Rect>());
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const tooltipRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const keyRef = useRef("");
  const hovered = useSyncExternalStore(hover.subscribe, hover.get, noHover);

  const { openId, lookingThrough } = focus;
  const tooltipId = hovered?.marker.camera.id ?? focusedId;
  const open = cameras.find((c) => c.id === openId) ?? null;
  const anchored = open !== null && slots.some((s) => s.camera.id === open.id);

  const place = useCallback(() => {
    const geometry = handleRef.current?.getViewGeometry();
    for (const [id, button] of buttons.current) {
      const box = boxes.current.get(id);
      if (!box) continue;
      button.style.transform = `translate(${box.left}px, ${box.top}px)`;
      button.style.width = `${box.width}px`;
      button.style.height = `${box.height}px`;
    }
    const tooltip = tooltipRef.current;
    const tipBox = tooltip?.dataset.cameraId ? boxes.current.get(tooltip.dataset.cameraId) : null;
    if (tooltip && tipBox) {
      tooltip.style.transform = `translate(${tipBox.left + tipBox.width / 2}px, ${tipBox.top - TOOLTIP_GAP_PX}px) translate(-50%, -100%)`;
    }
    const panel = panelRef.current;
    const frame = panel?.querySelector<HTMLElement>("[data-testid=camera-frame]");
    if (frame && open && geometry && panel?.dataset.placement === "overlay") {
      const rect = comparisonFrame({
        viewport: geometry,
        padding: geometry.padding,
        mapVerticalFovDeg: geometry.verticalFov,
        cameraFovDeg: cameraFov(open),
        aspect: aspects.get(open.id) ?? DEFAULT_FRAME_ASPECT,
      });
      // The lens usually sees wider than the map, so the frame overhangs the viewport; keep it off the rail and timeline.
      const clipLeft = Math.max(0, geometry.padding.left - rect.left);
      const clipRight = Math.max(0, rect.left + rect.width - geometry.width);
      const clipTop = Math.max(0, -rect.top);
      const clipBottom = Math.max(0, rect.top + rect.height - (geometry.height - HUD_INSET.bottom));
      Object.assign(frame.style, {
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        clipPath: `inset(${clipTop}px ${clipRight}px ${clipBottom}px ${clipLeft}px)`,
      });
    } else if (frame) {
      Object.assign(frame.style, { left: "", top: "", width: "", height: "", clipPath: "" });
    }
    const panelBox =
      panel?.dataset.placement === "anchored" && openId ? boxes.current.get(openId) : null;
    if (panel && !panelBox) panel.style.transform = "";
    if (panel && panelBox && geometry) {
      const { left, top } = anchorPanel({
        anchor: {
          left: panelBox.left,
          top: panelBox.top,
          right: panelBox.left + panelBox.width,
          bottom: panelBox.top + panelBox.height,
        },
        size: { width: panel.offsetWidth, height: panel.offsetHeight },
        bounds: {
          left: geometry.padding.left + HUD_INSET.side,
          top: HUD_INSET.top,
          right: geometry.width - HUD_INSET.side,
          bottom: geometry.height - HUD_INSET.bottom,
        },
      });
      panel.style.transform = `translate(${left}px, ${top}px)`;
    }
  }, [handleRef, openId, open, aspects]);

  useEffect(() => {
    const handle = handleRef.current;
    if (!handle) return;
    return handle.trackCameras((markers) => {
      boxes.current = new Map(markers.map((m) => [m.camera.id, m.box]));
      const key = slotKey(markers);
      if (key !== keyRef.current) {
        keyRef.current = key;
        setSlots(markers.map(({ camera, members, frame }) => ({ camera, members, frame })));
      }
      place();
    });
  }, [handleRef, place]);

  useLayoutEffect(place);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const observer = new ResizeObserver(() => place());
    observer.observe(panel);
    return () => observer.disconnect();
  }, [open, place]);

  useEffect(() => {
    const onResize = () => setViewportVersion((v) => v + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Closing hands focus back to the camera's billboard, where the keyboard left off.
  const lastOpen = useRef<string | null>(null);
  useEffect(() => {
    const closed = lastOpen.current;
    lastOpen.current = openId;
    if (!closed || openId) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    buttons.current.get(closed)?.focus({ preventScroll: true });
  }, [openId]);

  const onAspect = useCallback(
    (aspect: number) => {
      if (!openId) return;
      focus.setAspect(openId, aspect);
      setAspects((prev) =>
        prev.get(openId) === aspect ? prev : new Map(prev).set(openId, aspect),
      );
    },
    [focus, openId],
  );

  const placement: ViewerPlacement =
    open && lookingThrough?.id === open.id
      ? { kind: "overlay", arrived: lookingThrough.arrived }
      : { kind: anchored ? "anchored" : "docked" };

  const tooltipSlot = slots.find((s) => s.camera.id === tooltipId) ?? null;

  return (
    <>
      <div aria-label="Cameras on the map" role="group" className="contents">
        {slots.map((slot) => {
          const { camera, members, frame } = slot;
          const isOpen = camera.id === openId;
          return (
            <button
              key={camera.id}
              ref={(el) => {
                if (el) buttons.current.set(camera.id, el);
                else buttons.current.delete(camera.id);
              }}
              type="button"
              aria-label={markerLabel(slot)}
              aria-haspopup={members.length === 0 ? "dialog" : undefined}
              aria-expanded={members.length === 0 ? isOpen : undefined}
              data-testid="camera-billboard"
              data-camera-id={camera.id}
              data-members={members.length}
              data-frame-at={frame?.at ?? ""}
              data-frame-failed={frame?.failed ?? false}
              onClick={() => {
                if (members.length > 0) focus.expand(camera.id);
                else if (isOpen) focus.close();
                else focus.open(camera.id);
              }}
              onFocus={() => setFocusedId(camera.id)}
              onBlur={() => setFocusedId((id) => (id === camera.id ? null : id))}
              className={cn(
                "pointer-events-none absolute top-0 left-0 rounded-[18%/32%] outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-black/60",
                isOpen && "ring-2 ring-primary/80",
              )}
            />
          );
        })}
      </div>
      {tooltipSlot ? (
        <div
          ref={tooltipRef}
          role="tooltip"
          data-camera-id={tooltipSlot.camera.id}
          data-testid="camera-tooltip"
          className="hud-glass pointer-events-none absolute top-0 left-0 z-10 max-w-64 rounded-md px-3 py-2 text-xs whitespace-nowrap shadow-lg"
        >
          <p className="font-semibold text-foreground">{tooltipSlot.camera.name}</p>
          <p className="hud-numeric mt-0.5 text-muted-foreground">
            {frameNote(tooltipSlot.camera, tooltipSlot.frame, timeZone)}
          </p>
          {tooltipSlot.members.length > 0 ? (
            <p className="mt-0.5 text-muted-foreground">
              +{tooltipSlot.members.length} more here · click to zoom in
            </p>
          ) : null}
        </div>
      ) : null}
      {open ? (
        <CameraViewer
          camera={open}
          timeZone={timeZone}
          system={system}
          onClose={focus.close}
          placement={placement}
          panelRef={panelRef}
          onLookThrough={canLookThrough(open) ? () => focus.lookThrough(open.id) : undefined}
          onExitLookThrough={focus.exitLookThrough}
          onAspect={onAspect}
        />
      ) : null}
    </>
  );
}
