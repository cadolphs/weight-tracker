// The KPI report, derived on the device from the trail in the document
// (ADR-015) and framed on the device's own day.
import { kpiReport } from "../core/trail";
import { deviceLocalDay } from "../shell/clock";
import { composeApp } from "../shell/composition";

const app = composeApp();

const LABELS: Record<string, string> = {
  entry_logged_count: "Entries logged (all time)",
  trend_view_opened_count: "Trend views opened (historical)",
  trend_glance_shown_count: "Glances shown this week",
  trend_views_this_week: "Trend views this week (historical)",
  trend_study_this_week: "Deliberate graph study this week",
  home_graph_shown_this_week: "Morning pictures shown this week",
  backdated_saves_this_week: "Repairs this week",
};

async function boot(): Promise<void> {
  const workingCopy = await app.workingCopy.read();
  const today = deviceLocalDay(app.clock);
  const report = kpiReport(workingCopy.events, today);
  const list = document.getElementById("kpi-counters")!;
  for (const [key, label] of Object.entries(LABELS)) {
    const term = document.createElement("dt");
    term.textContent = label;
    const value = document.createElement("dd");
    value.textContent = String(report[key as keyof typeof report]);
    list.append(term, value);
  }
  const speed = document.getElementById("kpi-speed")!;
  speed.textContent =
    report.speed.sample_count === 0
      ? "No timed mornings yet."
      : `Median ${report.speed.median_ms} ms, worst-case-but-one ${report.speed.p90_ms} ms over ${report.speed.sample_count} timed mornings.`;
  document.getElementById("kpi-week")!.textContent = `Week framed on ${today}.`;
  document.getElementById("kpi-json")!.textContent = JSON.stringify(report, null, 1);
  document.documentElement.dataset["ready"] = "true";
}

void boot();
