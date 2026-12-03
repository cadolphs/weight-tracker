// Domain types (ubiquitous language). Ported from core/types.py: the same
// nouns, the same constants, the same closed sets.
import { addDays, type IsoDay } from "./days";

export const TIME_SCALES = ["1W", "1M", "3M", "6M", "1Y", "ALL"] as const;
export type TimeScale = (typeof TIME_SCALES)[number];

/** Strict parse of a raw scale token; null when it is not one of the pinned values. */
export function parseTimeScale(raw: string): TimeScale | null {
  return (TIME_SCALES as readonly string[]).includes(raw) ? (raw as TimeScale) : null;
}

export const VIEW_MODES = ["trend", "raw"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

export function parseViewMode(raw: string): ViewMode | null {
  return (VIEW_MODES as readonly string[]).includes(raw) ? (raw as ViewMode) : null;
}

/** Closed set of save-rejection reasons. No other rejection reason may exist. */
export type RejectionReason =
  | "out_of_range"
  | "bad_precision"
  | "not_a_weight"
  | "missing_value"
  | "future_date"
  | "bad_date";

/** Window length in days per bounded scale: window = [today - (N - 1), today]. */
export const SCALE_WINDOW_DAYS: Readonly<Record<Exclude<TimeScale, "ALL">, number>> = {
  "1W": 7,
  "1M": 30,
  "3M": 91,
  "6M": 182,
  "1Y": 365,
};

export const MIN_WEIGHT_KG = 30.0;
export const MAX_WEIGHT_KG = 250.0;
export const PRECISION_KG = 0.1;
export const MAX_DEVICE_SKEW_DAYS = 1;

/** One logged weight. At most one per calendar day. `entry_ms` is the KPI-1
 * client-measured duration, null for a repair (ADR-011); `saved_at` is the
 * save timestamp, the merge key for "later save wins" (ADR-016). */
export interface Entry {
  readonly day: IsoDay;
  readonly weight_kg: number;
  readonly saved_at: string;
  readonly entry_ms: number | null;
}

/** One point of the smoothed trend series on the daily grid (ADR-004). */
export interface TrendPoint {
  readonly day: IsoDay;
  readonly trend_kg: number;
}

export interface Rejected {
  readonly reason: RejectionReason;
}

export function rejected(reason: RejectionReason): Rejected {
  return { reason };
}

export function isRejected(value: unknown): value is Rejected {
  return typeof value === "object" && value !== null && "reason" in value;
}

/** First day of the scale's window, inclusive of today; null for ALL. */
export function windowStart(scale: TimeScale, today: IsoDay): IsoDay | null {
  if (scale === "ALL") return null;
  return addDays(today, -(SCALE_WINDOW_DAYS[scale] - 1));
}

/** Exactly the stored entries whose day falls inside the window (order kept).
 * A pure filter: never adds, fills, or interpolates. */
export function entriesInWindow<E extends { readonly day: IsoDay }>(
  entries: readonly E[],
  scale: TimeScale,
  today: IsoDay,
): E[] {
  const start = windowStart(scale, today);
  if (start === null) return [...entries];
  return entries.filter((entry) => start <= entry.day && entry.day <= today);
}
