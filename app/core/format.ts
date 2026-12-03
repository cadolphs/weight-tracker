// Number phrasing that matches Python byte for byte. `toFixed` rounds exact
// ties up; Python's `:.Nf` rounds the exact double half-to-even. The two agree
// everywhere except on exactly representable ties (k/8 at two decimals), which
// a trend value can land on -- so the tie is detected on the exact decimal
// expansion and settled on the even digit.

const EXACT_DIGITS = 60; // enough for the exact expansion of any weight-sized double

export function formatFixed(x: number, decimals: number): string {
  const magnitude = Math.abs(x);
  const exact = magnitude.toFixed(EXACT_DIGITS);
  const dot = exact.indexOf(".");
  const integerPart = exact.slice(0, dot);
  const fraction = exact.slice(dot + 1);
  const kept = fraction.slice(0, decimals);
  const rest = fraction.slice(decimals);
  const sign = x < 0 ? "-" : "";
  if (!/^50*$/.test(rest)) return sign + magnitude.toFixed(decimals);
  const lastKept = decimals > 0 ? kept.charCodeAt(decimals - 1) - 48 : Number(integerPart.at(-1));
  if (lastKept % 2 === 0) {
    return sign + (decimals > 0 ? `${integerPart}.${kept}` : integerPart);
  }
  return sign + magnitude.toFixed(decimals);
}

/** Python's built-in `round(x)` for a float: half-to-even, returned as a
 * number with negative zero folded to zero (Python returns an int). */
export function roundHalfEven(x: number): number {
  const floor = Math.floor(x);
  const remainder = x - floor;
  let rounded: number;
  if (remainder === 0.5) rounded = floor % 2 === 0 ? floor : floor + 1;
  else rounded = Math.round(x);
  return rounded === 0 ? 0 : rounded;
}

/** Python's `datetime.isoformat()` for a UTC moment: `+00:00`, microseconds
 * only when non-zero -- the one stamp grammar the trail and the entries speak. */
export function pythonIsoformat(moment: Date): string {
  const pad = (part: number, width: number) => String(part).padStart(width, "0");
  const base =
    `${pad(moment.getUTCFullYear(), 4)}-${pad(moment.getUTCMonth() + 1, 2)}-${pad(moment.getUTCDate(), 2)}` +
    `T${pad(moment.getUTCHours(), 2)}:${pad(moment.getUTCMinutes(), 2)}:${pad(moment.getUTCSeconds(), 2)}`;
  const micros = moment.getUTCMilliseconds() * 1000;
  return `${base}${micros === 0 ? "" : `.${pad(micros, 6)}`}+00:00`;
}
