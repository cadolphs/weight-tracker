// Pure validation and backdated-save classification (ADR-011). Total over
// hostile input: every failure maps to a Rejected with a reason from the
// closed set; `today` is always a parameter -- the core never reads a clock.
import { addDays, parseIsoDay, type IsoDay } from "./days";
import {
  MAX_DEVICE_SKEW_DAYS,
  MAX_WEIGHT_KG,
  MIN_WEIGHT_KG,
  rejected,
  type Rejected,
} from "./types";

/** Parse and validate a raw weight input: kg, or Rejected with reason in
 * {missing_value, not_a_weight, out_of_range, bad_precision}. Order is
 * load-bearing: emptiness, then number-ness, then range, then precision. */
export function validateWeight(raw: string): number | Rejected {
  const trimmed = raw.trim();
  if (trimmed === "") return rejected("missing_value");
  const parsed = parseDecimal(trimmed);
  if (parsed === null) return rejected("not_a_weight");
  if (!withinRange(parsed)) return rejected("out_of_range");
  if (!hasTenthPrecision(parsed)) return rejected("bad_precision");
  return Number(trimmed);
}

/** Parse and validate an entry date against the no-future rule with the
 * device-skew bound: dates up to today + MAX_DEVICE_SKEW_DAYS are accepted. */
export function validateEntryDate(raw: string, today: IsoDay): IsoDay | Rejected {
  const parsed = parseIsoDay(raw);
  if (parsed === null) return rejected("bad_date");
  if (parsed > latestPlausibleDay(today)) return rejected("future_date");
  return parsed;
}

/** The day the phone claims, believed only as far as a real timezone could
 * carry it: clamped to [today - 1, today + 1]; null when not a day at all. */
export function boundedDayFrame(claimed: string, today: IsoDay): IsoDay | null {
  const parsed = parseIsoDay(claimed);
  if (parsed === null) return null;
  const earliest = addDays(today, -MAX_DEVICE_SKEW_DAYS);
  const latest = latestPlausibleDay(today);
  if (parsed < earliest) return earliest;
  if (parsed > latest) return latest;
  return parsed;
}

/** True when the entry is a repair rather than the device's own morning. */
export function isBackdated(entryDay: IsoDay, deviceToday: IsoDay): boolean {
  return entryDay !== deviceToday;
}

function latestPlausibleDay(today: IsoDay): IsoDay {
  return addDays(today, MAX_DEVICE_SKEW_DAYS);
}

// ---- an exact decimal, in the spirit of Python's Decimal(str) ----------------
//
// Grammar: optional sign, digits with an optional fraction (or a bare
// fraction), optional exponent. ASCII only; no underscores, no unicode digits
// (Python accepts both -- a recorded deviation). Values are held exactly as
// coefficient x 10^exponent so the range and precision checks never round.

const DECIMAL = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/;
const CONTEXT_PRECISION = 28; // Python's default Decimal context, applied by normalize()

interface ExactDecimal {
  readonly negative: boolean;
  readonly coefficient: bigint; // >= 0, no trailing zeros unless zero itself
  readonly exponent: number; // value = coefficient x 10^exponent
}

function parseDecimal(text: string): ExactDecimal | null {
  const match = DECIMAL.exec(text);
  if (match === null) return null;
  const integerDigits = match[2] ?? "";
  const fractionDigits = match[3] ?? match[4] ?? "";
  const exponentText = match[5];
  if (exponentText !== undefined && !/^[+-]?\d+$/.test(exponentText)) return null;
  const digits = (integerDigits + fractionDigits).replace(/^0+/, "");
  if (digits === "") return { negative: false, coefficient: 0n, exponent: 0 };
  const rawExponent = (exponentText === undefined ? 0 : Number(exponentText)) - fractionDigits.length;
  return normalize(contextRounded(BigInt(digits), rawExponent), match[1] === "-");
}

/** Python's Decimal context holds 28 significant digits; `normalize()` rounds
 * a longer coefficient half-to-even to that many before stripping zeros. */
function contextRounded(coefficient: bigint, exponent: number): [bigint, number] {
  const digitCount = coefficient.toString().length;
  const excess = digitCount - CONTEXT_PRECISION;
  if (excess <= 0) return [coefficient, exponent];
  const divisor = 10n ** BigInt(excess);
  let quotient = coefficient / divisor;
  const remainder = coefficient % divisor;
  const half = divisor / 2n;
  if (remainder > half || (remainder === half && quotient % 2n === 1n)) quotient += 1n;
  return [quotient, exponent + excess];
}

function normalize([coefficient, exponent]: [bigint, number], negative: boolean): ExactDecimal {
  let c = coefficient;
  let e = exponent;
  if (c === 0n) return { negative, coefficient: 0n, exponent: 0 };
  while (c % 10n === 0n) {
    c /= 10n;
    e += 1;
  }
  return { negative, coefficient: c, exponent: e };
}

function withinRange(value: ExactDecimal): boolean {
  if (value.negative || value.coefficient === 0n) return false;
  const magnitude = value.coefficient.toString().length + value.exponent; // digits before the point
  if (magnitude > 3) return false; // >= 1000
  if (magnitude < 2) return false; // < 10
  // 10 <= value < 1000: compare exactly on a common scale.
  const scale = -Math.min(value.exponent, 0);
  const scaled = value.coefficient * 10n ** BigInt(Math.max(value.exponent, 0) + 0);
  const lo = BigInt(MIN_WEIGHT_KG) * 10n ** BigInt(scale);
  const hi = BigInt(MAX_WEIGHT_KG) * 10n ** BigInt(scale);
  return lo <= scaled && scaled <= hi;
}

function hasTenthPrecision(value: ExactDecimal): boolean {
  return value.exponent >= -1;
}
