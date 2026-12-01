"use client";

import { getResort, type Resort } from "@firstchair/resorts";
import { useParams } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";

import { MountainMap, type MountainMapHandle } from "@/components/map/mountain-map";
import { geoLoader, type GeoLayerData } from "@/lib/map/resort-geo";
import { sunPosition, type SunPosition } from "@/lib/map/sun";

const MountainMapContext = createContext<RefObject<MountainMapHandle | null> | null>(null);

/** The live map's handle, for anything on a resort page that needs to drive the camera (Jarvis, cams, panels). */
export function useMountainMap(): RefObject<MountainMapHandle | null> {
  const ctx = useContext(MountainMapContext);
  if (!ctx) throw new Error("useMountainMap must be used inside ResortMapStage");
  return ctx;
}

const SUN_REFRESH_MS = 5 * 60_000;

/** The panels rail: `left-3` plus `w-64`, or `lg:w-80`, plus a gutter. Keep in sync with the page's aside. */
const LG_QUERY = "(min-width: 1024px)";
const RAIL_PX = { base: 12 + 256 + 12, lg: 12 + 320 + 12 };

function subscribeLg(onChange: () => void) {
  const mq = window.matchMedia(LG_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function useRailWidth(): number {
  const lg = useSyncExternalStore(
    subscribeLg,
    () => window.matchMedia(LG_QUERY).matches,
    () => true,
  );
  return lg ? RAIL_PX.lg : RAIL_PX.base;
}

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** The sun as it stands over the resort right now, i.e. at the resort's local time. */
function useResortSun(resort: Resort | undefined): SunPosition {
  const now = useNow(SUN_REFRESH_MS);
  const [lng, lat] = resort?.center ?? [0, 0];
  return useMemo(() => sunPosition(now, lat, lng), [now, lat, lng]);
}

type Area = GeoLayerData<"area">;

function useResortOutline(slug: string | undefined): Area | null {
  const [loaded, setLoaded] = useState<{ slug: string; area: Area | null } | null>(null);
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    void geoLoader()
      .file(slug, "area")
      .then((area) => {
        if (!cancelled) setLoaded({ slug, area });
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);
  return slug && loaded?.slug === slug ? loaded.area : null;
}

/**
 * Keeps one map alive across /r/[slug] navigations, so switching resorts flies the camera instead of rebuilding the
 * WebGL context. The page renders its HUD on top.
 */
export function ResortMapStage({ children }: { children: ReactNode }) {
  const params = useParams<{ slug?: string }>();
  const resort = params.slug ? getResort(params.slug) : undefined;
  const sun = useResortSun(resort);
  const outline = useResortOutline(resort?.slug);
  const handleRef = useRef<MountainMapHandle>(null);
  const railWidth = useRailWidth();

  if (!resort) return children;

  return (
    <MountainMapContext value={handleRef}>
      <div className="relative h-dvh min-h-[600px] overflow-hidden">
        <main
          aria-label={`${resort.name} map`}
          className="absolute inset-0 [--map-inset-bottom:5.25rem] [--map-inset-right:0.5rem]"
        >
          <MountainMap
            ref={handleRef}
            label={`${resort.name} in 3D`}
            pose={resort.camera}
            sun={sun}
            outline={outline}
            padding={{ left: railWidth }}
            controlsClassName="bottom-36"
          />
        </main>
        {children}
      </div>
    </MountainMapContext>
  );
}
