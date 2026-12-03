// The shared lens/scale surface driving both the front page's #home-graph and
// the History page's #graph-page (ADR-008 parity by construction). Data now
// comes from the picture on the device instead of two fetches; the honest
// axis rides beside each windowed series exactly as the routes served it.
import { yAxisRange } from "../core/axis";
import type { IsoDay } from "../core/days";
import type { Picture } from "../core/picture";
import { windowedSeries } from "../core/trend";
import { entriesInWindow, parseTimeScale, parseViewMode, type Entry, type TimeScale, type ViewMode } from "../core/types";
import type { Document } from "../core/document";
import { parseStudySignal, type StudySignal } from "../core/trail";
import { markEvent } from "../core/trail-write";
import { type Clock, stampNow } from "./clock";
import { Chart } from "./chart";

export interface GraphSource {
  entries(): readonly Entry[];
  picture(): Picture;
  today(): IsoDay;
}

export interface GraphSurface {
  showView(view: ViewMode): void;
  showGraph(scale: TimeScale): void;
  repaint(): void;
}

/** The one trail decision both surfaces' pages share (ADR-009): a deliberate
 * study interaction, as a step on the working copy. */
export function studyInteraction(clock: Clock, signal: StudySignal): (held: Document) => Document {
  return (held) => markEvent(held, "trend.study.interaction", stampNow(clock), signal);
}

export const SCALE_LABELS: Record<TimeScale, string> = { "1W": "1W", "1M": "1M", "3M": "3M", "6M": "6M", "1Y": "1Y", ALL: "All" };

/** The mount's controls and chart host, as both pages render them. */
export function graphControls(): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const lenses = document.createElement("nav");
  lenses.id = "view-toggle";
  lenses.setAttribute("aria-label", "Graph lens");
  for (const [lens, label] of [["trend", "Trend"], ["raw", "Raw"]] as const) {
    const button = document.createElement("button");
    button.dataset["lens"] = lens;
    button.textContent = label;
    lenses.appendChild(button);
  }
  const scales = document.createElement("nav");
  scales.id = "scale-picker";
  scales.setAttribute("aria-label", "Time scale");
  for (const [scale, label] of Object.entries(SCALE_LABELS)) {
    const button = document.createElement("button");
    button.dataset["window"] = scale;
    button.textContent = label;
    scales.appendChild(button);
  }
  const host = document.createElement("div");
  host.id = "chart";
  fragment.append(lenses, scales, host);
  return fragment;
}

/** Mount the engine on a page element carrying data-view / data-scale.
 * `onDeliberateStudy` receives only signals that passed the vocabulary gate
 * and only for explicit taps -- never for the first render or a repaint. */
export function mountGraphSurface(
  page: HTMLElement,
  source: GraphSource,
  onDeliberateStudy: (signal: StudySignal) => void,
  emptyInvite: HTMLElement | null = null,
): GraphSurface {
  const surface = page.id === "home-graph" ? "home" : "history";
  const chart = new Chart(page.querySelector<HTMLElement>("#chart")!);

  function reflectPressedState(selector: string, isSelected: (button: HTMLElement) => boolean): void {
    for (const button of page.querySelectorAll<HTMLElement>(selector)) {
      button.setAttribute("aria-pressed", String(isSelected(button)));
    }
  }

  function showInvite(inviting: boolean): void {
    if (emptyInvite !== null) emptyInvite.hidden = !inviting;
  }

  /** What the chart currently plots, written on the mount so the page itself
   * says what it shows (the wire the routes used to serve, now observable). */
  function notePlotted(days: readonly string[], values: readonly number[], axis: ReturnType<typeof yAxisRange>): void {
    page.dataset["plotted"] = JSON.stringify({
      view: page.dataset["view"],
      scale: page.dataset["scale"],
      days,
      values,
      y_range: axis === null ? null : [axis.lo_kg, axis.hi_kg],
    });
  }

  function showRaw(scale: TimeScale): void {
    const all = source.entries();
    const shown = entriesInWindow(all, scale, source.today());
    showInvite(all.length === 0);
    const axis = yAxisRange(shown.map((e) => e.weight_kg));
    notePlotted(shown.map((e) => e.day), shown.map((e) => e.weight_kg), axis);
    if (shown.length === 0) return chart.clear();
    chart.renderRaw(shown, axis);
  }

  function showTrend(scale: TimeScale): void {
    const shown = windowedSeries(source.picture().series, scale, source.today());
    showInvite(shown.length === 0);
    const axis = yAxisRange(shown.map((p) => p.trend_kg));
    notePlotted(shown.map((p) => p.day), shown.map((p) => p.trend_kg), axis);
    if (shown.length === 0) return chart.clear();
    chart.renderTrend(shown, axis);
  }

  function showGraph(scale: TimeScale): void {
    page.dataset["scale"] = scale;
    reflectPressedState("#scale-picker button", (button) => button.dataset["window"] === scale);
    if (page.dataset["view"] === "trend") showTrend(scale);
    else showRaw(scale);
  }

  function showView(view: ViewMode): void {
    page.dataset["view"] = view;
    reflectPressedState("#view-toggle button", (button) => button.dataset["lens"] === view);
    showGraph(parseTimeScale(page.dataset["scale"] ?? "") ?? "3M");
  }

  function noteDeliberateStudy(control: string, value: string): void {
    const signal = parseStudySignal({ surface, control, value });
    if (signal !== null) onDeliberateStudy(signal);
  }

  for (const button of page.querySelectorAll<HTMLElement>("#scale-picker button")) {
    button.addEventListener("click", () => {
      const scale = parseTimeScale(button.dataset["window"] ?? "");
      if (scale === null) return;
      noteDeliberateStudy("scale", scale);
      showGraph(scale);
    });
  }
  for (const button of page.querySelectorAll<HTMLElement>("#view-toggle button")) {
    button.addEventListener("click", () => {
      const lens = parseViewMode(button.dataset["lens"] ?? "");
      if (lens === null) return;
      noteDeliberateStudy("lens", lens);
      showView(lens);
    });
  }
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => repaint());

  function repaint(): void {
    try {
      showGraph(parseTimeScale(page.dataset["scale"] ?? "") ?? "3M");
    } catch {
      chart.clear();
    }
  }

  showView(parseViewMode(page.dataset["view"] ?? "") ?? "trend");
  return { showView, showGraph, repaint };
}
