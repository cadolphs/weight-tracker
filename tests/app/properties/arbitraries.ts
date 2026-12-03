// Shared fast-check strategies, ported from the Hypothesis suites.
import * as fc from "fast-check";
import { addDays } from "../../../app/core/days";
import type { Entry } from "../../../app/core/types";

export const START = "2026-03-01";

/** 40.0..150.0 kg at the scale's own tenth. */
export const weights = fc.integer({ min: 400, max: 1500 }).map((i) => i / 10);
/** 30.0..250.0 kg at the scale's own tenth. */
export const rawTenths = fc.integer({ min: 300, max: 2500 }).map((i) => i / 10);

export function entry(day: string, kg: number, entryMs: number | null = null): Entry {
  return { day, weight_kg: kg, saved_at: `${day}T06:45:00+00:00`, entry_ms: entryMs };
}

export function entriesOn(offsets: readonly number[], kgs: readonly number[], start = START): Entry[] {
  return offsets.map((o, i) => entry(addDays(start, o), kgs[i]!));
}

/** A set of entries on distinct day offsets 0..maxOffset from START. */
export function entrySets(minSize = 1, maxSize = 60, maxOffset = 120): fc.Arbitrary<Entry[]> {
  return fc
    .uniqueArray(fc.integer({ min: 0, max: maxOffset }), { minLength: minSize, maxLength: maxSize })
    .chain((offsets) => {
      const sorted = [...offsets].sort((a, b) => a - b);
      return fc
        .array(weights, { minLength: sorted.length, maxLength: sorted.length })
        .map((kgs) => entriesOn(sorted, kgs));
    });
}

export function steady(kg: number, days: number, firstOffset = 0): Entry[] {
  const offsets = Array.from({ length: days }, (_, i) => firstOffset + i);
  return entriesOn(offsets, offsets.map(() => kg));
}

export const scales = fc.constantFrom("1W", "1M", "3M", "6M", "1Y", "ALL" as const);
export const todays = fc.integer({ min: 0, max: 140 }).map((o) => addDays(START, o));

export function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed >>> 0 || 1;
  for (let i = out.length - 1; i > 0; i -= 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export const seeds = fc.integer({ min: 1, max: 2 ** 31 - 1 });
