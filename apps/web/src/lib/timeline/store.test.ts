import { describe, expect, it } from "vitest";

import { nearestSpeed, playTimeline, setTimelineTime } from "./commands";
import {
  createTimelineStore,
  defaultRange,
  type FrameScheduler,
  type TimelineEvents,
} from "./store";
import { formatTimeParam, parseTimeParam, writeTimeParam } from "./url";

const HOUR_MS = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-02T18:20:00Z");
const CURRENT_HOUR = Date.parse("2026-12-02T18:00:00Z");

/** Frames that run only when the test says so. */
function manualFrames() {
  let next = 1;
  const pending = new Map<number, (now: number) => void>();
  let clock = 0;
  const scheduler: FrameScheduler = {
    request(callback) {
      const id = next++;
      pending.set(id, callback);
      return id;
    },
    cancel(id) {
      pending.delete(id);
    },
  };
  /** Runs `count` frames `ms` apart. */
  const run = (count: number, ms = 1000 / 60) => {
    for (let i = 0; i < count; i++) {
      const callbacks = [...pending.values()];
      pending.clear();
      clock += ms;
      for (const cb of callbacks) cb(clock);
    }
  };
  return { scheduler, run, pending: () => pending.size };
}

function setup() {
  const frames = manualFrames();
  const store = createTimelineStore({ now: NOW, frames: frames.scheduler });
  const events = {
    time: [] as TimelineEvents["time"][],
    play: [] as TimelineEvents["play"][],
    pause: [] as TimelineEvents["pause"][],
    range: [] as TimelineEvents["range"][],
  };
  store.on("time", (e) => events.time.push(e));
  store.on("play", (e) => events.play.push(e));
  store.on("pause", (e) => events.pause.push(e));
  store.on("range", (e) => events.range.push(e));
  return { store, frames, events };
}

describe("timelineStore", () => {
  it("opens at now with a 240-hour window, 168 back and 72 forward", () => {
    const { store } = setup();
    const { t, playing, range } = store.getState();
    expect(t.getTime()).toBe(NOW);
    expect(playing).toBe(false);
    expect(range).toEqual(defaultRange(NOW));
    expect((range.to - range.from) / HOUR_MS + 1).toBe(240);
    expect(range.from).toBe(CURRENT_HOUR - 168 * HOUR_MS);
  });

  it("clamps t into the window and reports why it moved", () => {
    const { store, events } = setup();
    store.setTime(NOW + 1000 * HOUR_MS, "scrub");
    expect(store.getState().t.getTime()).toBe(store.getState().range.to);
    store.setTime(0, "url");
    expect(store.getState().t.getTime()).toBe(store.getState().range.from);
    expect(events.time.map((e) => e.cause)).toEqual(["scrub", "url"]);
  });

  it("steps whole hours from the nearest hour", () => {
    const { store, events } = setup();
    store.step(1);
    expect(store.getState().t.toISOString()).toBe("2026-12-02T19:00:00.000Z");
    store.step(-6);
    expect(store.getState().t.toISOString()).toBe("2026-12-02T13:00:00.000Z");
    expect(events.time.every((e) => e.cause === "step")).toBe(true);
  });

  it("plays at the chosen speed and stops at the end of the window", () => {
    const { store, frames, events } = setup();
    store.setSpeed(12);
    store.setTime(store.getState().range.to - 6 * HOUR_MS, "scrub");
    store.play();
    expect(store.getState().playing).toBe(true);
    // The first frame only starts the clock; then 12 hours a second.
    frames.run(1);
    frames.run(15, 1000 / 30);
    const played = store.getState().t.getTime() - (store.getState().range.to - 6 * HOUR_MS);
    expect(played / HOUR_MS).toBeCloseTo(6, 5);
    expect(store.getState().playing).toBe(false);
    expect(events.pause).toEqual([{ t: store.getState().t, reason: "end" }]);
    expect(frames.pending()).toBe(0);
  });

  it("runs the full 240 hours at 12x in 20 seconds", () => {
    const { store, frames } = setup();
    store.play({ from: store.getState().range.from, speed: 12 });
    frames.run(1);
    frames.run(60 * 19);
    expect(store.getState().playing).toBe(true);
    frames.run(60 * 2);
    expect(store.getState().playing).toBe(false);
    expect(store.getState().t.getTime()).toBe(store.getState().range.to);
  });

  it("restarts from the beginning when played at the end", () => {
    const { store, events } = setup();
    store.setTime(store.getState().range.to, "scrub");
    store.play();
    expect(store.getState().t.getTime()).toBe(store.getState().range.from);
    expect(events.play[0]?.from.getTime()).toBe(store.getState().range.from);
  });

  it("plays a span and pauses at its end, as play_timeline asks", () => {
    const { store, frames } = setup();
    const from = CURRENT_HOUR - 48 * HOUR_MS;
    store.play({ from, to: from + 2 * HOUR_MS, speed: 4 });
    frames.run(1);
    frames.run(60);
    expect(store.getState().playing).toBe(false);
    expect(store.getState().t.getTime()).toBe(from + 2 * HOUR_MS);
  });

  it("caps long frame gaps so a backgrounded tab doesn't jump", () => {
    const { store, frames } = setup();
    const start = store.getState().range.from;
    store.play({ from: start, speed: 1 });
    frames.run(1);
    frames.run(1, 5000);
    expect(store.getState().t.getTime() - start).toBe(0.1 * HOUR_MS);
  });

  it("pauses and toggles", () => {
    const { store, frames, events } = setup();
    store.setTime(store.getState().range.from, "scrub");
    store.toggle();
    expect(store.getState().playing).toBe(true);
    store.toggle();
    expect(store.getState().playing).toBe(false);
    expect(events.pause[0]?.reason).toBe("user");
    expect(frames.pending()).toBe(0);
  });

  it("re-clamps t when the window moves", () => {
    const { store, events } = setup();
    store.setTime(store.getState().range.from, "scrub");
    const range = defaultRange(NOW + 5 * HOUR_MS);
    store.setRange(range);
    expect(store.getState().t.getTime()).toBe(range.from);
    expect(events.range).toEqual([{ range }]);
    expect(events.time.at(-1)?.cause).toBe("range");
  });

  it("notifies subscribers with a new state object on every change", () => {
    const { store } = setup();
    const before = store.getState();
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.step(1);
    store.setSpeed(1);
    off();
    store.step(1);
    expect(calls).toBe(2);
    expect(store.getState()).not.toBe(before);
  });
});

describe("timeline commands", () => {
  it("set_time moves and pauses; a bad time is refused", () => {
    const { store } = setup();
    store.play();
    expect(setTimelineTime(store, { iso: "2026-11-30T12:00:00Z" })).toEqual({
      ok: true,
      t: "2026-11-30T12:00:00.000Z",
    });
    expect(store.getState().playing).toBe(false);
    expect(setTimelineTime(store, { iso: "yesterday" })).toMatchObject({ ok: false });
  });

  it("play_timeline picks the nearest speed and checks the span", () => {
    const { store } = setup();
    expect(nearestSpeed(10)).toBe(12);
    expect(nearestSpeed(2)).toBe(1);
    expect(
      playTimeline(store, {
        fromIso: "2026-11-28T00:00:00Z",
        toIso: "2026-11-29T00:00:00Z",
        speed: 10,
      }),
    ).toEqual({ ok: true, t: "2026-11-28T00:00:00.000Z" });
    expect(store.getState()).toMatchObject({ playing: true, speed: 12 });
    expect(
      playTimeline(store, { fromIso: "2026-11-29T00:00:00Z", toIso: "2026-11-28T00:00:00Z" }),
    ).toMatchObject({ ok: false });
    expect(
      playTimeline(store, { fromIso: "2026-10-01T00:00:00Z", toIso: "2026-10-02T00:00:00Z" }),
    ).toMatchObject({ ok: false });
  });
});

describe("?t= param", () => {
  it("round-trips a moment to the minute and keeps other params", () => {
    const search = writeTimeParam("?view=alpine", Date.parse("2026-11-28T15:07:45Z"));
    expect(search).toBe("?view=alpine&t=2026-11-28T15:07Z");
    expect(parseTimeParam(search)).toBe(Date.parse("2026-11-28T15:07:00Z"));
    expect(writeTimeParam(search, null)).toBe("?view=alpine");
    expect(formatTimeParam(Date.parse("2026-11-28T15:00:00Z"))).toBe("2026-11-28T15:00Z");
  });

  it("accepts any ISO time and ignores junk", () => {
    expect(parseTimeParam("?t=2026-11-28T15:00:00.000Z")).toBe(Date.parse("2026-11-28T15:00Z"));
    expect(parseTimeParam("?t=2026-11-28T08:00:00-07:00")).toBe(Date.parse("2026-11-28T15:00Z"));
    expect(parseTimeParam("?t=soon")).toBeNull();
    expect(parseTimeParam("?view=alpine")).toBeNull();
  });
});
