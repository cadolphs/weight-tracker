// Port of test_picture_properties.py, test_trend_by_day_properties.py,
// test_prefill_map_properties.py, test_date_row_bound_properties.py and
// test_recent_list_properties.py (ADR-010, ADR-013, ADR-014).
import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { pictureOf, trendlessPictureOf, RECENT_LIST_ENTRIES } from "../../../app/core/picture";
import { trendSeries } from "../../../app/core/trend";
import { addDays, daysBetween, oneCalendarYearEarlier, dayLabel } from "../../../app/core/days";
import { entryRow, glanceDisplayText, hintFor } from "../../../app/core/views";
import { formatFixed } from "../../../app/core/format";
import { entrySets, seeds, shuffled, weights } from "./arbitraries";
import { entry } from "./arbitraries";

const records = entrySets(1, 40, 400);

describe("the picture (ADR-014)", () => {
  test("the glance end value is the newest day's trend and trend_by_day is the series", () => {
    fc.assert(fc.property(records, (entries) => {
      const picture = pictureOf(entries);
      const newest = entries.map((e) => e.day).sort().at(-1)!;
      expect(picture.glance!.trend_kg).toBe(picture.trend_by_day.get(newest));
      expect([...picture.trend_by_day.entries()]).toEqual(picture.series.map((p) => [p.day, p.trend_kg]));
      expect(picture.series).toEqual(trendSeries(entries));
    }));
  });

  test("every entry day has a trend value and the map spans the record with gaps filled", () => {
    fc.assert(fc.property(records, (entries) => {
      const picture = pictureOf(entries);
      for (const e of entries) expect(picture.trend_by_day.has(e.day)).toBe(true);
      const days = entries.map((e) => e.day).sort();
      expect(picture.trend_by_day.size).toBe(daysBetween(days[0]!, days.at(-1)!) + 1);
    }));
  });

  test("the recent head is the newest seven, newest first, whatever the read order", () => {
    fc.assert(fc.property(records, seeds, (entries, seed) => {
      const picture = pictureOf(shuffled(entries, seed));
      const expected = [...entries].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, RECENT_LIST_ENTRIES);
      expect(picture.recent_head).toEqual(expected);
      expect(picture).toEqual(pictureOf(entries));
    }));
  });

  test("record_weights answers every stored day and only those, uncoerced", () => {
    fc.assert(fc.property(records, (entries) => {
      const picture = pictureOf(entries);
      expect(Object.keys(picture.record_weights).sort()).toEqual(entries.map((e) => e.day).sort());
      for (const e of entries) expect(picture.record_weights[e.day]).toBe(e.weight_kg);
    }));
  });

  test("earliest_pickable_day is one calendar year before the first day", () => {
    fc.assert(fc.property(records, (entries) => {
      const first = entries.map((e) => e.day).sort()[0]!;
      const picture = pictureOf(entries);
      expect(picture.earliest_pickable_day).toBe(oneCalendarYearEarlier(first));
      expect(picture.earliest_pickable_day! < first).toBe(true);
      expect(Number(first.slice(0, 4)) - Number(picture.earliest_pickable_day!.slice(0, 4))).toBe(1);
    }));
    expect(oneCalendarYearEarlier("2028-02-29")).toBe("2027-02-28");
  });

  test("the trendless picture keeps the non-smoothing fields; the empty record is empty", () => {
    fc.assert(fc.property(records, (entries) => {
      const full = pictureOf(entries);
      const trendless = trendlessPictureOf(entries);
      expect(trendless.recent_head).toEqual(full.recent_head);
      expect(trendless.record_weights).toEqual(full.record_weights);
      expect(trendless.earliest_pickable_day).toBe(full.earliest_pickable_day);
      expect(trendless.series).toEqual([]);
      expect(trendless.glance).toBeNull();
    }));
    expect(pictureOf([])).toEqual({
      series: [], trend_by_day: new Map(), glance: null, recent_head: [], record_weights: {}, earliest_pickable_day: null,
    });
  });
});

describe("rows and the glance line speak one grammar (ADR-013)", () => {
  test("a row is the day label, the raw weight at 1 dp, the trend at 2 dp or an empty cell", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 800 }), weights, fc.option(fc.double({ min: 30, max: 250, noNaN: true }), { nil: null }), (o, kg, trend) => {
      const day = addDays("2025-01-01", o);
      const row = entryRow(day, kg, trend);
      expect(row[0]).toBe(dayLabel(day));
      expect(row[1]).toBe(formatFixed(kg, 1));
      expect(row[2]).toBe(trend === null ? "" : formatFixed(trend, 2));
      expect(row.some((cell) => cell.includes("kg"))).toBe(false);
    }));
  });

  test("the glance at 1 dp is the newest row's trend at 2 dp, rounded", () => {
    fc.assert(fc.property(records, (entries) => {
      const picture = pictureOf(entries);
      const newest = picture.recent_head[0]!;
      const text = glanceDisplayText(picture.glance!);
      expect(text.startsWith(`Trend: ${formatFixed(picture.trend_by_day.get(newest.day)!, 1)} kg`)).toBe(true);
    }));
  });

  test("hintFor speaks three mutually exclusive states and never reads the clock", () => {
    const dayBefore = (d: string) => addDays(d, -1);
    const today = "2026-07-24";
    expect(hintFor("", today, { "2026-07-23": 82.3 }, dayBefore)).toBe("yesterday: 82.3 kg");
    expect(hintFor(today, today, { "2026-07-23": 82.3 }, dayBefore)).toBe("yesterday: 82.3 kg");
    expect(hintFor(today, today, {}, dayBefore)).toBeNull();
    expect(hintFor("2026-07-20", today, { "2026-07-20": 82.3 }, dayBefore)).toBe("Editing Mon 20 Jul — was 82.3 kg");
    expect(hintFor("2026-07-19", today, { "2026-07-20": 82.3 }, dayBefore)).toBe("No entry for Sun 19 Jul yet");
    fc.assert(fc.property(fc.integer({ min: -400, max: 0 }), weights, (o, kg) => {
      const picked = addDays(today, o);
      const line = hintFor(picked, today, { [picked]: kg }, dayBefore);
      if (o === 0) expect(line).toBeNull();
      else expect(line).toBe(`Editing ${dayLabel(picked)} — was ${formatFixed(kg, 1)} kg`);
    }));
  });

  test("a record entry keeps its own day", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 3000 }), weights, (o, kg) => {
      const e = entry(addDays("2020-01-01", o), kg);
      expect(pictureOf([e]).record_weights).toEqual({ [e.day]: kg });
    }));
  });
});
