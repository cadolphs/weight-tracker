import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import {
  FORMAT_VERSION,
  emptyDocument,
  parseDocument,
  type Document,
} from "../../../app/core/document";
import { merge } from "../../../app/core/merge";
import type { Entry } from "../../../app/core/types";
import type { Event } from "../../../app/core/trail";

const entry = (day: string, kg: number, savedAt: string, ms: number | null = null): Entry => ({
  day,
  weight_kg: kg,
  saved_at: savedAt,
  entry_ms: ms,
});
const event = (ts: string, name: string, payload: Record<string, unknown> = {}): Event => ({
  ts,
  name,
  payload,
});
const doc = (entries: Entry[], events: Event[] = []): Document => ({
  format_version: FORMAT_VERSION,
  entries,
  events,
});

describe("merge(a, b) over documents (ADR-016)", () => {
  test("per day, the later save wins", () => {
    const phone = doc([entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00")]);
    const laptop = doc([entry("2026-07-21", 82.1, "2026-07-21T19:02:00+00:00")]);
    expect(merge(phone, laptop).entries).toEqual([entry("2026-07-21", 82.1, "2026-07-21T19:02:00+00:00")]);
    expect(merge(laptop, phone).entries).toEqual([entry("2026-07-21", 82.1, "2026-07-21T19:02:00+00:00")]);
  });

  test("days only one side holds are kept, sorted by day", () => {
    const a = doc([entry("2026-07-22", 82.0, "2026-07-22T06:00:00+00:00")]);
    const b = doc([entry("2026-07-20", 82.6, "2026-07-20T06:00:00+00:00")]);
    expect(merge(a, b).entries.map((e) => e.day)).toEqual(["2026-07-20", "2026-07-22"]);
  });

  test("a tie on the save timestamp is settled the same way from either side", () => {
    const a = doc([entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00")]);
    const b = doc([entry("2026-07-21", 82.1, "2026-07-21T06:45:00+00:00")]);
    expect(merge(a, b)).toEqual(merge(b, a));
    expect(merge(a, b).entries).toHaveLength(1);
  });

  test("the same instant in two grammars is one instant", () => {
    const python = doc([entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00")]);
    const later = doc([entry("2026-07-21", 82.1, "2026-07-21T06:45:00.001Z")]);
    expect(merge(python, later).entries[0]!.weight_kg).toBe(82.1);
  });

  test("events are the union by stamp, name and payload identity", () => {
    const shared = event("2026-07-21T06:45:00+00:00", "entry.saved", { date: "2026-07-21", entry_ms: 1, backdated: false });
    const sameButKeyOrder = event("2026-07-21T06:45:00+00:00", "entry.saved", { backdated: false, entry_ms: 1, date: "2026-07-21" });
    const other = event("2026-07-21T06:45:00+00:00", "trend.glance.shown");
    const merged = merge(doc([], [shared, other]), doc([], [sameButKeyOrder]));
    expect(merged.events).toHaveLength(2);
  });

  test("the result is at the current format version", () => {
    expect(merge(doc([]), doc([])).format_version).toBe(FORMAT_VERSION);
  });
});

// ---- properties (new under ADR-016): commutative, associative, idempotent,
// no entry lost, later save wins per day -------------------------------------

const isoDay = fc.integer({ min: 0, max: 60 }).map((o) => {
  const d = new Date(Date.UTC(2026, 6, 1 + o));
  return d.toISOString().slice(0, 10);
});
const stamp = fc.integer({ min: 0, max: 5_000_000 }).map(
  (s) => new Date(Date.UTC(2026, 6, 1) + s * 1000).toISOString().replace("Z", "+00:00").replace(".000", ""),
);
const weight = fc.integer({ min: 300, max: 2500 }).map((i) => i / 10);
const entries = fc.uniqueArray(
  fc.record({ day: isoDay, weight_kg: weight, saved_at: stamp, entry_ms: fc.constantFrom(null, 1200, 4300) }),
  { selector: (e) => e.day, maxLength: 20 },
);
const events = fc.array(
  fc.record({
    ts: stamp,
    name: fc.constantFrom("entry.saved", "home.graph.shown", "trend.study.opened"),
    payload: fc.constantFrom({}, { date: "2026-07-21", entry_ms: null, backdated: true }),
  }),
  { maxLength: 10 },
);
const documents = fc.record({ format_version: fc.constant(FORMAT_VERSION), entries, events });

describe("merge properties", () => {
  test("commutative", () => {
    fc.assert(fc.property(documents, documents, (a, b) => {
      expect(merge(a, b)).toEqual(merge(b, a));
    }));
  });
  test("associative", () => {
    fc.assert(fc.property(documents, documents, documents, (a, b, c) => {
      expect(merge(merge(a, b), c)).toEqual(merge(a, merge(b, c)));
    }));
  });
  test("idempotent", () => {
    fc.assert(fc.property(documents, documents, (a, b) => {
      const once = merge(a, b);
      expect(merge(once, b)).toEqual(once);
      expect(merge(once, once)).toEqual(once);
    }));
  });
  test("no entry day and no event is ever lost", () => {
    fc.assert(fc.property(documents, documents, (a, b) => {
      const merged = merge(a, b);
      const days = new Set(merged.entries.map((e) => e.day));
      for (const e of [...a.entries, ...b.entries]) expect(days.has(e.day)).toBe(true);
      expect(merged.events.length).toBeGreaterThanOrEqual(Math.max(a.events.length, b.events.length));
    }));
  });
  test("per day, the entry with the later save timestamp wins", () => {
    fc.assert(fc.property(documents, documents, (a, b) => {
      for (const winner of merge(a, b).entries) {
        for (const candidate of [...a.entries, ...b.entries].filter((e) => e.day === winner.day)) {
          expect(Date.parse(winner.saved_at)).toBeGreaterThanOrEqual(Date.parse(candidate.saved_at));
        }
      }
    }));
  });
});

describe("parseDocument refuses what it cannot trust, accepts the rest", () => {
  test("a well-formed document round-trips", () => {
    const original = doc(
      [entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00", 4200)],
      [event("2026-07-21T06:45:00+00:00", "entry.saved", { date: "2026-07-21", entry_ms: 4200, backdated: false })],
    );
    expect(parseDocument(JSON.parse(JSON.stringify(original)))).toEqual({ ok: true, document: original });
  });
  test("an entry without entry_ms is read as untimed", () => {
    const parsed = parseDocument({ format_version: 1, entries: [{ day: "2026-07-21", weight_kg: 82.4, saved_at: "2026-07-21T06:45:00+00:00" }], events: [] });
    expect(parsed).toEqual({ ok: true, document: doc([entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00")]) });
  });
  test.each([
    ["not an object", "hello", "not_a_document"],
    ["an array", [], "not_a_document"],
    ["no format version", { entries: [], events: [] }, "not_a_document"],
    ["a newer format", { format_version: 2, entries: [], events: [] }, "newer_format"],
    ["an older unknown format", { format_version: 0, entries: [], events: [] }, "not_a_document"],
    ["entries not a list", { format_version: 1, entries: {}, events: [] }, "malformed"],
    ["a bad day", { format_version: 1, entries: [{ day: "2026-7-1", weight_kg: 82.4, saved_at: "x" }], events: [] }, "malformed"],
    ["a non-number weight", { format_version: 1, entries: [{ day: "2026-07-01", weight_kg: "82.4", saved_at: "x" }], events: [] }, "malformed"],
    ["an out-of-range weight", { format_version: 1, entries: [{ day: "2026-07-01", weight_kg: 1e9, saved_at: "x" }], events: [] }, "malformed"],
    ["two entries for one day", { format_version: 1, entries: [{ day: "2026-07-01", weight_kg: 82.4, saved_at: "x" }, { day: "2026-07-01", weight_kg: 82.5, saved_at: "y" }], events: [] }, "malformed"],
    ["a non-string saved_at", { format_version: 1, entries: [{ day: "2026-07-01", weight_kg: 82.4, saved_at: 5 }], events: [] }, "malformed"],
    ["an event without a name", { format_version: 1, entries: [], events: [{ ts: "2026-07-01T00:00:00+00:00", payload: {} }] }, "malformed"],
    ["an event with a list payload", { format_version: 1, entries: [], events: [{ ts: "2026-07-01T00:00:00+00:00", name: "entry.saved", payload: [] }] }, "malformed"],
  ])("refuses %s", (_label, raw, problem) => {
    expect(parseDocument(raw)).toEqual({ ok: false, problem });
  });
  test("the empty document is a valid document", () => {
    expect(parseDocument(JSON.parse(JSON.stringify(emptyDocument())))).toEqual({ ok: true, document: emptyDocument() });
  });
});
