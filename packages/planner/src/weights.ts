/**
 * Every number the planner decides with. Tune here; nothing else hard-codes a weight, distance, or threshold.
 *
 * Each score term is a value from -1 to 1 (0 to 1 for the ones that only ever help), multiplied by its weight below,
 * and a run's score is the sum. The evals in `scenarios.test.ts` check orderings, not exact scores, so retuning a
 * weight should only break a test when it changes which run obviously wins.
 */
export const WEIGHTS = {
  /** New snow in the last 24 hours at the run's mean elevation. The biggest single factor on a powder day. */
  freshSnow: 3,
  /** Aspect against the sun: north holds powder, east softens first in spring, south and west later. */
  sun: 1.5,
  /** Aspect against the wind: lee slopes load with blown snow, windward ones scour; big gusts punish open terrain. */
  wind: 1.2,
  /** How close the run's rating is to the rider's ability. Runs above it are gated out before scoring. */
  difficultyFit: 1.5,
  /** Groomed corduroy for riders who asked for groomers. */
  groomers: 1.5,
  /** Gladed runs when it is snowing or the light is flat: the trees give contrast. */
  stormTrees: 1.5,
  /** Gladed runs for riders who asked for trees, whatever the weather. */
  treesPref: 1,
  /** Steep pitch for riders who asked for steeps. */
  steeps: 1.2,
  /** Terrain parks: a bonus for riders who asked for park, a penalty for everyone else. */
  park: 1.5,
  /** Early in the day, runs off lifts far from the base, ahead of the crowd. */
  crowds: 1,
  /** A run whose serving lift has no status in the feed: possibly open, so kept, but behind known-open ones. */
  unknownLift: 0.75,
} as const;

export type ScoreTerm = keyof typeof WEIGHTS;

/** Snow, cm in 24 hours, that counts as a full powder day. */
export const FRESH_SNOW_FULL_CM = 25;
/** Share of the fresh-snow value a groomed run keeps: the cats packed it overnight. */
export const GROOMED_POWDER_SHARE = 0.4;
/** Snow, cm in 72 hours, at which the sun matters for keeping powder rather than softening the surface. */
export const POWDER_SUN_FULL_CM = 15;
/** Hours of sun a slope's surface remembers: softening in spring, baking on a powder day. */
export const SUN_MEMORY_HOURS = 3;
/** Share of the sun term a slope gets on a cold day without new snow, when sun only makes it pleasant. */
export const WINTER_SUN_SHARE = 0.5;
/** Temperature, °C at the run's elevation, below which spring softening has not started and above which it has. */
export const SPRING_TEMP_C = { cold: -4, warm: 2 } as const;
/** Sustained wind, km/h, at which snow starts to move and at which it is moving as much as it will. */
export const WIND_TRANSPORT_KMH = { start: 15, full: 45 } as const;
/** Hours of wind that count toward loading and scouring. */
export const WIND_MEMORY_HOURS = 12;
/** Snow, cm in 72 hours, at which there is plenty to blow around. Without new snow the wind still crusts windward. */
export const WIND_SNOW_FULL_CM = 10;
export const WIND_NO_SNOW_SHARE = 0.3;
/** Gusts, km/h, from which open terrain gets unpleasant, and at which it is as bad as it gets. */
export const EXPOSURE_GUST_KMH = { start: 40, full: 80 } as const;
/** Share of the exposure penalty a gladed run takes: trees break the wind. */
export const GLADED_EXPOSURE_SHARE = 0.3;

/** Cloud cover, %, from which the light starts going flat, and at which it is fully flat. */
export const FLAT_LIGHT_CLOUD_PCT = { start: 60, full: 90 } as const;
/** Snowfall rate, cm/h, that counts as a full storm for the storm-trees term. */
export const STORM_RATE_CM_PER_H = 1;
/** WMO weather codes for fog. */
export const FOG_CODES: readonly number[] = [45, 48];

/** Difficulty fit by how far below the rider's ability a run sits: 0 levels, 1, 2, 3. */
export const FIT_BY_GAP = [1, 0.4, -0.2, -1] as const;
/** Pitch, degrees, mapped onto the steeps term from -1 to 1. */
export const STEEPS_PITCH_DEG = { flat: 15, steep: 35 } as const;

/** Local hour by which the morning crowd has spread out, and how many hours before it the crowd term is at full. */
export const CROWD_EARLY_END_HOUR = 12;
export const CROWD_RAMP_HOURS = 3;

/** Serving lift: a lift whose top station is this close to a run's top, in meters, and not much lower than it. */
export const ACCESS_TOP_RADIUS_M = 350;
export const ACCESS_TOP_DROP_M = 40;
/** A run branches off another when its top is this close to the other's line, in meters. */
export const JOIN_RADIUS_M = 75;
/** A run reaches a lift when its line passes this close to the lift's bottom station, in meters. */
export const FEED_RADIUS_M = 150;
/** A lift's top this close to another's bottom, in meters, is a transfer: unload and ride on without skiing. */
export const TRANSFER_RADIUS_M = 200;
/** Most runs skied before and after the main run of a descent, to get onto it and from it to a lift. */
export const MAX_CONNECTORS = 3;
/** Lifts whose bottom is this close to the base, in meters or in elevation, count as base lifts. */
export const BASE_RADIUS_M = 800;
export const BASE_ELEVATION_BAND_M = 80;

/** Laps: wait in line, lift speed where the ride time isn't mapped, and skiing speed including stops. */
export const LIFT_WAIT_S = 4 * 60;
export const LIFT_SPEED_MPS = 3.5;
export const SKI_SPEED_MPS = 5;
/** Length, meters, assumed for runs without one (area runs). */
export const DEFAULT_RUN_LENGTH_M = 1200;

/** Runs averaged for a zone's score. */
export const ZONE_TOP_RUNS = 3;
/** Score taken off a run for each time it is already in the itinerary, up to a cap: others are tracking it out too. */
export const REPEAT_RUN_PENALTY = 0.25;
export const REPEAT_RUN_PENALTY_MAX = 1;
/** Score a zone loses per lift ride it takes to reach it. */
export const HOP_COST = 0.75;
/** Score a lap loses for riding a second lift to reach its run: the extra ride and line. */
export const TRANSFER_COST = 0.3;
/** How much the zone a run leads to counts against the run itself when picking the next lap. */
export const LOOKAHEAD = 0.6;
/** Runs are rescored as the sun moves, at most this often, minutes. */
export const RESCORE_MINUTES = 15;
/** Longest plan, hours. */
export const MAX_HOURS = 10;
/** Contributions under this many points don't make it into a reason. */
export const REASON_MIN_POINTS = 0.25;
