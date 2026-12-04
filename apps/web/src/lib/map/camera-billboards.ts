import type { Layer, PickingInfo } from "@deck.gl/core";
import type { Texture } from "@luma.gl/core";
import { IconLayer, PathLayer, SolidPolygonLayer, TextLayer } from "@deck.gl/layers";
import type { Camera } from "@firstchair/adapters";
import type { Map as MapLibreMap } from "maplibre-gl";

import { proxiedFrameUrl, refreshDelayMs } from "@/lib/cameras/frame";
import { FrameRefresher, type FrameState } from "@/lib/cameras/frame-refresher";
import { CARD, CARD_SHARE, ThumbnailAtlas } from "@/lib/cameras/thumbnail-atlas";

import {
  billboardHeightPx,
  cameraFov,
  clusterPoints,
  destination,
  WEDGE_LENGTH_M,
  type Rect,
} from "./camera-geometry";
import type { ElevationSampler, Vec3 } from "./drape";

/** The cameras the map draws, and which one is open or being looked through. */
export type CameraScene = {
  cameras: readonly Camera[];
  hidden: boolean;
  openId: string | null;
  /** The camera the map is looking through; its own billboard and wedge would stand in front of the lens. */
  lookingThroughId: string | null;
};

/** A billboard as it stands on screen, for the HTML over it: focus targets, the tooltip, and the viewer's anchor. */
export type CameraMarker = {
  camera: Camera;
  /** Cameras folded into this billboard because their cards would overlap at this zoom. */
  members: Camera[];
  /** The card, without its tail, in map container pixels. */
  box: Rect;
  frame: FrameState | null;
};

export const CAMERA_LAYER_IDS = {
  wedgeFill: "camera-wedge-fill",
  wedgeEdge: "camera-wedge-edge",
  icons: "camera-billboards",
  counts: "camera-cluster-counts",
} as const;

const WEDGE_RINGS = 9;
const WEDGE_SEGMENTS = 12;
const WEDGE_CLEARANCE_M = 4;
const WEDGE_ALPHA = 110;
const WEDGE_COLOR = [38, 181, 206] as const;
/** A billboard stands this high above the ground, so its tail clears the snow tint and the runs. */
const BILLBOARD_CLEARANCE_M = 2;
/** Cameras other than the open one recede a little while it is open. */
const DIMMED_ALPHA = 150;
const ON_TOP = { depthCompare: "always", depthWriteEnabled: false } as const;
const NO_DEPTH_WRITE = { depthWriteEnabled: false } as const;

type WedgeTriangle = { polygon: Vec3[]; ring: number };
export type Wedge = { triangles: WedgeTriangle[]; edge: Vec3[] };
type Placed = { camera: Camera; position: Vec3; wedge: Wedge };
type Billboard = { camera: Camera; members: Camera[]; position: Vec3 };

const NO_WEDGE: Wedge = { triangles: [], edge: [] };

const groundAt = (sample: ElevationSampler, lng: number, lat: number) => sample(lng, lat) ?? 0;

/**
 * A camera's bearing and field of view as a fan on the drawn terrain, out to WEDGE_LENGTH_M: triangles that fade with
 * distance, and the outline around them. Cameras with no bearing get none.
 */
export function wedgeMesh(camera: Camera, sample: ElevationSampler): Wedge {
  const bearing = camera.bearing;
  if (bearing === undefined) return NO_WEDGE;
  const [lng, lat] = camera.position;
  const fov = Math.min(cameraFov(camera), 170);
  const apex: Vec3 = [lng, lat, groundAt(sample, lng, lat) + WEDGE_CLEARANCE_M];
  const grid: Vec3[][] = [Array.from({ length: WEDGE_SEGMENTS + 1 }, () => apex)];
  for (let ring = 1; ring <= WEDGE_RINGS; ring++) {
    const row: Vec3[] = [];
    for (let seg = 0; seg <= WEDGE_SEGMENTS; seg++) {
      const angle = bearing - fov / 2 + (fov * seg) / WEDGE_SEGMENTS;
      const [x, y] = destination(lng, lat, angle, (WEDGE_LENGTH_M * ring) / WEDGE_RINGS);
      row.push([x, y, groundAt(sample, x, y) + WEDGE_CLEARANCE_M]);
    }
    grid.push(row);
  }
  const triangles: WedgeTriangle[] = [];
  for (let ring = 0; ring < WEDGE_RINGS; ring++) {
    for (let seg = 0; seg < WEDGE_SEGMENTS; seg++) {
      const a = grid[ring]![seg]!;
      const b = grid[ring + 1]![seg]!;
      const c = grid[ring + 1]![seg + 1]!;
      triangles.push({ polygon: [a, b, c], ring });
      if (ring > 0) triangles.push({ polygon: [a, c, grid[ring]![seg + 1]!], ring });
    }
  }
  const left = grid.map((row) => row[0]!);
  const right = grid.map((row) => row[WEDGE_SEGMENTS]!).reverse();
  const arc = grid[WEDGE_RINGS]!.slice(1, -1);
  return { triangles, edge: [...left, ...arc, ...right] };
}

/**
 * Webcam billboards for deck.gl: each camera's card stands on its spot, showing its latest still (refreshed through
 * the frame proxy on the camera's interval) or a camera glyph, over a wedge on the ground for its bearing and field of
 * view. Cards that would overlap below CLUSTER_MAX_ZOOM fold into one with a count. After every frame that moved a
 * card, reports where each card stands on screen.
 */
export class CameraBillboards {
  private scene: CameraScene | null = null;
  private atlas: ThumbnailAtlas | null = null;
  private readonly refresher: FrameRefresher<ImageBitmap>;
  private placed: Placed[] = [];
  private billboards: Billboard[] = [];
  private clustered: Billboard[] = [];
  private wedges: { fill: WedgeTriangle[]; edges: Vec3[][] } = { fill: [], edges: [] };
  private heightPx = 0;
  private clusterKey = "";
  private markers: CameraMarker[] = [];
  private markerKey = "";
  private removed = false;

  constructor(
    private readonly map: MapLibreMap,
    private readonly handlers: {
      /** The billboards need redrawing: a new frame, a new layout, or a new scene. */
      onChange: () => void;
      onMarkers: (markers: CameraMarker[]) => void;
      visible: () => boolean;
    },
  ) {
    this.refresher = new FrameRefresher<ImageBitmap>({
      fetch: (url, init) => fetch(url, { ...init, credentials: "omit" }),
      decode: (blob) => createImageBitmap(blob, { resizeHeight: CARD.height * 2 }),
      draw: (id, frame) => this.atlas?.drawFrame(id, frame),
      onChange: () => {
        this.handlers.onChange();
        this.emitMarkers();
      },
    });
    map.on("render", this.relayout);
  }

  setScene(next: CameraScene | null) {
    const prev = this.scene;
    this.scene = next;
    const cameras = next?.cameras ?? [];
    if (cameras !== prev?.cameras) {
      this.refresher.setTargets([]);
      this.atlas = cameras.length > 0 ? new ThumbnailAtlas(cameras) : null;
      this.placed = [];
    }
    const refreshing = next && !next.hidden ? cameras.filter((c) => c.kind === "jpeg") : [];
    this.refresher.setTargets(
      refreshing.map((camera) => ({
        id: camera.id,
        url: (now) => proxiedFrameUrl(camera, now),
        intervalMs: refreshDelayMs(camera.refreshSeconds),
      })),
    );
    this.clusterKey = "";
    this.relayout();
    this.handlers.onChange();
  }

  /** Stands every billboard and wedge on the terrain as it is drawn now. */
  place(sample: ElevationSampler) {
    this.placed = (this.scene?.cameras ?? []).map((camera) => {
      const [lng, lat] = camera.position;
      return {
        camera,
        position: [lng, lat, groundAt(sample, lng, lat) + BILLBOARD_CLEARANCE_M],
        wedge: wedgeMesh(camera, sample),
      };
    });
    this.clusterKey = "";
    this.relayout();
  }

  hasCameras(): boolean {
    return (this.scene?.cameras.length ?? 0) > 0;
  }

  /** The billboard under a deck.gl pick, as its marker, or null. */
  pick(info: PickingInfo): CameraMarker | null {
    if (info.layer?.id !== CAMERA_LAYER_IDS.icons) return null;
    const id = (info.object as Billboard | undefined)?.camera.id;
    return this.markers.find((m) => m.camera.id === id) ?? null;
  }

  /** Requests and timers the thumbnail refresh holds, for checking nothing piles up. */
  pendingRefreshes() {
    return this.refresher.pending();
  }

  layers(opacity: number): Layer[] {
    const scene = this.scene;
    const atlas = this.atlas;
    if (!scene || scene.hidden || !atlas || this.billboards.length === 0) return [];
    const { openId } = scene;
    const heightPx = this.heightPx;
    const tailPx = heightPx * (CARD.tail / CARD.height);
    const widthPx = heightPx * (CARD.width / CARD.height);
    return [
      new SolidPolygonLayer<WedgeTriangle>({
        id: CAMERA_LAYER_IDS.wedgeFill,
        opacity,
        data: this.wedges.fill,
        getPolygon: (d) => d.polygon,
        getFillColor: (d) => [
          ...WEDGE_COLOR,
          Math.round(WEDGE_ALPHA * (1 - (d.ring + 0.5) / WEDGE_RINGS)),
        ],
        _full3d: true,
        parameters: NO_DEPTH_WRITE,
      }),
      new PathLayer<Vec3[]>({
        id: CAMERA_LAYER_IDS.wedgeEdge,
        opacity,
        data: this.wedges.edges,
        getPath: (d) => d,
        getColor: [...WEDGE_COLOR, 200],
        getWidth: 1.5,
        widthUnits: "pixels",
        jointRounded: true,
        parameters: NO_DEPTH_WRITE,
      }),
      new IconLayer<Billboard>({
        id: CAMERA_LAYER_IDS.icons,
        opacity,
        data: this.billboards,
        // deck.gl's image props take texture props too (createTexture), though IconLayer's type only names
        // string | Texture; a new object per version makes it replace the texture and free the old one.
        iconAtlas: atlas.current() as unknown as Texture,
        iconMapping: atlas.mapping,
        getIcon: (d) => d.camera.id,
        getPosition: (d) => d.position,
        getSize: heightPx / CARD_SHARE,
        sizeUnits: "pixels",
        getColor: (d) => [255, 255, 255, openId && d.camera.id !== openId ? DIMMED_ALPHA : 255],
        billboard: true,
        pickable: true,
        parameters: ON_TOP,
        updateTriggers: { getColor: openId },
      }),
      new TextLayer<Billboard>({
        id: CAMERA_LAYER_IDS.counts,
        opacity,
        data: this.clustered,
        getText: (d) => `+${d.members.length}`,
        getPosition: (d) => d.position,
        getPixelOffset: [widthPx / 2 - 2, -(tailPx + heightPx) + 2],
        getSize: 12,
        getColor: [11, 13, 18, 255],
        fontFamily: "ui-sans-serif, system-ui, sans-serif",
        fontWeight: 700,
        background: true,
        getBackgroundColor: [...WEDGE_COLOR, 255],
        backgroundPadding: [5, 2],
        parameters: ON_TOP,
        updateTriggers: { getPixelOffset: heightPx },
      }),
    ];
  }

  destroy() {
    if (this.removed) return;
    this.removed = true;
    this.map.off("render", this.relayout);
    this.refresher.stop();
  }

  /** Re-clusters for the camera as it is; asks for a redraw only when the clusters or the card size changed. */
  private relayout = () => {
    if (this.removed) return;
    const scene = this.scene;
    if (!scene || scene.hidden || !this.handlers.visible() || this.placed.length === 0) {
      if (this.billboards.length > 0) {
        this.billboards = [];
        this.clustered = [];
        this.clusterKey = "";
        this.handlers.onChange();
      }
      this.markers = [];
      this.emitMarkers();
      return;
    }
    const map = this.map;
    const zoom = map.getZoom();
    const heightPx = billboardHeightPx(zoom);
    const widthPx = heightPx * (CARD.width / CARD.height);
    const tailPx = heightPx * (CARD.tail / CARD.height);
    const points = this.placed
      .filter((p) => p.camera.id !== scene.lookingThroughId)
      .map((p) => {
        const { x, y } = map.project([p.position[0], p.position[1]]);
        return { id: p.camera.id, x, y, placed: p };
      });
    const clusters = clusterPoints(
      points,
      { width: widthPx, height: heightPx },
      zoom,
      scene.openId,
    );
    const clusterKey = clusters
      .map((c) => [c.lead.id, ...c.members.map((m) => m.id)].join("+"))
      .join(",");
    const clustersChanged = clusterKey !== this.clusterKey;
    if (clustersChanged) {
      this.clusterKey = clusterKey;
      this.billboards = clusters.map((c) => ({
        camera: c.lead.placed.camera,
        members: c.members.map((m) => m.placed.camera),
        position: c.lead.placed.position,
      }));
      this.clustered = this.billboards.filter((b) => b.members.length > 0);
      const leads = clusters.map((c) => c.lead.placed.wedge);
      this.wedges = {
        fill: leads.flatMap((w) => w.triangles),
        edges: leads.map((w) => w.edge).filter((e) => e.length > 0),
      };
    }
    if (clustersChanged || heightPx !== this.heightPx) {
      this.heightPx = heightPx;
      this.handlers.onChange();
    }
    const canvas = map.getCanvas();
    const view = { width: canvas.clientWidth, height: canvas.clientHeight };
    this.markers = clusters
      .map((c) => ({
        camera: c.lead.placed.camera,
        members: c.members.map((m) => m.placed.camera),
        box: {
          left: c.lead.x - widthPx / 2,
          top: c.lead.y - tailPx - heightPx,
          width: widthPx,
          height: heightPx,
        },
        frame: null,
      }))
      .filter(
        ({ box }) =>
          box.left + box.width > 0 &&
          box.top + box.height > 0 &&
          box.left < view.width &&
          box.top < view.height,
      );
    this.emitMarkers();
  };

  private emitMarkers() {
    const markers = this.markers.map((m) => ({
      ...m,
      frame: this.refresher.state(m.camera.id) ?? null,
    }));
    const key = markers
      .map(
        (m) =>
          `${m.camera.id}:${Math.round(m.box.left)},${Math.round(m.box.top)},${m.box.height}:${m.members.length}:${m.frame?.at ?? ""}:${m.frame?.failed ?? ""}`,
      )
      .join("|");
    if (key === this.markerKey) return;
    this.markerKey = key;
    this.handlers.onMarkers(markers);
  }
}
