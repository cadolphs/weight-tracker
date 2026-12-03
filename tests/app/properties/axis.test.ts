// Port of test_axis_range_properties.py (ADR-012).
import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { AUTO_PAD_FRACTION, FLOOR_KG, GRID_KG, SNAP_EPSILON, yAxisRange } from "../../../app/core/axis";
import { rawTenths, seeds, shuffled } from "./arbitraries";

const values = fc.array(rawTenths, { minLength: 1, maxLength: 400 });
const anyValues = fc.array(fc.double({ min: 30, max: 250, noNaN: true }), { minLength: 1, maxLength: 400 });
const isHalfInteger = (x: number) => Number.isInteger(x * 2);

describe("honest axis (ADR-012)", () => {
  test("the constants are pinned", () => {
    expect([FLOOR_KG, GRID_KG, AUTO_PAD_FRACTION, SNAP_EPSILON]).toEqual([2.0, 0.5, 0.1, 1e-9]);
  });

  test("pinned falsifiers", () => {
    expect(yAxisRange([77.1, 77.3])).toEqual({ lo_kg: 76.0, hi_kg: 78.5 });
    expect(yAxisRange([82.1, 77.2])).toEqual({ lo_kg: 76.5, hi_kg: 83.0 });
    expect(yAxisRange([])).toBeNull();
  });

  test("every plotted value is inside and the axis is at least the floor tall, on half-kg bounds", () => {
    fc.assert(fc.property(anyValues, (xs) => {
      const axis = yAxisRange(xs)!;
      expect(axis.lo_kg).toBeLessThanOrEqual(Math.min(...xs) + SNAP_EPSILON);
      expect(axis.hi_kg).toBeGreaterThanOrEqual(Math.max(...xs) - SNAP_EPSILON);
      expect(axis.hi_kg - axis.lo_kg).toBeGreaterThanOrEqual(FLOOR_KG);
      expect(isHalfInteger(axis.lo_kg) && isHalfInteger(axis.hi_kg)).toBe(true);
    }));
  });

  test("below the floor the band is 2.0 to 3.0 wide and centred on the data", () => {
    fc.assert(fc.property(values.filter((xs) => Math.max(...xs) - Math.min(...xs) < FLOOR_KG), (xs) => {
      const axis = yAxisRange(xs)!;
      const height = axis.hi_kg - axis.lo_kg;
      expect(height).toBeGreaterThanOrEqual(2.0);
      expect(height).toBeLessThanOrEqual(3.0);
      const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
      expect(Math.abs((axis.lo_kg + axis.hi_kg) / 2 - mid)).toBeLessThanOrEqual(0.5);
    }));
  });

  test("at or above the floor the padded range is snapped outward", () => {
    fc.assert(fc.property(values.filter((xs) => Math.max(...xs) - Math.min(...xs) >= FLOOR_KG), (xs) => {
      const lo = Math.min(...xs);
      const hi = Math.max(...xs);
      const pad = AUTO_PAD_FRACTION * (hi - lo);
      const axis = yAxisRange(xs)!;
      expect(axis.lo_kg).toBe(Math.floor(2 * (lo - pad) + SNAP_EPSILON) / 2);
      expect(axis.hi_kg).toBe(Math.ceil(2 * (hi + pad) - SNAP_EPSILON) / 2);
    }));
  });

  test("order invariance", () => {
    fc.assert(fc.property(values, seeds, (xs, seed) => {
      expect(yAxisRange(shuffled(xs, seed))).toEqual(yAxisRange(xs));
    }));
  });
});
