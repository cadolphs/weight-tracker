import { describe, expect, test } from "vitest";
import { applySave, type SaveRequest } from "../../../app/core/save";
import { emptyDocument, type Document } from "../../../app/core/document";
import { markEvent } from "../../../app/core/trail-write";
import { kpiReport } from "../../../app/core/trail";

const NOW = "2026-07-21T06:45:00+00:00";
const request = (over: Partial<SaveRequest> = {}): SaveRequest => ({
  weight: "82.4",
  date: "2026-07-21",
  today: "2026-07-21",
  entry_ms: 4200,
  now: NOW,
  ...over,
});

describe("applySave: the save flow as a pure function of the document", () => {
  test("a morning save lands the entry, stamps it, and marks one entry.saved", () => {
    const result = applySave(emptyDocument(), request());
    expect(result.outcome).toBe("saved");
    if (result.outcome !== "saved") return;
    expect(result.confirmation).toBe("Saved: 82.4 kg — Tue 21 Jul");
    expect(result.document.entries).toEqual([
      { day: "2026-07-21", weight_kg: 82.4, saved_at: NOW, entry_ms: 4200 },
    ]);
    expect(result.document.events).toEqual([
      { ts: NOW, name: "entry.saved", payload: { date: "2026-07-21", entry_ms: 4200, backdated: false } },
    ]);
  });

  test("re-saving a day replaces rather than duplicates", () => {
    const first = applySave(emptyDocument(), request());
    if (first.outcome !== "saved") throw new Error("expected a save");
    const second = applySave(first.document, request({ weight: "82.1", now: "2026-07-21T07:00:00+00:00" }));
    if (second.outcome !== "saved") throw new Error("expected a save");
    expect(second.document.entries).toEqual([
      { day: "2026-07-21", weight_kg: 82.1, saved_at: "2026-07-21T07:00:00+00:00", entry_ms: 4200 },
    ]);
    expect(second.document.events).toHaveLength(2);
  });

  test("a backdated save carries no timing and is marked as a repair", () => {
    const result = applySave(emptyDocument(), request({ date: "2026-07-19", entry_ms: 22000 }));
    if (result.outcome !== "saved") throw new Error("expected a save");
    expect(result.document.entries[0]!.entry_ms).toBeNull();
    expect(result.document.events[0]!.payload).toEqual({ date: "2026-07-19", entry_ms: null, backdated: true });
    expect(kpiReport(result.document.events, "2026-07-21").backdated_saves_this_week).toBe(1);
    expect(kpiReport(result.document.events, "2026-07-21").speed.sample_count).toBe(0);
  });

  test.each([
    ["824", "out_of_range", "The value must be between 30.0 and 250.0 kg."],
    ["82.45", "bad_precision", "The value is finer than the 0.1 kg scale."],
    ["eighty two", "not_a_weight", "That is not a weight."],
    ["", "missing_value", "A weight is required."],
  ])("a rejected weight %s leaves the document untouched", (weight, reason, message) => {
    const before: Document = emptyDocument();
    const result = applySave(before, request({ weight }));
    expect(result).toEqual({ outcome: "rejected", reason, message, echo: weight });
  });

  test("the future stays closed and an unrecognisable date is refused", () => {
    expect(applySave(emptyDocument(), request({ date: "2026-07-25" }))).toMatchObject({ outcome: "rejected", reason: "future_date" });
    expect(applySave(emptyDocument(), request({ date: "someday" }))).toMatchObject({ outcome: "rejected", reason: "bad_date" });
  });

  test("the weight is judged before the date", () => {
    expect(applySave(emptyDocument(), request({ weight: "824", date: "someday" }))).toMatchObject({ reason: "out_of_range" });
  });

  test("entries stay sorted by day whichever order they were saved in", () => {
    const a = applySave(emptyDocument(), request({ date: "2026-07-21" }));
    if (a.outcome !== "saved") throw new Error();
    const b = applySave(a.document, request({ date: "2026-07-19" }));
    if (b.outcome !== "saved") throw new Error();
    expect(b.document.entries.map((e) => e.day)).toEqual(["2026-07-19", "2026-07-21"]);
  });
});

describe("markEvent: the trail's one write entry point", () => {
  test("appends one stamped row with the payload, or {} without one", () => {
    const marked = markEvent(markEvent(emptyDocument(), "home.graph.shown", NOW), "trend.glance.shown", NOW);
    expect(marked.events).toEqual([
      { ts: NOW, name: "home.graph.shown", payload: {} },
      { ts: NOW, name: "trend.glance.shown", payload: {} },
    ]);
  });
});
