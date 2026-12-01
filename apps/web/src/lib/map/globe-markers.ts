import type { Resort } from "@firstchair/resorts";
import type { ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";
import {
  Marker,
  type GeoJSONSource,
  type Map as MapLibreMap,
  type MapLayerMouseEvent,
} from "maplibre-gl";

import { HEADLINE_SLUG, resortPoints } from "./globe-points";

export const MARKER_SOURCE = "globe-resorts";
export const MARKER_LAYERS = {
  glow: "globe-resorts-glow",
  core: "globe-resorts-core",
  hit: "globe-resorts-hit",
} as const;

const GLOW_SCALE = 3.4;
const HIT_MIN_PX = 9;

export type MarkerHover = { slug: string; x: number; y: number };

export type GlobeMarkerHandlers = {
  onHover: (hover: MarkerHover | null) => void;
  onSelect: (slug: string) => void;
};

const hovered: ExpressionSpecification = ["boolean", ["feature-state", "hover"], false];
const radius: ExpressionSpecification = ["get", "radius"];

/** Opacity scaled by the markers' fade, so a hovered dot brightens at any fade level. */
function opacity(base: number, hover: number, fade: number): ExpressionSpecification {
  return ["*", fade, ["case", hovered, hover, base]];
}

/**
 * Every registry resort as a glowing point on the globe, sized by tier. Hover reports the resort under the pointer and
 * click selects it. Fades with `setOpacity` and stops taking pointer events once fully hidden.
 */
export class GlobeMarkers {
  private fade = 1;
  private hoveredSlug: string | null = null;
  private readonly headline: Marker | null;
  private readonly headlineInner: HTMLElement | null;
  private removed = false;

  constructor(
    private readonly map: MapLibreMap,
    private readonly resorts: readonly Resort[],
    private readonly handlers: GlobeMarkerHandlers,
    initialOpacity: number,
  ) {
    this.fade = initialOpacity;
    const headline = resorts.find((r) => r.slug === HEADLINE_SLUG);
    if (headline) {
      const { element, inner } = headlineElement(headline, () => handlers.onSelect(headline.slug));
      this.headline = new Marker({ element, anchor: "left", offset: [-9, 0] })
        .setLngLat(headline.center)
        .addTo(map);
      this.headlineInner = inner;
    } else {
      this.headline = null;
      this.headlineInner = null;
    }
    if (map.isStyleLoaded()) this.addLayers();
    else map.once("style.load", this.addLayers);
    map.on("mousemove", MARKER_LAYERS.hit, this.handleMove);
    map.on("mouseleave", MARKER_LAYERS.hit, this.handleLeave);
    map.on("click", MARKER_LAYERS.hit, this.handleClick);
    this.applyFade();
  }

  setOpacity(value: number) {
    const next = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
    if (next === this.fade) return;
    this.fade = next;
    this.applyFade();
  }

  destroy() {
    if (this.removed) return;
    this.removed = true;
    this.map.off("style.load", this.addLayers);
    this.map.off("mousemove", MARKER_LAYERS.hit, this.handleMove);
    this.map.off("mouseleave", MARKER_LAYERS.hit, this.handleLeave);
    this.map.off("click", MARKER_LAYERS.hit, this.handleClick);
    this.headline?.remove();
  }

  private addLayers = () => {
    if (this.removed || this.map.getSource(MARKER_SOURCE)) return;
    this.map.addSource(MARKER_SOURCE, {
      type: "geojson",
      data: resortPoints(this.resorts) as unknown as Parameters<GeoJSONSource["setData"]>[0],
      promoteId: "slug",
    });
    const noTransition = { duration: 0, delay: 0 };
    this.map.addLayer({
      id: MARKER_LAYERS.glow,
      type: "circle",
      source: MARKER_SOURCE,
      paint: {
        "circle-radius": ["*", radius, ["case", hovered, GLOW_SCALE * 1.4, GLOW_SCALE]],
        "circle-color": "#26b5ce",
        "circle-blur": 1,
        "circle-opacity": opacity(0.45, 0.8, this.fade),
        "circle-opacity-transition": noTransition,
        "circle-pitch-alignment": "map",
      },
    });
    this.map.addLayer({
      id: MARKER_LAYERS.core,
      type: "circle",
      source: MARKER_SOURCE,
      paint: {
        "circle-radius": ["case", hovered, ["*", radius, 1.4], radius],
        "circle-color": ["match", ["get", "tier"], "bonus", "#9bdbe6", "#eafcff"],
        "circle-stroke-color": "#26b5ce",
        "circle-stroke-width": 1,
        "circle-opacity": opacity(0.95, 1, this.fade),
        "circle-stroke-opacity": opacity(0.9, 1, this.fade),
        "circle-opacity-transition": noTransition,
        "circle-stroke-opacity-transition": noTransition,
        "circle-pitch-alignment": "map",
      },
    });
    this.map.addLayer({
      id: MARKER_LAYERS.hit,
      type: "circle",
      source: MARKER_SOURCE,
      paint: {
        "circle-radius": ["max", HIT_MIN_PX, ["*", radius, 2.4]],
        "circle-color": "#000000",
        "circle-opacity": 0,
        "circle-pitch-alignment": "map",
      },
    });
    this.applyFade();
  };

  private applyFade() {
    const map = this.map;
    const visible = this.fade > 0;
    if (map.getLayer(MARKER_LAYERS.glow)) {
      for (const id of Object.values(MARKER_LAYERS)) {
        map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
      }
      map.setPaintProperty(MARKER_LAYERS.glow, "circle-opacity", opacity(0.45, 0.8, this.fade));
      map.setPaintProperty(MARKER_LAYERS.core, "circle-opacity", opacity(0.95, 1, this.fade));
      map.setPaintProperty(MARKER_LAYERS.core, "circle-stroke-opacity", opacity(0.9, 1, this.fade));
    }
    if (this.headlineInner) {
      this.headlineInner.style.opacity = String(this.fade);
      this.headlineInner.style.pointerEvents = this.fade > 0.5 ? "auto" : "none";
    }
    if (!visible) this.setHovered(null);
  }

  private setHovered(slug: string | null) {
    if (slug === this.hoveredSlug) return;
    if (this.hoveredSlug && this.map.getSource(MARKER_SOURCE)) {
      this.map.setFeatureState({ source: MARKER_SOURCE, id: this.hoveredSlug }, { hover: false });
    }
    this.hoveredSlug = slug;
    if (slug) this.map.setFeatureState({ source: MARKER_SOURCE, id: slug }, { hover: true });
    this.map.getCanvas().style.cursor = slug ? "pointer" : "";
    if (!slug) this.handlers.onHover(null);
  }

  private handleMove = (e: MapLayerMouseEvent) => {
    const slug = e.features?.[0]?.properties?.slug;
    if (typeof slug !== "string" || this.fade === 0) return;
    this.setHovered(slug);
    this.handlers.onHover({ slug, x: e.point.x, y: e.point.y });
  };

  private handleLeave = () => this.setHovered(null);

  private handleClick = (e: MapLayerMouseEvent) => {
    const slug = e.features?.[0]?.properties?.slug;
    if (typeof slug !== "string" || this.fade < 0.5) return;
    this.setHovered(null);
    this.handlers.onSelect(slug);
  };
}

/**
 * A pulsing ring and name tag for the headline resort. MapLibre owns the outer element's opacity (it dims markers on
 * the far side of the globe), so the fade goes on the inner one.
 */
function headlineElement(resort: Resort, onSelect: () => void) {
  const element = document.createElement("div");
  element.className = "globe-headline";
  const inner = document.createElement("button");
  inner.type = "button";
  inner.tabIndex = -1;
  inner.setAttribute("aria-hidden", "true");
  inner.className =
    "group flex items-center gap-2 text-left outline-none transition-opacity duration-150";
  inner.innerHTML = `
    <span class="relative flex size-[18px] items-center justify-center">
      <span class="absolute inset-0 rounded-full border border-primary/70 motion-safe:animate-ping"></span>
      <span class="size-2 rounded-full bg-primary shadow-[0_0_12px_2px_#26b5ce]"></span>
    </span>
    <span class="hud-glass hud-numeric rounded px-1.5 py-0.5 text-[10px] tracking-widest text-foreground uppercase group-hover:text-primary"></span>`;
  inner.querySelector(".hud-glass")!.textContent = resort.name;
  inner.addEventListener("click", (e) => {
    e.stopPropagation();
    onSelect();
  });
  element.append(inner);
  return { element, inner };
}
