// Page readers and oracles for the scenario specs. Oracles never call the rule
// under test; they read the page and compare with known literals or with the
// core's OTHER shipped rules.
import { expect, type Page } from "@playwright/test";
import { addDays, dayLabel } from "../../../../app/core/days";
import { formatFixed } from "../../../../app/core/format";
import type { TimeScale, ViewMode } from "../../../../app/core/types";

export interface Plotted {
  view: ViewMode;
  scale: TimeScale;
  days: string[];
  values: number[];
  y_range: [number, number] | null;
}

export async function plotted(page: Page, mount = "#graph-page, #home-graph"): Promise<Plotted> {
  const raw = await page.locator(mount).first().getAttribute("data-plotted");
  expect(raw, "the graph mount carries what it plots").not.toBeNull();
  return JSON.parse(raw!) as Plotted;
}

export async function chooseScale(page: Page, scale: TimeScale): Promise<void> {
  await page.locator(`#scale-picker button[data-window="${scale}"]`).click();
  await expect(page.locator("#graph-page, #home-graph").first()).toHaveAttribute("data-scale", scale);
}

export async function chooseLens(page: Page, lens: ViewMode): Promise<void> {
  await page.locator(`#view-toggle button[data-lens="${lens}"]`).click();
  await expect(page.locator("#graph-page, #home-graph").first()).toHaveAttribute("data-view", lens);
}

export interface Row {
  day: string;
  raw: string;
  trend: string;
}

export async function rowsOf(page: Page, tableId: string): Promise<Row[]> {
  const rows = await page.locator(`#${tableId} tbody tr`).all();
  const out: Row[] = [];
  for (const row of rows) {
    const cells = await row.locator("td").allTextContents();
    out.push({ day: cells[0]!, raw: cells[1]!, trend: cells[2]! });
  }
  return out;
}

export function rowText(row: Row): string {
  return `${row.day} — ${row.raw} kg`;
}

export const label = (day: string) => dayLabel(day);
export const fixed = formatFixed;
export const dayBefore = (day: string) => addDays(day, -1);

/** A record falling by 0.1 kg a day over the two weeks before `today`. */
export function fallingFortnight(today: string): { day: string; kg: number }[] {
  return Array.from({ length: 14 }, (_, i) => ({ day: addDays(today, -14 + i), kg: Math.round((83.4 - 0.1 * i) * 10) / 10 }));
}
export function risingFortnight(today: string): { day: string; kg: number }[] {
  return Array.from({ length: 14 }, (_, i) => ({ day: addDays(today, -14 + i), kg: Math.round((81.0 + 0.1 * i) * 10) / 10 }));
}
export function steadyFortnight(today: string): { day: string; kg: number }[] {
  return Array.from({ length: 14 }, (_, i) => ({ day: addDays(today, -14 + i), kg: 82.0 }));
}

/** Weights hovering around `centre` within +/-0.1 (a stalled month). */
export function hovering(centre: number, first: string, last: string): { day: string; kg: number }[] {
  const pattern = [-0.1, 0.1, 0, -0.1, 0.1, 0, 0];
  const out: { day: string; kg: number }[] = [];
  let day = first;
  let i = 0;
  while (day <= last) {
    out.push({ day, kg: Math.round((centre + pattern[i % pattern.length]!) * 10) / 10 });
    day = addDays(day, 1);
    i += 1;
  }
  return out;
}

/** Entries falling by `perWeek` kg each week from `start` between two days. */
export function fallingBy(perWeek: number, start: number, first: string, last: string): { day: string; kg: number }[] {
  const out: { day: string; kg: number }[] = [];
  let day = first;
  let i = 0;
  while (day <= last) {
    out.push({ day, kg: Math.round((start - (perWeek * i) / 7) * 10) / 10 });
    day = addDays(day, 1);
    i += 1;
  }
  return out;
}

// ---- WCAG contrast over the theme's tokens --------------------------------

function channel(hex: string, at: number): number {
  const c = parseInt(hex.slice(at, at + 2), 16) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(hex: string): number {
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The theme's colour tokens per scheme, as served (the bundler may minify). */
export function tokensOf(css: string, dark: boolean): Record<string, string> {
  const darkAt = css.search(/prefers-color-scheme:\s*dark/);
  const block = dark ? css.slice(darkAt) : css.slice(0, darkAt);
  const tokens: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z-]+):\s*#([0-9A-Fa-f]{3,6})\b/g)) {
    const hex = match[2]!;
    tokens[match[1]!] = `#${hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex}`.toUpperCase();
  }
  return tokens;
}
