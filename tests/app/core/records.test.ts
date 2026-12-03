// The record goldens: every derived value the Python core produced for a
// fixed record, asserted bit-for-bit against the TypeScript port.
import { describe, expect, test } from "vitest";
import { goldenRecords, type GoldenEntry } from "../goldens";
import type { Entry, TimeScale } from "../../../app/core/types";
import { entriesInWindow } from "../../../app/core/types";
import { trendSeries, windowedSeries } from "../../../app/core/trend";
import { pictureOf, trendlessPictureOf } from "../../../app/core/picture";
import { glanceDisplayText, entryRow } from "../../../app/shell/views";
import { quantizeRate, rateGlyph } from "../../../app/core/glance";
import { yAxisRange } from "../../../app/core/axis";

function entryOf(golden: GoldenEntry): Entry {
  return { day: golden.day, weight_kg: golden.weight_kg, entry_ms: golden.entry_ms, saved_at: "" };
}

describe.each(goldenRecords())("record $name", (golden) => {
  const entries = golden.entries.map(entryOf);
  const picture = pictureOf(entries);

  test("the trend series is the Python line, point for point", () => {
    expect(trendSeries(entries).map((p) => [p.day, p.trend_kg])).toEqual(golden.series);
  });

  test("trend_by_day is the series keyed by day", () => {
    expect(Object.fromEntries(picture.trend_by_day)).toEqual(golden.trend_by_day);
  });

  test("the glance is the series end and its trailing-week rate", () => {
    if (golden.glance === null) {
      expect(picture.glance).toBeNull();
      return;
    }
    expect(picture.glance).toEqual({
      trend_kg: golden.glance.trend_kg,
      rate_kg_per_week: golden.glance.rate_kg_per_week,
    });
    expect(glanceDisplayText(picture.glance!)).toBe(golden.glance.text);
    if (golden.glance.rate_kg_per_week !== null) {
      const quantized = quantizeRate(golden.glance.rate_kg_per_week);
      expect(quantized).toBe(golden.glance.quantized_rate);
      expect(rateGlyph(quantized)).toBe(golden.glance.glyph);
    }
  });

  test("the recent head is the newest seven, newest first, with their rows", () => {
    expect(picture.recent_head.map((e) => e.day)).toEqual(golden.recent_head.map((e) => e.day));
    expect(
      picture.recent_head.map((e) => entryRow(e.day, e.weight_kg, picture.trend_by_day.get(e.day))),
    ).toEqual(golden.recent_rows);
  });

  test("record weights and the earliest pickable day", () => {
    expect(picture.record_weights).toEqual(golden.record_weights);
    expect(picture.earliest_pickable_day).toBe(golden.earliest_pickable_day);
  });

  test("the trendless picture keeps everything but the smoothing", () => {
    const trendless = trendlessPictureOf(entries);
    expect(trendless.series).toEqual([]);
    expect(trendless.glance).toBeNull();
    expect(trendless.recent_head).toEqual(picture.recent_head);
    expect(trendless.record_weights).toEqual(picture.record_weights);
    expect(trendless.earliest_pickable_day).toBe(picture.earliest_pickable_day);
  });

  const newestFirst = [...entries].sort((a, b) => (a.day < b.day ? 1 : -1));
  for (const [today, perScale] of Object.entries(golden.windows)) {
    for (const [scale, window] of Object.entries(perScale)) {
      test(`window ${scale} framed on ${today}: raw entries, trend points and both axes`, () => {
        const raw = entriesInWindow(newestFirst, scale as TimeScale, today);
        expect(raw.map((e) => [e.day, e.weight_kg])).toEqual(window.raw_entries);
        const rawAxis = yAxisRange(raw.map((e) => e.weight_kg));
        expect(rawAxis === null ? null : [rawAxis.lo_kg, rawAxis.hi_kg]).toEqual(window.raw_y_range);
        const trend = windowedSeries(picture.series, scale as TimeScale, today);
        expect(trend.map((p) => [p.day, p.trend_kg])).toEqual(window.trend_points);
        const trendAxis = yAxisRange(trend.map((p) => p.trend_kg));
        expect(trendAxis === null ? null : [trendAxis.lo_kg, trendAxis.hi_kg]).toEqual(window.trend_y_range);
      });
    }
  }
});
