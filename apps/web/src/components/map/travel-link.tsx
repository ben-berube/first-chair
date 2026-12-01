"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

import { useTravel } from "@/components/map/travel-provider";
import { resortHref } from "@/lib/resorts";

type Destination = "globe" | { resort: string };

/**
 * A link that flies the map there on a plain click and opens the page when the camera lands. Modified clicks (new tab,
 * new window) and no-JS still follow the href.
 */
export function TravelLink({
  to,
  ...props
}: Omit<ComponentProps<typeof Link>, "href" | "onClick"> & { to: Destination }) {
  const travel = useTravel();
  return (
    <Link
      {...props}
      href={to === "globe" ? "/" : resortHref(to.resort)}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        if (to === "globe") travel.goToGlobe();
        else travel.goToResort(to.resort);
      }}
    />
  );
}
