// Port of test_trail_report_properties.py (ADR-015).
import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { kpiReport, kpiWeekStart, parseStudySignal, speedSummary, type Event } from "../../../app/core/trail";
import { addDays, utcDayOf } from "../../../app/core/days";
import { windowStart } from "../../../app/core/types";
import { seeds, shuffled } from "./arbitraries";

const TODAY = "2026-07-21";
const NAMES = ["entry.saved", "trend.view.opened", "trend.glance.shown", "home.graph.shown", "trend.study.opened", "trend.study.interaction", "something.else"];

const trailEvents = fc.array(
  fc.record({
    dayOffset: fc.integer({ min: -20, max: 3 }),
    name: fc.constantFrom(...NAMES),
    entry_ms: fc.option(fc.integer({ min: 1, max: 30000 }), { nil: null }),
    backdated: fc.constantFrom(true, false, null),
  }).map(({ dayOffset, name, entry_ms, backdated }): Event => ({
    ts: `${addDays(TODAY, dayOffset)}T06:45:00+00:00`,
    name,
    payload: name === "entry.saved" ? { date: addDays(TODAY, dayOffset), entry_ms, ...(backdated === null ? {} : { backdated }) } : {},
  })),
  { maxLength: 40 },
);

const inWeek = (e: Event) => utcDayOf(e.ts) >= addDays(TODAY, -6);

describe("the KPI report (ADR-015)", () => {
  test("serves exactly the report contract and is order-invariant", () => {
    fc.assert(fc.property(trailEvents, seeds, (events, seed) => {
      const report = kpiReport(events, TODAY);
      expect(Object.keys(report).sort()).toEqual([
        "backdated_saves_this_week", "entry_logged_count", "home_graph_shown_this_week", "speed",
        "trend_glance_shown_count", "trend_study_this_week", "trend_view_opened_count", "trend_views_this_week",
      ]);
      expect(Object.keys(report.speed).sort()).toEqual(["median_ms", "p90_ms", "sample_count"]);
      expect(kpiReport(shuffled(events, seed), TODAY)).toEqual(report);
    }));
  });

  test("all-time counters count every row; week counters read from six days ago onwards", () => {
    fc.assert(fc.property(trailEvents, (events) => {
      const report = kpiReport(events, TODAY);
      expect(report.entry_logged_count).toBe(events.filter((e) => e.name === "entry.saved").length);
      expect(report.trend_view_opened_count).toBe(events.filter((e) => e.name === "trend.view.opened").length);
      const week = events.filter(inWeek);
      expect(report.trend_glance_shown_count).toBe(week.filter((e) => e.name === "trend.glance.shown").length);
      expect(report.home_graph_shown_this_week).toBe(week.filter((e) => e.name === "home.graph.shown").length);
      expect(report.trend_study_this_week).toBe(week.filter((e) => e.name === "trend.study.opened" || e.name === "trend.study.interaction").length);
    }));
  });

  test("repairs are the week's backdated saves; speed samples the week's timed saves", () => {
    fc.assert(fc.property(trailEvents, (events) => {
      const report = kpiReport(events, TODAY);
      const saves = events.filter(inWeek).filter((e) => e.name === "entry.saved");
      expect(report.backdated_saves_this_week).toBe(saves.filter((e) => e.payload["backdated"] === true).length);
      const timed = saves.map((e) => e.payload["entry_ms"]).filter((ms): ms is number => ms !== null);
      expect(report.speed.sample_count).toBe(timed.length);
      if (timed.length > 0) {
        const sorted = [...timed].sort((a, b) => a - b);
        expect(report.speed.p90_ms).toBeLessThanOrEqual(sorted.at(-1)!);
        expect(report.speed.p90_ms).toBeGreaterThanOrEqual(sorted[0]!);
        expect(report.speed.median_ms).toBeLessThanOrEqual(sorted.at(-1)!);
      } else {
        expect(report.speed).toEqual({ median_ms: null, p90_ms: null, sample_count: 0 });
      }
    }));
  });

  test("the KPI week is the 1W window and an empty trail reports zeros and nulls", () => {
    fc.assert(fc.property(fc.integer({ min: -3650, max: 3650 }), (o) => {
      const today = addDays(TODAY, o);
      expect(kpiWeekStart(today)).toBe(windowStart("1W", today));
    }));
    expect(kpiReport([], TODAY)).toEqual({
      entry_logged_count: 0, trend_view_opened_count: 0, trend_glance_shown_count: 0, trend_views_this_week: 0,
      trend_study_this_week: 0, home_graph_shown_this_week: 0, backdated_saves_this_week: 0,
      speed: { median_ms: null, p90_ms: null, sample_count: 0 },
    });
  });

  test("a single sample is its own median and p90; p90 never extrapolates", () => {
    fc.assert(fc.property(fc.array(fc.integer({ min: 1, max: 30000 }), { minLength: 1, maxLength: 50 }), (samples) => {
      const summary = speedSummary(samples);
      const sorted = [...samples].sort((a, b) => a - b);
      expect(summary.p90_ms).toBeLessThanOrEqual(sorted.at(-1)!);
      if (samples.length === 1) expect(summary).toEqual({ median_ms: samples[0], p90_ms: samples[0], sample_count: 1 });
    }));
  });

  test("the study gate: every closed-vocabulary signal passes, anything else is refused", () => {
    const vocabulary = fc.record({
      surface: fc.constantFrom("home", "history"),
      control: fc.constantFrom("lens", "scale"),
      value: fc.constantFrom("trend", "raw", "1W", "1M", "3M", "6M", "1Y", "ALL"),
    });
    fc.assert(fc.property(vocabulary, (signal) => {
      expect(parseStudySignal(signal)).toEqual(signal);
    }));
    fc.assert(fc.property(fc.string(), fc.string(), fc.string(), (s, c, v) => {
      const result = parseStudySignal({ surface: s, control: c, value: v });
      if (result !== null) {
        expect(["home", "history"]).toContain(s);
        expect(["lens", "scale"]).toContain(c);
      }
    }));
    for (const body of [null, true, 3, "lens", [], {}, { surface: "home", control: "lens" }]) {
      expect(parseStudySignal(body)).toBeNull();
    }
  });
});
