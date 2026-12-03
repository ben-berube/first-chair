import { describe, expect, it } from "vitest";

import {
  defaultUnitSystem,
  formatElevation,
  formatSnow,
  formatTemperature,
  parseUnitSystem,
  speedUnit,
  speedValue,
} from "./units";

describe("units", () => {
  it("defaults to imperial in the US and Canada and metric elsewhere", () => {
    expect(defaultUnitSystem("US")).toBe("imperial");
    expect(defaultUnitSystem("CA")).toBe("imperial");
    expect(defaultUnitSystem("JP")).toBe("metric");
    expect(defaultUnitSystem("CH")).toBe("metric");
  });

  it("gives back a resort's inches after the adapter stored them as centimeters", () => {
    expect(formatSnow(9 * 2.54, "imperial")).toBe("9″");
    expect(formatSnow(18 * 2.54, "imperial")).toBe("18″");
    expect(formatSnow(22.86, "metric")).toBe("23 cm");
  });

  it("shows a trace as <1 rather than 0", () => {
    expect(formatSnow(0.8, "imperial")).toBe("<1″");
    expect(formatSnow(0.3, "metric")).toBe("<1 cm");
    expect(formatSnow(0, "imperial")).toBe("0″");
  });

  it("converts temperature, speed, and elevation", () => {
    expect(formatTemperature(-10, "imperial")).toBe("14°F");
    expect(formatTemperature(-10, "metric")).toBe("-10°C");
    expect(speedValue(50, "imperial")).toBe("31");
    expect(speedValue(50, "metric")).toBe("50");
    expect(speedUnit("imperial")).toBe("mph");
    expect(formatElevation(3753, "imperial")).toBe("12,313 ft");
    expect(formatElevation(3753, "metric")).toBe("3,753 m");
  });

  it("reads only the two systems back from storage", () => {
    expect(parseUnitSystem("metric")).toBe("metric");
    expect(parseUnitSystem("imperial")).toBe("imperial");
    expect(parseUnitSystem("kelvin")).toBeNull();
    expect(parseUnitSystem(null)).toBeNull();
  });
});
