// Honest y-axis range -- pure projection over the plotted values (ADR-012).
// Rule constants are defined here and nowhere else; the chart engine carries
// no rule literal and only applies the pair it is handed.

export const FLOOR_KG = 2.0;
export const GRID_KG = 0.5;
export const AUTO_PAD_FRACTION = 0.1;
export const SNAP_EPSILON = 1e-9;

export interface AxisRange {
  readonly lo_kg: number;
  readonly hi_kg: number;
}

/** The honest axis for what is plotted; null when nothing is. Total over any
 * finite number sequence, order-invariant, deterministic. */
export function yAxisRange(values: readonly number[]): AxisRange | null {
  if (values.length === 0) return null;
  let lowest = values[0] as number;
  let highest = values[0] as number;
  for (const value of values) {
    if (value < lowest) lowest = value;
    if (value > highest) highest = value;
  }
  const [lo, hi] = snapOutward(unsnappedBounds(lowest, highest));
  return { lo_kg: lo, hi_kg: hi };
}

function unsnappedBounds(lowest: number, highest: number): [number, number] {
  if (highest - lowest < FLOOR_KG) return floorBand(lowest, highest);
  return paddedRange(lowest, highest);
}

function floorBand(lowest: number, highest: number): [number, number] {
  const mid = (lowest + highest) / 2;
  return [mid - FLOOR_KG / 2, mid + FLOOR_KG / 2];
}

function paddedRange(lowest: number, highest: number): [number, number] {
  const pad = AUTO_PAD_FRACTION * (highest - lowest);
  return [lowest - pad, highest + pad];
}

function snapOutward([lo, hi]: [number, number]): [number, number] {
  const linesPerKg = 1 / GRID_KG;
  return [
    Math.floor(linesPerKg * lo + SNAP_EPSILON) / linesPerKg,
    Math.ceil(linesPerKg * hi - SNAP_EPSILON) / linesPerKg,
  ];
}
