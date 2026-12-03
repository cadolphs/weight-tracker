// Trend math -- local-level Kalman filter + RTS smoother, Huberized (ADR-004).
// The constants ARE the determinism contract. Every arithmetic step is kept in
// the Python core's order so the line is the same double for double.
import { dailyGrid, type IsoDay } from "./days";
import { windowStart, type Entry, type TimeScale, type TrendPoint } from "./types";

export const R_KG2 = 0.2; // observation noise variance
export const ALPHA = 0.1; // steady-state forward gain
export const Q_KG2 = (R_KG2 * (ALPHA * ALPHA)) / (1.0 - ALPHA); // process noise variance
export const HUBER_DELTA_KG = 1.0; // innovation clip

interface ForwardPass {
  readonly filteredMeans: readonly number[];
  readonly filteredVariances: readonly number[];
  readonly predictedMeans: readonly number[];
  readonly predictedVariances: readonly number[];
}

/** Smoothed trend on the daily grid from first to last entry day, inclusive.
 * Pure function of the entry SET: input order never matters. */
export function trendSeries(entries: readonly Pick<Entry, "day" | "weight_kg">[]): TrendPoint[] {
  if (entries.length === 0) return [];
  const weightByDay = new Map<IsoDay, number>();
  for (const entry of entries) weightByDay.set(entry.day, entry.weight_kg);
  let firstDay = entries[0]!.day;
  let lastDay = firstDay;
  for (const day of weightByDay.keys()) {
    if (day < firstDay) firstDay = day;
    if (day > lastDay) lastDay = day;
  }
  const grid = dailyGrid(firstDay, lastDay);
  const laterObservations = grid.slice(1).map((day) => weightByDay.get(day) ?? null);
  const smoothed = rtsBackward(kalmanForward(weightByDay.get(grid[0]!)!, laterObservations));
  return grid.map((day, index) => ({ day, trend_kg: smoothed[index]! }));
}

/** The smoothed trend for the selected scale: full-record smoothing, windowed OUTPUT. */
export function windowedSeries(
  series: readonly TrendPoint[],
  scale: TimeScale,
  today: IsoDay,
): TrendPoint[] {
  const firstShownDay = windowStart(scale, today);
  if (firstShownDay === null) return [...series];
  return series.filter((point) => firstShownDay <= point.day && point.day <= today);
}

function huberClip(innovationKg: number): number {
  return Math.max(-HUBER_DELTA_KG, Math.min(HUBER_DELTA_KG, innovationKg));
}

function kalmanForward(firstWeightKg: number, laterObservations: readonly (number | null)[]): ForwardPass {
  const filteredMeans = [firstWeightKg];
  const filteredVariances = [R_KG2];
  const predictedMeans = [firstWeightKg];
  const predictedVariances = [R_KG2];
  for (const observedKg of laterObservations) {
    const priorMean = filteredMeans[filteredMeans.length - 1]!;
    const priorVariance = filteredVariances[filteredVariances.length - 1]! + Q_KG2;
    predictedMeans.push(priorMean);
    predictedVariances.push(priorVariance);
    const [posteriorMean, posteriorVariance] = observationUpdate(priorMean, priorVariance, observedKg);
    filteredMeans.push(posteriorMean);
    filteredVariances.push(posteriorVariance);
  }
  return { filteredMeans, filteredVariances, predictedMeans, predictedVariances };
}

/** One Kalman update; a missing day is a predict-only step (no interpolation). */
function observationUpdate(
  priorMean: number,
  priorVariance: number,
  observedKg: number | null,
): [number, number] {
  if (observedKg === null) return [priorMean, priorVariance];
  const innovation = huberClip(observedKg - priorMean);
  const gain = priorVariance / (priorVariance + R_KG2);
  return [priorMean + gain * innovation, (1.0 - gain) * priorVariance];
}

/** Rauch-Tung-Striebel backward pass yielding the smoothed means. */
function rtsBackward(forward: ForwardPass): number[] {
  const smoothed = [forward.filteredMeans[forward.filteredMeans.length - 1]!];
  for (let dayIndex = forward.filteredMeans.length - 2; dayIndex >= 0; dayIndex -= 1) {
    const smootherGain = forward.filteredVariances[dayIndex]! / forward.predictedVariances[dayIndex + 1]!;
    smoothed.push(
      forward.filteredMeans[dayIndex]! +
        smootherGain * (smoothed[smoothed.length - 1]! - forward.predictedMeans[dayIndex + 1]!),
    );
  }
  smoothed.reverse();
  return smoothed;
}
