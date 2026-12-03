/**
 * Every wind number the overlay decides with. Tune here; nothing else hard-codes a wind speed.
 */

/**
 * Gusts, km/h, above which a lift of each class is likely to go on wind hold. Rough industry rules of thumb: light
 * detachable chairs swing first, enclosed cabins ride it out longer, and surface lifts keep running in most winds.
 */
export const WIND_HOLD_GUST_KMH = {
  /** Gondolas, trams, funiculars, and gondola-chair combos. */
  gondola: 60,
  detachable: 50,
  "fixed-grip": 55,
  surface: 65,
} as const;

export type WindLiftClass = keyof typeof WIND_HOLD_GUST_KMH;

/** Untagged chairs with at least this many seats are taken as detachable: every six-pack in North America is. */
export const DETACHABLE_MIN_SEATS = 6;

/** Gusts, km/h, at which the particles start shifting from white toward amber. */
export const AMBER_GUST_KMH = 40;
/** Gusts, km/h, at which the particles are fully amber. */
export const FULL_AMBER_GUST_KMH = 65;

/** A day whose summit wind stays under this sustained speed, km/h, opens with the wind layer off. */
export const LOW_WIND_KMH = 25;

/** How far from now, in ms, the live status feed's "open" outranks the modeled risk. It reports the present only. */
export const FEED_WINS_WITHIN_MS = 60 * 60 * 1000;
