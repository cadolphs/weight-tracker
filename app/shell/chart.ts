// The one chart engine (ADR-008): uPlot dressed from the theme's --chart-*
// tokens, handed an axis pair it never computes (ADR-012). Raw lens: the
// windowed entries on the daily grid with honest gaps; trend lens: the
// windowed smoothed points.
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { AxisRange } from "../core/axis";
import type { TrendPoint } from "../core/types";

const DAY_MS = 86_400_000;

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

export function dailyGridSeries(entries: readonly { day: string; weight_kg: number }[]): uPlot.AlignedData {
  const weightByDay = new Map(entries.map((e) => [e.day, e.weight_kg]));
  const dayStamps = entries.map((e) => Date.parse(e.day + "T00:00:00Z")).sort((a, b) => a - b);
  const xs: number[] = [];
  const ys: (number | null)[] = [];
  for (let t = dayStamps[0]!; t <= dayStamps[dayStamps.length - 1]!; t += DAY_MS) {
    const isoDay = new Date(t).toISOString().slice(0, 10);
    xs.push(t / 1000);
    ys.push(weightByDay.get(isoDay) ?? null);
  }
  return [xs, ys];
}

export function trendGridSeries(points: readonly TrendPoint[]): uPlot.AlignedData {
  return [points.map((p) => Date.parse(p.day + "T00:00:00Z") / 1000), points.map((p) => p.trend_kg)];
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
