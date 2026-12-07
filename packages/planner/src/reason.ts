import { compassPoint } from "@firstchair/weather/wind";

import type { RunFeatures } from "./features.ts";
import type { RunScore } from "./score.ts";
import type { RunDifficulty } from "./types.ts";
import { REASON_MIN_POINTS, type ScoreTerm } from "./weights.ts";

const DIFFICULTY_NAME: Record<RunDifficulty, string> = {
  green: "green",
  blue: "blue",
  red: "red",
  black: "black",
  "double-black": "double black",
  park: "park run",
  unknown: "unrated run",
};

const ASPECTS = [
  "north",
  "northeast",
  "east",
  "southeast",
  "south",
  "southwest",
  "west",
  "northwest",
];

export const aspectName = (deg: number) => ASPECTS[Math.round(deg / 45) % 8]!;

const timeOfDay = (hour: number) => (hour < 11 ? "morning" : hour < 14 ? "midday" : "afternoon");

function phrase(term: ScoreTerm, run: RunFeatures, s: RunScore): string | null {
  const f = s.facts;
  const aspect = run.aspectDeg === null ? null : aspectName(run.aspectDeg);
  const label = DIFFICULTY_NAME[run.difficulty];
  switch (term) {
    case "freshSnow": {
      const cm = Math.round(f.freshCm);
      return run.grooming === "groomed" || f.groomedToday
        ? `${cm} cm of new snow on corduroy`
        : `${cm} cm of new snow at this elevation`;
    }
    case "sun":
      if (!aspect) return null;
      switch (f.sunMode) {
        case "powder":
          return `${aspect}-facing, so the sun hasn't touched the powder`;
        case "spring":
          return `${aspect}-facing and softening in the ${timeOfDay(f.localHour)} sun`;
        case "winter":
          return `${aspect}-facing and in the sun`;
        default: {
          const unreachable: never = f.sunMode;
          return unreachable;
        }
      }
    case "wind": {
      const from = f.windFromDeg === null ? "" : `${compassPoint(f.windFromDeg)} `;
      return f.lee !== null && f.lee > 0.5
        ? `on the lee side of the ${from}wind, loaded with blown-in snow`
        : `sheltered from the ${from}wind`;
    }
    case "stormTrees":
      return f.snowingCmPerH >= 0.3
        ? "gladed, so you can see while it snows"
        : "gladed, with contrast in the flat light";
    case "treesPref":
      return "in the trees, the way you like it";
    case "difficultyFit":
      return s.points.difficultyFit !== undefined && s.points.difficultyFit >= 1
        ? `a ${label} right at your level`
        : `a comfortable ${label}`;
    case "groomers":
      return f.groomedToday ? "groomed this morning" : "usually groomed";
    case "steeps":
      return run.pitchDeg !== null
        ? `steep, averaging ${Math.round(run.pitchDeg)}°`
        : `a steep ${label}`;
    case "park":
      return "the terrain park";
    case "crowds":
      return "far from the base while the crowd is still down low";
    case "unknownLift":
      return null;
    default: {
      const unreachable: never = term;
      return unreachable;
    }
  }
}

const sentence = (parts: readonly string[]) => {
  const text = parts.join(/,| and /.test(parts[0] ?? "") ? ", and " : " and ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
};

/**
 * The run's case in one sentence, from its two biggest positive score terms. Fitting your ability is true of every
 * run you're sent down, so it only fills in when little else stands out.
 */
export function runReason(run: RunFeatures, s: RunScore): string {
  const parts = (Object.entries(s.points) as [ScoreTerm, number][])
    .filter(([, p]) => p >= REASON_MIN_POINTS)
    .sort(
      (a, b) => Number(a[0] === "difficultyFit") - Number(b[0] === "difficultyFit") || b[1] - a[1],
    )
    .map(([term]) => phrase(term, run, s))
    .filter((p): p is string => p !== null)
    .slice(0, 2);
  return parts.length ? sentence(parts) : "The best of what's open within your ability right now.";
}

/** The run's reason as a clause after a lift name: "its runs have 20 cm of new snow…". */
export function lowerFirst(text: string): string {
  return `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}
