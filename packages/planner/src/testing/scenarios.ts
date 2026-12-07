import type { LiftStatus, PlanInput, PlannerStatus, RiderProfile, RunStatus } from "../types.ts";
import { FIXTURE_LIFTS, FIXTURE_RESORT, FIXTURE_RUNS, LIFT, RUN } from "./mountain.ts";
import { hourlyWeather, orographic, within } from "./weather.ts";

const HOUR_MS = 60 * 60 * 1000;

/** Every lift and run open, then the given overrides. */
export function fixtureStatus(
  lifts: Partial<Record<string, LiftStatus>> = {},
  runs: Partial<Record<string, RunStatus>> = {},
): PlannerStatus {
  return {
    lifts: Object.fromEntries(FIXTURE_LIFTS.map((l) => [l.id, lifts[l.id] ?? "open"])),
    runs: Object.fromEntries(FIXTURE_RUNS.map((r) => [r.id, { status: runs[r.id] ?? "open" }])),
  };
}

export const NO_PREFS: RiderProfile["prefs"] = {
  groomers: false,
  trees: false,
  steeps: false,
  park: false,
  avoidCrowds: false,
};

export type Scenario = Omit<PlanInput, "rider"> & { rider: RiderProfile };

const scenario = (s: Omit<Scenario, "resort" | "runs" | "lifts">): Scenario => ({
  resort: FIXTURE_RESORT,
  runs: FIXTURE_RUNS,
  lifts: FIXTURE_LIFTS,
  ...s,
});

/**
 * January powder day. About 30 cm overnight at mid-mountain, more up high, ending at 6 a.m. and clearing to sun by
 * 8. Peak Chair, the only lift to Summit Bowl, is closed for avalanche control. Expert rider from 9 a.m.
 */
export function powderDay(): Scenario {
  const stormFrom = "2027-01-15T01:00:00Z";
  const stormTo = "2027-01-15T13:00:00Z";
  return scenario({
    status: fixtureStatus({ [LIFT.peakChair]: "closed" }),
    weather: hourlyWeather({
      from: "2027-01-12T00:00:00Z",
      to: "2027-01-16T06:00:00Z",
      at: (ts, z) => {
        const storming = within(ts, stormFrom, stormTo);
        const clearing = ts > Date.parse(stormTo) && ts <= Date.parse(stormTo) + 2 * HOUR_MS;
        return {
          snowfallCm: storming ? 2.5 * orographic(z) : 0,
          temperatureC: -10 - (z - 2900) / 200,
          cloudCoverPct: storming ? 100 : clearing ? 60 : 15,
          weatherCode: storming ? 73 : 1,
          windSpeedKmh: 10,
          windGustsKmh: 18,
          windDirectionDeg: 250,
        };
      },
    }),
    rider: { ability: "expert", prefs: NO_PREFS, startTime: "2027-01-15T16:00:00Z", hours: 3 },
  });
}

/**
 * April bluebird. No new snow for a week, clear sky, freezing overnight and well above freezing by late morning:
 * corn snow that softens as the sun comes round. Everything open. Blue rider, 9 a.m. to 5 p.m. MDT.
 */
export function bluebirdSpring(): Scenario {
  return scenario({
    status: fixtureStatus(),
    weather: hourlyWeather({
      from: "2027-04-07T00:00:00Z",
      to: "2027-04-11T06:00:00Z",
      at: (ts, z) => {
        const localHour = (new Date(ts).getUTCHours() - 6 + 24) % 24;
        // Coldest at 6 a.m., warmest at 3 p.m.
        const diurnal = Math.cos(((localHour - 15) / 24) * 2 * Math.PI);
        return {
          temperatureC: 1 + 7 * diurnal - (z - 2900) / 160,
          cloudCoverPct: 0,
          weatherCode: 0,
          windSpeedKmh: 8,
          windGustsKmh: 14,
        };
      },
    }),
    rider: { ability: "blue", prefs: NO_PREFS, startTime: "2027-04-10T15:00:00Z", hours: 8 },
  });
}

/**
 * February wind day. A strong west wind after 15 cm two days ago; the upper lifts are on wind hold. Black rider.
 */
export function windyDay(): Scenario {
  return scenario({
    status: fixtureStatus({ [LIFT.peakChair]: "hold", [LIFT.sunnySide]: "hold" }),
    weather: hourlyWeather({
      from: "2027-02-01T00:00:00Z",
      to: "2027-02-06T06:00:00Z",
      at: (ts, z) => {
        const snowing = within(ts, "2027-02-03T06:00:00Z", "2027-02-03T18:00:00Z");
        const windy = ts > Date.parse("2027-02-04T00:00:00Z");
        const speed = windy ? 20 + (z - 2900) / 20 : 10;
        return {
          snowfallCm: snowing ? 1.25 * orographic(z) : 0,
          cloudCoverPct: snowing ? 100 : 30,
          windSpeedKmh: speed,
          windGustsKmh: speed * 1.6,
          windDirectionDeg: 275,
        };
      },
    }),
    rider: { ability: "black", prefs: NO_PREFS, startTime: "2027-02-05T16:30:00Z", hours: 3 },
  });
}

/**
 * Opening week. Base Express and the carpet are running, with Main Street, Long Green, and Bunny Lane open on man-made
 * snow and a few centimeters of natural. Expert rider who would ski anything, if it were open.
 */
export function earlySeason(): Scenario {
  const open = new Set<string>([RUN.mainStreet, RUN.longGreen, RUN.bunnyLane]);
  return scenario({
    status: fixtureStatus(
      { [LIFT.peakChair]: "closed", [LIFT.sunnySide]: "closed" },
      Object.fromEntries(
        FIXTURE_RUNS.filter((r) => !open.has(r.id)).map((r) => [r.id, "closed" as const]),
      ),
    ),
    weather: hourlyWeather({
      from: "2026-11-17T00:00:00Z",
      to: "2026-11-21T06:00:00Z",
      at: (ts, z) => ({
        snowfallCm: within(ts, "2026-11-20T04:00:00Z", "2026-11-20T10:00:00Z")
          ? 0.8 * orographic(z)
          : 0,
        temperatureC: -6 - (z - 2900) / 200,
        cloudCoverPct: 40,
      }),
    }),
    rider: { ability: "expert", prefs: NO_PREFS, startTime: "2026-11-20T16:00:00Z", hours: 3 },
  });
}

export const SCENARIOS = { powderDay, bluebirdSpring, windyDay, earlySeason } as const;
