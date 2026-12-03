import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { FORMAT_VERSION, type Document } from "../../../app/core/document";
import { merge } from "../../../app/core/merge";
import { reconcile } from "../../../app/core/sync";
import type { Entry } from "../../../app/core/types";

const entry = (day: string, kg: number, savedAt: string): Entry => ({ day, weight_kg: kg, saved_at: savedAt, entry_ms: null });
const doc = (entries: Entry[]): Document => ({ format_version: FORMAT_VERSION, entries, events: [] });

describe("reconcile(working copy, what the replica held) (ADR-016 sync)", () => {
  test("a replica with no file yet yields the working copy to write back", () => {
    const held = doc([entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00")]);
    expect(reconcile(held, { kind: "missing" })).toEqual({ outcome: "merged", document: held, replicaUpToDate: false });
  });

  test("a readable replica is merged: per day the later save wins, no entry lost", () => {
    const held = doc([entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00")]);
    const replica = {
      format_version: 1,
      entries: [
        { day: "2026-07-21", weight_kg: 82.1, saved_at: "2026-07-21T19:02:00+00:00", entry_ms: null },
        { day: "2026-07-19", weight_kg: 82.6, saved_at: "2026-07-19T06:45:00+00:00", entry_ms: null },
      ],
      events: [],
    };
    const outcome = reconcile(held, { kind: "content", raw: replica });
    expect(outcome).toMatchObject({ outcome: "merged", replicaUpToDate: false });
    expect(outcome.outcome === "merged" && outcome.document.entries).toEqual([
      entry("2026-07-19", 82.6, "2026-07-19T06:45:00+00:00"),
      entry("2026-07-21", 82.1, "2026-07-21T19:02:00+00:00"),
    ]);
  });

  test("a replica already holding the merged document needs no write", () => {
    const held = doc([entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00")]);
    const same = { format_version: 1, entries: [{ saved_at: "2026-07-21T06:45:00+00:00", day: "2026-07-21", weight_kg: 82.4, entry_ms: null }], events: [] };
    expect(reconcile(held, { kind: "content", raw: same })).toEqual({ outcome: "merged", document: held, replicaUpToDate: true });
    const behind = doc([]);
    expect(reconcile(behind, { kind: "content", raw: same })).toMatchObject({ outcome: "merged", replicaUpToDate: true });
    const ahead = doc([entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00"), entry("2026-07-20", 82.0, "2026-07-20T06:45:00+00:00")]);
    expect(reconcile(ahead, { kind: "content", raw: same })).toMatchObject({ outcome: "merged", replicaUpToDate: false });
  });

  test("a replica file the app cannot trust is refused and nothing is written anywhere", () => {
    const held = doc([entry("2026-07-21", 82.4, "2026-07-21T06:45:00+00:00")]);
    expect(reconcile(held, { kind: "content", raw: { format_version: 2, entries: [], events: [] } })).toEqual({ outcome: "refused", problem: "newer_format" });
    expect(reconcile(held, { kind: "content", raw: "not a document" })).toEqual({ outcome: "refused", problem: "not_a_document" });
    expect(reconcile(held, { kind: "content", raw: { format_version: 1, entries: [{ day: "x" }], events: [] } })).toEqual({ outcome: "refused", problem: "malformed" });
  });

  test("property: the reconciled document is exactly the pure merge of both sides", () => {
    const stamp = fc.integer({ min: 0, max: 48 }).map((h) => `2026-07-${String(10 + Math.floor(h / 24)).padStart(2, "0")}T${String(h % 24).padStart(2, "0")}:00:00+00:00`);
    const entries = fc.uniqueArray(fc.record({ day: fc.constantFrom("2026-07-19", "2026-07-20", "2026-07-21"), weight_kg: fc.integer({ min: 800, max: 840 }).map((i) => i / 10), saved_at: stamp, entry_ms: fc.constant(null) }), { selector: (e) => e.day, maxLength: 3 });
    fc.assert(
      fc.property(entries, entries, (a, b) => {
        const outcome = reconcile(doc(a), { kind: "content", raw: doc(b) });
        const expected = merge(doc(a), doc(b));
        expect(outcome).toEqual({ outcome: "merged", document: expected, replicaUpToDate: JSON.stringify(expected) === JSON.stringify(doc(b)) });
      }),
    );
  });
});
