import { describe, expect, it } from "vitest";

import { cronJobs, getCronJob } from "./registry";

describe("cron job registry", () => {
  it("registers every export of the jobs module by name", () => {
    expect(Object.keys(cronJobs).sort()).toEqual([
      "cams",
      "noop",
      "prune",
      "snotel",
      "status",
      "weather",
    ]);
  });

  it("looks jobs up by name", () => {
    expect(getCronJob("noop")).toBe(cronJobs.noop);
  });

  it.each(["missing", "toString", "__proto__", "constructor", ""])(
    "has no job named %j",
    (name) => {
      expect(getCronJob(name)).toBeUndefined();
    },
  );
});
