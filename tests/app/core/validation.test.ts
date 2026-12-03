import { describe, expect, test } from "vitest";
import { validationGolden, type Outcome } from "../goldens";
import {
  boundedDayFrame,
  isBackdated,
  validateEntryDate,
  validateWeight,
} from "../../../app/core/validation";
import { isRejected, type Rejected } from "../../../app/core/types";

const golden = validationGolden();

// Forms Python's Decimal / date.fromisoformat accept that the TypeScript
// parser deliberately does not (recorded deviation, see the slice-1 report):
// digit-group underscores, non-ASCII digits, compact and week-date ISO forms.
const WEIGHT_DEVIATIONS: Record<string, Outcome> = {
  "8_2.4": { reason: "not_a_weight" },
  "1_2": { reason: "not_a_weight" },
  "٨٢.٤": { reason: "not_a_weight" },
  "０.1": { reason: "not_a_weight" },
};
const DATE_DEVIATIONS: Record<string, Outcome> = {
  "20260721": { reason: "bad_date" },
  "2026-W30-1": { reason: "bad_date" },
};

function outcomeOf(result: number | string | Rejected): Outcome {
  if (isRejected(result)) return { reason: result.reason };
  if (typeof result === "number") return { kg: result };
  return { day: result };
}

describe("validate_weight", () => {
  test.each(golden.weights)("$raw", ({ raw, outcome }) => {
    expect(outcomeOf(validateWeight(raw))).toEqual(WEIGHT_DEVIATIONS[raw] ?? outcome);
  });
});

describe("validate_entry_date against today", () => {
  test.each(golden.dates)("$raw", ({ raw, outcome }) => {
    expect(outcomeOf(validateEntryDate(raw, golden.today))).toEqual(
      DATE_DEVIATIONS[raw] ?? outcome,
    );
  });
});

describe("bounded_day_frame", () => {
  test.each(golden.day_frames)("$claimed", ({ claimed, framed }) => {
    expect(boundedDayFrame(claimed, golden.today)).toBe(framed);
  });
});

describe("is_backdated", () => {
  test.each(golden.backdated)("$entry_day on $device_today", ({ entry_day, device_today, backdated }) => {
    expect(isBackdated(entry_day, device_today)).toBe(backdated);
  });
});
