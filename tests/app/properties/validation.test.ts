// Port of test_validation_properties.py and test_day_frame_properties.py.
import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { boundedDayFrame, isBackdated, validateEntryDate, validateWeight } from "../../../app/core/validation";
import { isRejected } from "../../../app/core/types";
import { addDays } from "../../../app/core/days";

const REASONS = ["out_of_range", "bad_precision", "not_a_weight", "missing_value", "future_date", "bad_date"];
const TODAY = "2026-07-21";

describe("validate_weight", () => {
  test("every in-range tenth is accepted as itself", () => {
    fc.assert(fc.property(fc.integer({ min: 300, max: 2500 }), (tenths) => {
      const text = (tenths / 10).toFixed(1);
      expect(validateWeight(text)).toBe(tenths / 10);
    }));
  });
  test("out-of-range tenths are rejected", () => {
    fc.assert(fc.property(fc.oneof(fc.integer({ min: 0, max: 299 }), fc.integer({ min: 2501, max: 99999 })), (tenths) => {
      expect(validateWeight((tenths / 10).toFixed(1))).toEqual({ reason: "out_of_range" });
    }));
  });
  test("hostile text never crashes and the reasons are a closed set", () => {
    fc.assert(fc.property(fc.string({ maxLength: 30 }), (raw) => {
      const result = validateWeight(raw);
      if (isRejected(result)) expect(REASONS).toContain(result.reason);
      else expect(Number.isFinite(result)).toBe(true);
    }));
  });
});

describe("validate_entry_date", () => {
  test("dates are accepted exactly up to today + 1", () => {
    fc.assert(fc.property(fc.integer({ min: -3650, max: 365 }), (offset) => {
      const day = addDays(TODAY, offset);
      expect(validateEntryDate(day, TODAY)).toEqual(offset <= 1 ? day : { reason: "future_date" });
    }));
  });
  test("unparseable text is rejected as a bad date", () => {
    fc.assert(fc.property(fc.string({ maxLength: 20 }).filter((s) => !/^\d{4}-\d{2}-\d{2}$/.test(s)), (raw) => {
      expect(validateEntryDate(raw, TODAY)).toEqual({ reason: "bad_date" });
    }));
  });
});

describe("bounded_day_frame and is_backdated", () => {
  test("a claim within a day is taken at its word, beyond it is clamped", () => {
    fc.assert(fc.property(fc.integer({ min: -3650, max: 3650 }), (offset) => {
      const claimed = addDays(TODAY, offset);
      const framed = boundedDayFrame(claimed, TODAY)!;
      const expected = offset < -1 ? addDays(TODAY, -1) : offset > 1 ? addDays(TODAY, 1) : claimed;
      expect(framed).toBe(expected);
      expect(boundedDayFrame(framed, TODAY)).toBe(framed);
    }));
  });
  test("hostile text never crashes and unparseable claims are null", () => {
    fc.assert(fc.property(fc.string({ maxLength: 20 }), (raw) => {
      const framed = boundedDayFrame(raw, TODAY);
      if (framed !== null) expect(framed >= addDays(TODAY, -1) && framed <= addDays(TODAY, 1)).toBe(true);
    }));
  });
  test("backdated iff the entry day is not the device's own day", () => {
    fc.assert(fc.property(fc.integer({ min: -3650, max: 365 }), (offset) => {
      expect(isBackdated(addDays(TODAY, offset), TODAY)).toBe(offset !== 0);
    }));
  });
});
