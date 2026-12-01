"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";

import { resortHref } from "@/lib/resorts";

export type Travel = {
  /** Flies to a resort and opens its page when the camera lands. */
  goToResort(slug: string): void;
  /** Flies back out to the globe and opens the landing page when it settles. */
  goToGlobe(): void;
};

const TravelRegistry = createContext<RefObject<Travel | null> | null>(null);

/** Holds the live map's moves, so the palette, cards, and (later) Jarvis's `fly_to` can drive it from anywhere. */
export function TravelProvider({ children }: { children: ReactNode }) {
  const ref = useRef<Travel | null>(null);
  return <TravelRegistry value={ref}>{children}</TravelRegistry>;
}

/** Moves between views: through the live map when one is mounted, plain navigation otherwise. */
export function useTravel(): Travel {
  const ref = useContext(TravelRegistry);
  const router = useRouter();
  return useMemo(
    () => ({
      goToResort: (slug) => {
        if (ref?.current) ref.current.goToResort(slug);
        else router.push(resortHref(slug));
      },
      goToGlobe: () => {
        if (ref?.current) ref.current.goToGlobe();
        else router.push("/");
      },
    }),
    [ref, router],
  );
}

/** Lets the map stage take over moves while it is mounted. */
export function useProvideTravel(travel: Travel) {
  const ref = useContext(TravelRegistry);
  useEffect(() => {
    if (!ref) return;
    ref.current = travel;
    return () => {
      if (ref.current === travel) ref.current = null;
    };
  }, [ref, travel]);
}
