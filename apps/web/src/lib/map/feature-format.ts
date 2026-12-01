import {
  DIFFICULTY_LABEL,
  LIFT_KIND_LABEL,
  type ResortFeature,
  type ResortLift,
} from "./resort-features";

const nf = new Intl.NumberFormat("en-US");

const sentenceCase = (raw: string) => {
  const text = raw.replaceAll("_", " ").replaceAll("+", ", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function formatLength(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km` : `${Math.round(m)} m`;
}

export function formatVertical(m: number): string {
  return `${nf.format(Math.round(m))} m`;
}

export function formatPitch(deg: number): string {
  return `${Math.round(deg)}°`;
}

/** Ride time as m:ss. */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function formatCapacity(perHour: number): string {
  return `${nf.format(Math.round(perHour))}/h`;
}

/** "Chairlift · 6 seats", "Gondola", "Surface lift · T-bar". */
export function liftTypeLabel(lift: ResortLift): string {
  const kind = LIFT_KIND_LABEL[lift.liftKind];
  if (lift.liftKind === "surface" && lift.liftType) {
    const raw = lift.liftType.replaceAll("_", " ");
    return `${kind} · ${raw === "t-bar" ? "T-bar" : raw === "j-bar" ? "J-bar" : raw}`;
  }
  if (lift.liftType === "mixed_lift") return "Gondola and chairs";
  if (lift.occupancy && lift.occupancy > 1)
    return `${kind} · ${lift.occupancy} ${lift.liftKind === "chair" ? "seats" : "per cabin"}`;
  return kind;
}

export function featureKindLabel(f: ResortFeature): string {
  return f.kind === "run" ? DIFFICULTY_LABEL[f.difficulty] : liftTypeLabel(f);
}

export type Stat = { label: string; value: string };

/** What the tooltip shows: length, vertical, and pitch for runs; capacity and ride time for lifts. */
export function hoverStats(f: ResortFeature): Stat[] {
  const out: Stat[] = [];
  if (f.kind === "run") {
    if (f.lengthM !== null) out.push({ label: "Length", value: formatLength(f.lengthM) });
    if (f.verticalM !== null) out.push({ label: "Vertical", value: formatVertical(f.verticalM) });
    if (f.avgPitchDeg !== null) out.push({ label: "Avg pitch", value: formatPitch(f.avgPitchDeg) });
  } else {
    if (f.capacity !== null) out.push({ label: "Capacity", value: formatCapacity(f.capacity) });
    if (f.durationS !== null) out.push({ label: "Ride", value: formatDuration(f.durationS) });
  }
  return out;
}

/** Everything the pinned card shows. */
export function detailStats(f: ResortFeature): Stat[] {
  if (f.kind === "run") {
    const out = hoverStats(f);
    if (f.maxPitchDeg !== null) out.push({ label: "Max pitch", value: formatPitch(f.maxPitchDeg) });
    if (f.grooming) out.push({ label: "Grooming", value: sentenceCase(f.grooming) });
    if (f.gladed) out.push({ label: "Terrain", value: "Gladed" });
    if (f.lit) out.push({ label: "Lighting", value: "Night skiing" });
    return out;
  }
  const out = hoverStats(f);
  out.push({ label: "Length", value: formatLength(f.lengthM) });
  if (f.verticalM !== null) out.push({ label: "Vertical", value: formatVertical(f.verticalM) });
  return out;
}

/** Link to the feature's source on openstreetmap.org, when its id is an OSM element. */
export function osmUrl(f: ResortFeature): string | null {
  return /^(node|way|relation)\/\d+$/.test(f.id) ? `https://www.openstreetmap.org/${f.id}` : null;
}
