// Sync as a pure function (ADR-016): merge(a, b) over two documents.
// Entries are keyed by day and the later save wins (ties settled
// deterministically); events are the union by identity of stamp, name and
// payload; the result is at the current format version. Commutative,
// associative, idempotent, never drops an entry or an event.
import { compareDays } from "./days";
import { FORMAT_VERSION, type Document } from "./document";
import type { Event } from "./trail";
import type { Entry } from "./types";

export function merge(a: Document, b: Document): Document {
  return {
    format_version: FORMAT_VERSION,
    entries: mergeEntries(a.entries, b.entries),
    events: mergeEvents(a.events, b.events),
  };
}

function mergeEntries(left: readonly Entry[], right: readonly Entry[]): Entry[] {
  const byDay = new Map<string, Entry>();
  for (const entry of [...left, ...right]) {
    const held = byDay.get(entry.day);
    if (held === undefined || laterSave(entry, held) > 0) byDay.set(entry.day, entry);
  }
  return [...byDay.values()].sort((x, y) => compareDays(x.day, y.day));
}

/** Positive when `candidate` should replace `held`: a later save instant, or
 * on a tie (or two unreadable stamps) the greater canonical text, so the
 * verdict is the same whichever side is read first. */
function laterSave(candidate: Entry, held: Entry): number {
  const byInstant = instantOf(candidate.saved_at) - instantOf(held.saved_at);
  if (byInstant !== 0 && !Number.isNaN(byInstant)) return byInstant;
  return compareText(canonicalJson(candidate), canonicalJson(held));
}

function instantOf(stamp: string): number {
  const parsed = Date.parse(stamp);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

function mergeEvents(left: readonly Event[], right: readonly Event[]): Event[] {
  const byIdentity = new Map<string, Event>();
  for (const event of [...left, ...right]) {
    const identity = eventIdentity(event);
    if (!byIdentity.has(identity)) byIdentity.set(identity, event);
  }
  return [...byIdentity.entries()]
    .sort(([keyA, a], [keyB, b]) => instantOf(a.ts) - instantOf(b.ts) || compareText(keyA, keyB))
    .map(([, event]) => event);
}

/** The identity of an event: its stamp, its name and its payload's content
 * (key order never matters). */
export function eventIdentity(event: Event): string {
  return `${event.ts}\u0000${event.name}\u0000${canonicalJson(event.payload)}`;
}

/** JSON with object keys sorted at every level: equal values, equal text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
