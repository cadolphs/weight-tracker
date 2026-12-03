// Glance summary -- pure derivation from the smoothed trend series (ADR-006).
import { daysBetween } from "./days";
import { roundHalfEven } from "./format";
import type { TrendPoint } from "./types";

export const RATE_STEP_KG_PER_WEEK = 0.05;
export const RATE_SPAN_MIN_DAYS = 7;

export interface GlanceSummary {
  readonly trend_kg: number;
  readonly rate_kg_per_week: number | null;
}

/** Current trend value and weekly rate as of the last entry day; null for an
 * empty series. trend = series END value; rate = smoothed[-1] - smoothed[-8]
 * iff the grid spans >= 7 days (so the lookback is total), else null. */
export function glanceOf(series: readonly TrendPoint[]): GlanceSummary | null {
  const last = series[series.length - 1];
  const first = series[0];
  if (last === undefined || first === undefined) return null;
  const spanDays = daysBetween(first.day, last.day);
  const weekAgo = series[series.length - 8];
  return {
    trend_kg: last.trend_kg,
    rate_kg_per_week:
      spanDays < RATE_SPAN_MIN_DAYS || weekAgo === undefined
        ? null
        : last.trend_kg - weekAgo.trend_kg,
  };
}

/** Snap a raw rate onto the 0.05 kg/week grid: `round(rate / 0.05) * 0.05`
 * with Python's banker's rounding. */
export function quantizeRate(rateKgPerWeek: number): number {
  return roundHalfEven(rateKgPerWeek / RATE_STEP_KG_PER_WEEK) * RATE_STEP_KG_PER_WEEK;
}

/** Direction glyph from the ROUNDED rate's sign: ↓ negative, ↑ positive, → at 0.00. */
export function rateGlyph(quantizedRate: number): string {
  if (quantizedRate < 0) return "↓";
  if (quantizedRate > 0) return "↑";
  return "→";
}
