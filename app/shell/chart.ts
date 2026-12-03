// The one chart engine (ADR-008): uPlot dressed from the theme's --chart-*
// tokens, handed an axis pair it never computes (ADR-012). Raw lens: the
// windowed entries on the daily grid with honest gaps; trend lens: the
// windowed smoothed points.
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { AxisRange } from "../core/axis";
import { compareDays, dailyGrid, type IsoDay } from "../core/days";
import type { TrendPoint } from "../core/types";

/** uPlot's x: the day's UTC midnight in seconds. */
function secondsOf(day: IsoDay): number {
  return Date.parse(day + "T00:00:00Z") / 1000;
}

interface Palette {
  axis: string;
  grid: string;
  raw: string;
  trend: string;
}

function paletteTokens(): Palette {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string) => styles.getPropertyValue(name).trim();
  return { axis: token("--chart-axis"), grid: token("--chart-grid"), raw: token("--chart-raw"), trend: token("--chart-trend") };
}

function themedAxis(palette: Palette, extra: uPlot.Axis): uPlot.Axis {
  return { stroke: palette.axis, grid: { stroke: palette.grid }, ticks: { stroke: palette.grid }, ...extra };
}

/** The entries on the core's daily grid from first to last day, a day
 * without an entry left as a gap (null) so the line breaks honestly. */
export function dailyGridSeries(entries: readonly { day: string; weight_kg: number }[]): uPlot.AlignedData {
  const weightByDay = new Map(entries.map((e) => [e.day, e.weight_kg]));
  const days = entries.map((e) => e.day).sort(compareDays);
  const grid = dailyGrid(days[0]!, days[days.length - 1]!);
  return [grid.map(secondsOf), grid.map((day) => weightByDay.get(day) ?? null)];
}

export function trendGridSeries(points: readonly TrendPoint[]): uPlot.AlignedData {
  return [points.map((p) => secondsOf(p.day)), points.map((p) => p.trend_kg)];
}

/** Anything but two finite numbers with lo < hi is left to uPlot's own range. */
function isAxisPair(axis: AxisRange | null): axis is AxisRange {
  return axis !== null && Number.isFinite(axis.lo_kg) && Number.isFinite(axis.hi_kg) && axis.lo_kg < axis.hi_kg;
}

export class Chart {
  private chart: uPlot | null = null;

  constructor(private readonly host: HTMLElement) {}

  renderRaw(entries: readonly { day: string; weight_kg: number }[], axis: AxisRange | null): void {
    this.render(dailyGridSeries(entries), (palette) => ({ label: "kg", stroke: palette.raw, spanGaps: false, points: { show: true } }), axis);
  }

  renderTrend(points: readonly TrendPoint[], axis: AxisRange | null): void {
    this.render(trendGridSeries(points), (palette) => ({ label: "trend kg", stroke: palette.trend, width: 2 }), axis);
  }

  clear(): void {
    if (this.chart !== null) {
      this.chart.destroy();
      this.chart = null;
    }
  }

  private render(data: uPlot.AlignedData, lineFor: (palette: Palette) => uPlot.Series, axis: AxisRange | null): void {
    this.clear();
    const palette = paletteTokens();
    const yRange: [number, number] | null = isAxisPair(axis) ? [axis.lo_kg, axis.hi_kg] : null;
    this.chart = new uPlot(
      {
        width: Math.min(document.body.clientWidth - 32, 800),
        height: 320,
        series: [{}, lineFor(palette)],
        axes: [themedAxis(palette, {}), themedAxis(palette, { label: "kg" })],
        ...(yRange ? { scales: { y: { range: () => yRange } } } : {}),
      },
      data,
      this.host,
    );
  }
}
