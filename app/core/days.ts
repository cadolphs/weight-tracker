// Calendar days as ISO strings (YYYY-MM-DD). All arithmetic is calendar
// arithmetic on the UTC epoch of midnight, never local-time ms arithmetic, so
// month ends, leap days and DST shifts stay honest. The Python core used
// `datetime.date`; here a day IS its ISO text, which is also its wire form.

export type IsoDay = string;

const DAY_MS = 86_400_000;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

function pad(part: number, width: number): string {
  return String(part).padStart(width, "0");
}

function utcMidnight(year: number, month: number, day: number): number {
  const moment = new Date(0);
  moment.setUTCFullYear(year, month - 1, day);
  moment.setUTCHours(0, 0, 0, 0);
  return moment.getTime();
}

function fromEpoch(epochMs: number): IsoDay {
  const moment = new Date(epochMs);
  return `${pad(moment.getUTCFullYear(), 4)}-${pad(moment.getUTCMonth() + 1, 2)}-${pad(moment.getUTCDate(), 2)}`;
}

/** Strict `YYYY-MM-DD` parse of a real calendar date; null for anything else. */
export function parseIsoDay(raw: string): IsoDay | null {
  const match = ISO_DAY.exec(raw);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return null;
  const epoch = utcMidnight(year, month, day);
  return fromEpoch(epoch) === raw ? raw : null;
}

function epochOf(day: IsoDay): number {
  const match = ISO_DAY.exec(day);
  if (match === null) throw new Error(`not an ISO day: ${day}`);
  return utcMidnight(Number(match[1]), Number(match[2]), Number(match[3]));
}

export function addDays(day: IsoDay, offset: number): IsoDay {
  return fromEpoch(epochOf(day) + offset * DAY_MS);
}

/** `later - earlier` in whole days (negative when `later` is before `earlier`). */
export function daysBetween(earlier: IsoDay, later: IsoDay): number {
  return Math.round((epochOf(later) - epochOf(earlier)) / DAY_MS);
}

/** Calendar order, as a sort comparator: ISO text orders as the days do. */
export function compareDays(a: IsoDay, b: IsoDay): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Every day from `first` to `last` inclusive. */
export function dailyGrid(first: IsoDay, last: IsoDay): IsoDay[] {
  const span = daysBetween(first, last);
  const grid: IsoDay[] = [];
  for (let offset = 0; offset <= span; offset += 1) grid.push(addDays(first, offset));
  return grid;
}

/** THE calendar wording this product speaks: 'Fri 24 Jul' -- weekday, day
 * without a leading zero, month, no year (ADR-013). */
export function dayLabel(day: IsoDay): string {
  const moment = new Date(epochOf(day));
  return `${WEEKDAYS[moment.getUTCDay()]} ${moment.getUTCDate()} ${MONTHS[moment.getUTCMonth()]}`;
}

/** The same day of the same month a year back; 29 February settles on the 28th. */
export function oneCalendarYearEarlier(day: IsoDay): IsoDay {
  const [year, month, dayOfMonth] = day.split("-").map(Number) as [number, number, number];
  const candidate = `${pad(year - 1, 4)}-${pad(month, 2)}-${pad(dayOfMonth, 2)}`;
  return parseIsoDay(candidate) ?? `${pad(year - 1, 4)}-${pad(month, 2)}-28`;
}

/** The device-local calendar day of a moment (the phone's own day, never
 * UTC). The one place the core reads the host's time zone: the moment is a
 * parameter, the zone is the device's, and both are what "today" means to
 * the person holding it (ADR-005 judgement call). */
export function localDayOf(moment: Date): IsoDay {
  return `${pad(moment.getFullYear(), 4)}-${pad(moment.getMonth() + 1, 2)}-${pad(moment.getDate(), 2)}`;
}

/** The UTC calendar day of a timestamp (what Python's `event.ts.date()` read). */
export function utcDayOf(timestamp: string): IsoDay {
  return fromEpoch(Date.parse(timestamp));
}
