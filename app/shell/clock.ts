// The clock port: the one effect the core never touches. The composition root
// wires the system clock in production and whatever the acceptance seam
// injects (window.__weightTrackerHooks.clock) under test.
import { localDayOf, type IsoDay } from "../core/days";
import { pythonIsoformat } from "../core/format";

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** The device's own calendar day (never UTC). */
export function deviceLocalDay(clock: Clock): IsoDay {
  return localDayOf(clock.now());
}

/** The stamp grammar every save and every event carries. */
export function stampNow(clock: Clock): string {
  return pythonIsoformat(clock.now());
}
