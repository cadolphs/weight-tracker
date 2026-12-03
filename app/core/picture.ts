// The Picture -- everything the pages know about the record, from ONE
// smoothing (ADR-014), now derived on the device.
import { oneCalendarYearEarlier, type IsoDay } from "./days";
import { glanceOf, type GlanceSummary } from "./glance";
import { trendSeries } from "./trend";
import type { Entry, TrendPoint } from "./types";

/** The recent list's depth: the last 7 ENTRIES, never days. */
export const RECENT_LIST_ENTRIES = 7;

export interface Picture {
  /** The smoothed series on the daily grid, first to last entry day. */
  readonly series: readonly TrendPoint[];
  /** The SAME series keyed by calendar day. */
  readonly trend_by_day: ReadonlyMap<IsoDay, number>;
  /** The trend's end value and weekly rate; null for an empty record. */
  readonly glance: GlanceSummary | null;
  /** The newest seven entries, newest first. */
  readonly recent_head: readonly Entry[];
  /** The WHOLE record as {iso_day: kg}. A day with no entry is simply absent. */
  readonly record_weights: Readonly<Record<IsoDay, number>>;
  /** The record's first day minus one calendar year; null on an empty record. */
  readonly earliest_pickable_day: IsoDay | null;
}

/** The picture of this record: a pure function of the entry SET. */
export function pictureOf(entries: readonly Entry[]): Picture {
  const series = trendSeries(entries);
  return {
    series,
    trend_by_day: new Map(series.map((point) => [point.day, point.trend_kg])),
    glance: glanceOf(series),
    recent_head: recentHead(entries),
    record_weights: recordWeights(entries),
    earliest_pickable_day: earliestPickableDay(entries),
  };
}

/** The picture with no trend in it: what the shell shows when the smoothing fails. */
export function trendlessPictureOf(entries: readonly Entry[]): Picture {
  return {
    series: [],
    trend_by_day: new Map(),
    glance: null,
    recent_head: recentHead(entries),
    record_weights: recordWeights(entries),
    earliest_pickable_day: earliestPickableDay(entries),
  };
}

function recentHead(entries: readonly Entry[]): Entry[] {
  return [...entries].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)).slice(0, RECENT_LIST_ENTRIES);
}

function recordWeights(entries: readonly Entry[]): Record<IsoDay, number> {
  const weights: Record<IsoDay, number> = {};
  for (const entry of entries) weights[entry.day] = entry.weight_kg;
  return weights;
}

function earliestPickableDay(entries: readonly Entry[]): IsoDay | null {
  const first = entries[0];
  if (first === undefined) return null;
  let earliest = first.day;
  for (const entry of entries) if (entry.day < earliest) earliest = entry.day;
  return oneCalendarYearEarlier(earliest);
}
