// Port of test_glance_properties.py (ADR-006).
import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { glanceOf, quantizeRate, rateGlyph, RATE_STEP_KG_PER_WEEK } from "../../../app/core/glance";
import { trendSeries } from "../../../app/core/trend";
import { addDays } from "../../../app/core/days";
import { START, entriesOn, entry, seeds, shuffled, weights } from "./arbitraries";

/** Entry sets whose first-to-last span is in [minSpan, maxSpan] days. */
function spannedEntrySets(minSpan: number, maxSpan: number) {
  return fc
    .integer({ min: minSpan, max: maxSpan })
    .chain((span) =>
      fc
        .uniqueArray(fc.integer({ min: 1, max: Math.max(span - 1, 1) }), { maxLength: 20 })
        .map((inner) => (span === 0 ? [0] : [0, ...inner.filter((o) => o < span), span]))
        .chain((offsets) => {
          const sorted = [...new Set(offsets)].sort((a, b) => a - b);
          return fc.array(weights, { minLength: sorted.length, maxLength: sorted.length }).map((kgs) => entriesOn(sorted, kgs));
        }),
    );
}

describe("glance (ADR-006)", () => {
  test("determinism and order invariance", () => {
    fc.assert(fc.property(spannedEntrySets(0, 40), seeds, (entries, seed) => {
      expect(glanceOf(trendSeries(entries))).toEqual(glanceOf(trendSeries(shuffled(entries, seed))));
    }));
  });

  test("the glance value is the series end", () => {
    fc.assert(fc.property(spannedEntrySets(0, 40), (entries) => {
      const series = trendSeries(entries);
      expect(glanceOf(series)!.trend_kg).toBe(series[series.length - 1]!.trend_kg);
    }));
  });

  test("the rate is smoothed[-1] - smoothed[-8] once the span is at least 7 days", () => {
    fc.assert(fc.property(spannedEntrySets(7, 40), (entries) => {
      const series = trendSeries(entries);
      expect(glanceOf(series)!.rate_kg_per_week).toBe(
        series[series.length - 1]!.trend_kg - series[series.length - 8]!.trend_kg,
      );
    }));
  });

  test("no rate below a 7-day span", () => {
    fc.assert(fc.property(spannedEntrySets(0, 6), (entries) => {
      expect(glanceOf(trendSeries(entries))!.rate_kg_per_week).toBeNull();
    }));
  });

  test("an empty series has no glance; a single entry has a value but no rate", () => {
    expect(glanceOf([])).toBeNull();
    fc.assert(fc.property(weights, (kg) => {
      expect(glanceOf(trendSeries([entry(addDays(START, 3), kg)]))).toEqual({ trend_kg: kg, rate_kg_per_week: null });
    }));
  });

  test("quantize_rate snaps onto the 0.05 grid and the glyph follows the rounded sign", () => {
    fc.assert(fc.property(fc.double({ min: -3, max: 3, noNaN: true }), (rate) => {
      const q = quantizeRate(rate);
      const steps = q / RATE_STEP_KG_PER_WEEK;
      expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-9);
      expect(Math.abs(q - rate)).toBeLessThanOrEqual(RATE_STEP_KG_PER_WEEK / 2 + 1e-12);
      expect(rateGlyph(q)).toBe(q < 0 ? "↓" : q > 0 ? "↑" : "→");
    }));
  });
});
