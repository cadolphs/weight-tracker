import { describe, expect, test } from "vitest";
import { axisGolden, glanceGolden } from "../goldens";
import { quantizeRate, rateGlyph } from "../../../app/core/glance";
import { glanceDisplayText } from "../../../app/shell/views";
import { yAxisRange } from "../../../app/core/axis";

const glance = glanceGolden();

describe("quantize_rate and rate_glyph (ADR-006, banker's rounding)", () => {
  test.each(glance.quantized)("$rate snaps to $quantized $glyph", ({ rate, quantized, glyph }) => {
    expect(quantizeRate(rate)).toBe(quantized);
    expect(rateGlyph(quantizeRate(rate))).toBe(glyph);
  });
  test.each(glance.texts)("glance text for $trend_kg / $rate", ({ trend_kg, rate, text }) => {
    expect(glanceDisplayText({ trend_kg, rate_kg_per_week: rate })).toBe(text);
  });
});

describe("y_axis_range (ADR-012)", () => {
  test.each(axisGolden())("$values -> $range", ({ values, range }) => {
    const axis = yAxisRange(values);
    expect(axis === null ? null : [axis.lo_kg, axis.hi_kg]).toEqual(range);
  });
});
