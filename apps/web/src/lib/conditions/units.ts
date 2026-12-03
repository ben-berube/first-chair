import type { CountryCode } from "@firstchair/resorts";

import type { UnitSystem } from "./schema";

export const CM_PER_INCH = 2.54;
const FEET_PER_M = 1 / 0.3048;
const MPH_PER_KMH = 1 / 1.609344;

/** Imperial for US and Canadian resorts, as their own snow reports are; metric everywhere else. */
export function defaultUnitSystem(country: CountryCode): UnitSystem {
  return country === "US" || country === "CA" ? "imperial" : "metric";
}

const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Whole units, with "<1" for a trace that would otherwise round to zero. */
function whole(value: number): string {
  const rounded = Math.round(value);
  return value > 0 && rounded === 0 ? "<1" : nf.format(rounded);
}

/** Snowfall or a snow depth, from centimeters: `9″` or `23 cm`. */
export function formatSnow(cm: number, system: UnitSystem): string {
  return system === "imperial" ? `${whole(cm / CM_PER_INCH)}″` : `${whole(cm)} cm`;
}

export function formatTemperature(celsius: number, system: UnitSystem): string {
  const value = system === "imperial" ? (celsius * 9) / 5 + 32 : celsius;
  return `${Math.round(value)}°${system === "imperial" ? "F" : "C"}`;
}

/** A speed's number alone, from km/h, for layouts that print the unit once. */
export function speedValue(kmh: number, system: UnitSystem): string {
  return nf.format(Math.round(system === "imperial" ? kmh * MPH_PER_KMH : kmh));
}

export const speedUnit = (system: UnitSystem) => (system === "imperial" ? "mph" : "km/h");

export function formatElevation(m: number, system: UnitSystem): string {
  return system === "imperial"
    ? `${nf.format(Math.round(m * FEET_PER_M))} ft`
    : `${nf.format(m)} m`;
}

export function parseUnitSystem(value: string | null): UnitSystem | null {
  return value === "imperial" || value === "metric" ? value : null;
}
