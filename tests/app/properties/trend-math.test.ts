// Port of test_trend_math_properties.py (ADR-004).
import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { trendSeries, windowedSeries } from "../../../app/core/trend";
import { windowStart } from "../../../app/core/types";
import { addDays, daysBetween } from "../../../app/core/days";
import { START, entry, entrySets, scales, seeds, shuffled, steady, todays } from "./arbitraries";

const SPIKE_LIMIT_KG = 0.3;
const STEP_LIMIT_KG = 0.3;
const levels = fc.integer({ min: 500, max: 1200 }).map((i) => i / 10);
const byDay = (series: ReturnType<typeof trendSeries>) => new Map(series.map((p) => [p.day, p.trend_kg]));

describe("trend math (ADR-004)", () => {
  test("a fixed entry set always renders an identical line", () => {
    fc.assert(fc.property(entrySets(), (entries) => {
      expect(trendSeries(entries)).toEqual(trendSeries(entries));
    }));
  });

  test("entry order never changes the line", () => {
    fc.assert(fc.property(entrySets(2), seeds, (entries, seed) => {
      expect(trendSeries(shuffled(entries, seed))).toEqual(trendSeries(entries));
    }));
  });

  test("the trend covers every day from the first to the last entry", () => {
    fc.assert(fc.property(entrySets(), (entries) => {
      const first = entries[0]!.day;
      const last = entries[entries.length - 1]!.day;
      const span = daysBetween(first, last);
      expect(trendSeries(entries).map((p) => p.day)).toEqual(
        Array.from({ length: span + 1 }, (_, o) => addDays(first, o)),
      );
    }));
  });

  test("a single-day spike of 1.5 kg moves the trend at most 0.3 kg", () => {
    fc.assert(fc.property(levels, fc.integer({ min: 14, max: 45 }), (kg, days) => {
      const base = steady(kg, days);
      const spiked = [...base.slice(0, -1), entry(base[base.length - 1]!.day, Math.round((kg + 1.5) * 10) / 10)];
      const calm = byDay(trendSeries(base));
      const noisy = byDay(trendSeries(spiked));
      for (const [day, value] of calm) expect(Math.abs(noisy.get(day)! - value)).toBeLessThanOrEqual(SPIKE_LIMIT_KG);
    }), { examples: [[82.3, 15]] });
  });

  test("Huber clipping bounds an outlier of any magnitude", () => {
    fc.assert(fc.property(levels, fc.integer({ min: 14, max: 45 }), fc.integer({ min: 2, max: 50 }), (kg, days, outlier) => {
      const base = steady(kg, days);
      const wildKg = Math.min(Math.round((kg + outlier) * 10) / 10, 250.0);
      const spiked = [...base.slice(0, -1), entry(base[base.length - 1]!.day, wildKg)];
      const calm = byDay(trendSeries(base));
      const wild = byDay(trendSeries(spiked));
      for (const [day, value] of calm) expect(Math.abs(wild.get(day)! - value)).toBeLessThanOrEqual(SPIKE_LIMIT_KG);
    }));
  });

  test("the current line crosses a gap with bounded daily steps", () => {
    fc.assert(fc.property(levels, fc.integer({ min: 1, max: 7 }), fc.integer({ min: 7, max: 21 }), (kg, gapDays, sideDays) => {
      const points = trendSeries([...steady(kg, sideDays), ...steady(kg, sideDays, sideDays + gapDays)]);
      for (let i = 1; i < points.length; i += 1) {
        expect(Math.abs(points[i]!.trend_kg - points[i - 1]!.trend_kg)).toBeLessThanOrEqual(STEP_LIMIT_KG);
      }
      for (const p of points) expect(Math.abs(p.trend_kg - kg)).toBeLessThanOrEqual(SPIKE_LIMIT_KG);
    }));
  });

  test("a sustained half-kilo-per-week decline is visible within 7 days", () => {
    fc.assert(fc.property(fc.integer({ min: 600, max: 1100 }).map((i) => i / 10), (plateau) => {
      const stable = steady(plateau, 14);
      const onset = 14;
      const decline = Array.from({ length: 21 }, (_, o) =>
        entry(addDays(START, onset + o), Math.round((plateau - 0.5 * (Math.floor(o / 7) + 1)) * 10) / 10),
      );
      const onsetDay = addDays(START, onset);
      const weekOne = byDay(trendSeries([...stable, ...decline.slice(0, 7)]));
      const lastWeekOne = [...weekOne.keys()].sort().at(-1)!;
      expect(weekOne.get(lastWeekOne)!).toBeLessThan(weekOne.get(onsetDay)!);
      expect(weekOne.get(lastWeekOne)!).toBeLessThan(plateau - 0.1);
      const series = byDay(trendSeries([...stable, ...decline]));
      expect(series.get(addDays(onsetDay, 7))!).toBeLessThan(series.get(onsetDay)! - 0.05);
      const last = [...series.keys()].sort().at(-1)!;
      expect(series.get(last)!).toBeLessThan(plateau - 1.0);
    }), { numRuns: 50 });
  });

  test("a window keeps exactly the points between its start and today, inclusive", () => {
    fc.assert(fc.property(entrySets(), scales, todays, (entries, scale, today) => {
      const series = trendSeries(entries);
      const start = windowStart(scale, today);
      const expected = start === null ? series : series.filter((p) => start <= p.day && p.day <= today);
      expect(windowedSeries(series, scale, today)).toEqual(expected);
    }));
  });

  test("both window edges are shown when the record reaches them", () => {
    fc.assert(fc.property(levels, scales, (kg, scale) => {
      const series = trendSeries(steady(kg, 120));
      const today = addDays(START, 100);
      const shown = windowedSeries(series, scale, today);
      const start = windowStart(scale, today);
      if (start === null) expect(shown).toEqual(series);
      else {
        expect(shown[0]!.day).toBe(start > START ? start : START);
        expect(shown[shown.length - 1]!.day).toBe(today);
      }
    }), { numRuns: 50 });
  });
});
