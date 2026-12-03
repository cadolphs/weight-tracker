// The Trail -- the append-only KPI event record, read as one weekly report
// (ADR-015), living in the document beside the record (ADR-016).
import { utcDayOf, type IsoDay } from "./days";
import { TIME_SCALES, VIEW_MODES, windowStart } from "./types";

/** The trail's dotted grammar, closed. `trend.view.opened` emission retired
 * (ADR-009, 2026-07-24); the name stays so historical rows still count. */
export const EVENT_NAMES = [
  "entry.saved",
  "trend.view.opened",
  "trend.glance.shown",
  "home.graph.shown",
  "trend.study.opened",
  "trend.study.interaction",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

/** One row of the trail. `name` is a plain string on purpose: the report
 * ignores names it does not know rather than refusing to read. */
export interface Event {
  readonly ts: string;
  readonly name: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export const STUDY_SURFACES = new Set(["home", "history"]);
export const STUDY_CONTROLS = new Set(["lens", "scale"]);
export const STUDY_VALUES = new Set<string>([...VIEW_MODES, ...TIME_SCALES]);
const STUDY_VOCABULARY: readonly [string, ReadonlySet<string>][] = [
  ["surface", STUDY_SURFACES],
  ["control", STUDY_CONTROLS],
  ["value", STUDY_VALUES],
];

export interface StudySignal extends Readonly<Record<string, unknown>> {
  readonly surface: string;
  readonly control: string;
  readonly value: string;
}

/** Total parse of a study signal against the closed vocabulary: the validated
 * {surface, control, value} tokens, or null for ANYTHING else. */
export function parseStudySignal(body: unknown): StudySignal | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const fields = body as Record<string, unknown>;
  const keys = Object.keys(fields);
  if (keys.length !== STUDY_VOCABULARY.length) return null;
  if (!STUDY_VOCABULARY.every(([field]) => keys.includes(field))) return null;
  for (const [field, spoken] of STUDY_VOCABULARY) {
    const word = fields[field];
    if (typeof word !== "string" || !spoken.has(word)) return null;
  }
  return {
    surface: fields["surface"] as string,
    control: fields["control"] as string,
    value: fields["value"] as string,
  };
}

/** Rolling KPI week: exactly the 1W scale window. */
export function kpiWeekStart(today: IsoDay): IsoDay {
  return windowStart("1W", today) ?? today;
}

export interface SpeedSummary {
  readonly median_ms: number | null;
  readonly p90_ms: number | null;
  readonly sample_count: number;
}

/** KPI-1 speed report: median, p90, count; honest nulls on an empty window. */
export function speedSummary(samples: readonly number[]): SpeedSummary {
  if (samples.length === 0) return { median_ms: null, p90_ms: null, sample_count: 0 };
  const ordered = [...samples].sort((a, b) => a - b);
  return { median_ms: median(ordered), p90_ms: p90(ordered), sample_count: ordered.length };
}

function median(ordered: readonly number[]): number {
  const n = ordered.length;
  const middle = Math.floor(n / 2);
  if (n % 2 === 1) return ordered[middle]!;
  return (ordered[middle - 1]! + ordered[middle]!) / 2;
}

/** The 90th percentile, inclusive method (statistics.quantiles, n=10). */
function p90(ordered: readonly number[]): number {
  if (ordered.length === 1) return ordered[0]!;
  const m = ordered.length - 1;
  const j = Math.floor((9 * m) / 10);
  const delta = (9 * m) % 10;
  return (ordered[j]! * (10 - delta) + ordered[j + 1]! * delta) / 10;
}

export interface KpiReport {
  readonly entry_logged_count: number;
  readonly trend_view_opened_count: number;
  readonly trend_glance_shown_count: number;
  readonly trend_views_this_week: number;
  readonly trend_study_this_week: number;
  readonly home_graph_shown_this_week: number;
  readonly backdated_saves_this_week: number;
  readonly speed: SpeedSummary;
}

/** The KPI report: the whole trail in, one report out. Two counters are
 * all-time; everything else reads the rolling week ending on `today`
 * (no upper edge). A pure function of the SET of events. */
export function kpiReport(events: readonly Event[], today: IsoDay): KpiReport {
  const weekStart = kpiWeekStart(today);
  const thisWeek = events.filter((event) => utcDayOf(event.ts) >= weekStart);
  const savesThisWeek = thisWeek.filter((event) => event.name === "entry.saved");
  return {
    entry_logged_count: count(events, "entry.saved"),
    trend_view_opened_count: count(events, "trend.view.opened"),
    trend_glance_shown_count: count(thisWeek, "trend.glance.shown"),
    trend_views_this_week: count(thisWeek, "trend.view.opened"),
    trend_study_this_week:
      count(thisWeek, "trend.study.opened") + count(thisWeek, "trend.study.interaction"),
    home_graph_shown_this_week: count(thisWeek, "home.graph.shown"),
    backdated_saves_this_week: savesThisWeek.filter((event) => Boolean(event.payload["backdated"]))
      .length,
    speed: speedSummary(
      savesThisWeek
        .map((event) => event.payload["entry_ms"])
        .filter((duration): duration is number | string => duration != null)
        .map((duration) => Math.trunc(Number(duration))),
    ),
  };
}

function count(events: readonly Event[], name: EventName): number {
  return events.filter((event) => event.name === name).length;
}
