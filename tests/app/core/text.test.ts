import { describe, expect, test } from "vitest";
import { textGolden } from "../goldens";
import { formatFixed } from "../../../app/core/format";
import { dayLabel } from "../../../app/core/days";
import { confirmationText, entryRow } from "../../../app/core/views";

const golden = textGolden();

describe("formatFixed rounds the exact double half-to-even, as Python's :.Nf does", () => {
  test.each(golden.fixed1)("$x at 1 dp reads $text", ({ x, text }) => {
    expect(formatFixed(x, 1)).toBe(text);
  });
  test.each(golden.fixed2)("$x at 2 dp reads $text", ({ x, text }) => {
    expect(formatFixed(x, 2)).toBe(text);
  });
});

describe("day grammar", () => {
  test.each(golden.day_labels)("$day reads $label", ({ day, label }) => {
    expect(dayLabel(day)).toBe(label);
  });
  test.each(golden.confirmations)("saving $kg on $day confirms $text", ({ day, kg, text }) => {
    expect(confirmationText(day, kg)).toBe(text);
  });
  test.each(golden.rows)("row for $day / $kg / $trend", ({ day, kg, trend, row }) => {
    expect(entryRow(day, kg, trend)).toEqual(row);
  });
});
