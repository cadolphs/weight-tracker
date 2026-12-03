import { describe, expect, test } from "vitest";
import { trailGolden } from "../goldens";
import { kpiReport, parseStudySignal, speedSummary, EVENT_NAMES } from "../../../app/core/trail";
import { Q_KG2 } from "../../../app/core/trend";

const golden = trailGolden();

describe("kpi_report (ADR-015) over the golden trail", () => {
  test.each(golden.reports)("framed on $today", ({ today, report }) => {
    expect(kpiReport(golden.events, today)).toEqual(report);
  });
  test("order never matters", () => {
    const shuffled = [...golden.events].reverse();
    expect(kpiReport(shuffled, "2026-07-21")).toEqual(golden.reports[0]!.report);
  });
});

describe("speed_summary", () => {
  test.each(golden.speed_summaries)("$samples", ({ samples, summary }) => {
    expect(speedSummary(samples)).toEqual(summary);
  });
});

describe("parse_study_signal (the vocabulary gate)", () => {
  test.each(golden.study_signals)("$body", ({ body, signal }) => {
    expect(parseStudySignal(body)).toEqual(signal);
  });
});

test("the trail speaks exactly the shipped event names", () => {
  expect([...EVENT_NAMES].sort()).toEqual([
    "entry.saved",
    "home.graph.shown",
    "trend.glance.shown",
    "trend.study.interaction",
    "trend.study.opened",
    "trend.view.opened",
  ]);
});

test("the process-noise constant is the Python double", () => {
  expect(Q_KG2).toBe(0.0022222222222222227);
});
