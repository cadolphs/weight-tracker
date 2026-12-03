// Phrasing of the core's numbers: the shell's wording, ported from
// web/views.py and the templates' inline script. The core returns numbers
// and reasons; every display string lives here. Pure: values in, strings out.
import { addDays, dayLabel, type IsoDay } from "../core/days";
import { formatFixed } from "../core/format";
import { quantizeRate, rateGlyph, type GlanceSummary } from "../core/glance";
import type { RejectionReason } from "../core/types";

export const ENTRY_COLUMN_HEADINGS = ["Date", "Raw (kg)", "Trend (kg)"] as const;
export const RAW_DECIMALS = 1;
export const TREND_DECIMALS = 2;

/** 'Saved: 82.4 kg — Tue 21 Jul' */
export function confirmationText(day: IsoDay, weightKg: number): string {
  return `Saved: ${formatFixed(weightKg, RAW_DECIMALS)} kg — ${dayLabel(day)}`;
}

/** One row: ['Fri 24 Jul', '82.2', '82.43']; an absent trend is an EMPTY cell. */
export function entryRow(
  day: IsoDay,
  weightKg: number,
  trendKg: number | null | undefined,
): [string, string, string] {
  return [
    dayLabel(day),
    formatFixed(weightKg, RAW_DECIMALS),
    trendKg == null ? "" : formatFixed(trendKg, TREND_DECIMALS),
  ];
}

/** 'Trend: 82.3 kg · ↓0.25 kg/week' (ADR-006 display). */
export function glanceDisplayText(summary: GlanceSummary): string {
  const valueText = `Trend: ${formatFixed(summary.trend_kg, 1)} kg`;
  if (summary.rate_kg_per_week === null) return valueText;
  const quantized = quantizeRate(summary.rate_kg_per_week);
  return `${valueText} · ${rateGlyph(quantized)}${formatFixed(Math.abs(quantized), 2)} kg/week`;
}

/** Where the record lives once a replica is attached (ADR-016 disclosure). */
export function replicaDisclosureText(providerName: string): string {
  return `Your record and its trail live in this browser and in your ${providerName}. Nothing the makers of this app operate ever holds them.`;
}

export const REJECTION_MESSAGES: Readonly<Record<RejectionReason, string>> = {
  out_of_range: "The value must be between 30.0 and 250.0 kg.",
  bad_precision: "The value is finer than the 0.1 kg scale.",
  not_a_weight: "That is not a weight.",
  missing_value: "A weight is required.",
  future_date: "Future dates cannot be logged.",
  bad_date: "The date is not recognisable.",
};

/** The one hint line beside the weight field: yesterday's anchor on today,
 * the stored value offered back on a day the record holds, the gap admitted
 * otherwise; null when there is nothing to say. */
export function hintFor(selectedDay: string, deviceToday: IsoDay, weightsByDay: Readonly<Record<string, number>>): string | null {
  if (!selectedDay || selectedDay === deviceToday) {
    const yesterdayKg = weightsByDay[addDays(deviceToday, -1)];
    return yesterdayKg === undefined ? null : `yesterday: ${formatFixed(yesterdayKg, 1)} kg`;
  }
  const storedKg = weightsByDay[selectedDay];
  if (storedKg === undefined) return `No entry for ${dayLabel(selectedDay)} yet`;
  return `Editing ${dayLabel(selectedDay)} — was ${formatFixed(storedKg, 1)} kg`;
}
