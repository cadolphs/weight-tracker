// The front page: the morning picture above the entry form, the glance line,
// the dated entry row with its one hint, the recent list below. Every read is
// the working copy; every change is one atomic step on it (a save is the pure
// save flow applied inside that step), and the page holds what the step
// returned until the next step or the next sync.
import { addDays } from "../core/days";
import type { Document } from "../core/document";
import { canonicalJson } from "../core/merge";
import type { Picture } from "../core/picture";
import { applySave, type SaveOutcome, type SaveRequest } from "../core/save";
import { markEvent } from "../core/trail-write";
import { glanceDisplayText, hintFor } from "../core/views";
import { deviceLocalDay, stampNow } from "../shell/clock";
import { composeApp, registerServiceWorker } from "../shell/composition";
import { graphControls, mountGraphSurface, studyInteraction, type GraphSurface } from "../shell/graph-surface";
import { keepInSync, type Syncing } from "../shell/keep-in-sync";
import { entriesTable } from "../shell/tables";
import { requestPersistentStorage } from "../shell/working-copy";

const app = composeApp();
const today = () => deviceLocalDay(app.clock);

const main = document.querySelector("main")!;
const entryForm = document.querySelector("form")!;
const dateInput = document.getElementById("entry-date") as HTMLInputElement;
const weightInput = document.getElementById("weight") as HTMLInputElement;
const entryHint = document.getElementById("entry-hint")!;
const feedback = document.getElementById("save-feedback")!;

let workingCopy: Document;
let picture: Picture;
let graph: GraphSurface | null = null;
let syncing: Syncing;

/** Change the working copy by one pure step and hold what it now holds. */
async function hold(step: (held: Document) => Document): Promise<void> {
  workingCopy = await app.workingCopy.update(step);
}

function paintHint(): void {
  const line = hintFor(dateInput.value, today(), picture.record_weights, (day) => addDays(day, -1));
  entryHint.textContent = line === null ? "" : line;
}

let framedDay: string | null = null;
function frameDateRowOnDeviceDay(): void {
  const day = today();
  dateInput.value = day;
  dateInput.max = day;
  framedDay = day;
}

function reframeIfTheDeviceDayMovedOn(): void {
  if (document.visibilityState !== "visible" || today() === framedDay) return;
  frameDateRowOnDeviceDay();
  paintHint();
}

function refreshGlance(): void {
  let glanceLine = document.getElementById("trend-glance");
  if (picture.glance === null) {
    glanceLine?.remove();
    return;
  }
  if (!glanceLine) {
    glanceLine = document.createElement("p");
    glanceLine.id = "trend-glance";
    const anchor = document.getElementById("home-graph") ?? entryForm;
    main.insertBefore(glanceLine, anchor);
  }
  glanceLine.textContent = glanceDisplayText(picture.glance);
}

function refreshRecentList(): void {
  document.getElementById("recent-entries")?.remove();
  if (picture.recent_head.length === 0) return;
  entryForm.insertAdjacentElement("afterend", entriesTable("recent-entries", "Recent entries", picture.recent_head, picture));
}

function refreshDateRowBound(): void {
  if (picture.earliest_pickable_day === null) dateInput.removeAttribute("min");
  else dateInput.min = picture.earliest_pickable_day;
}

function mountGraphIfRecorded(): void {
  if (graph !== null || workingCopy.entries.length === 0) return;
  const section = document.createElement("section");
  section.id = "home-graph";
  section.dataset["view"] = "trend";
  section.dataset["scale"] = "3M";
  section.setAttribute("aria-label", "Weight trend");
  section.appendChild(graphControls());
  main.insertBefore(section, document.getElementById("trend-glance")?.nextSibling ?? entryForm);
  graph = mountGraphSurface(
    section,
    { entries: () => workingCopy.entries, picture: () => picture, today },
    (signal) => void hold(studyInteraction(app.clock, signal)),
  );
}

/** Repaint everything the picture feeds, after `picture` was derived from
 * what the page now holds (a save, or a sync that brought entries). */
function repaint(): void {
  refreshGlance();
  refreshRecentList();
  refreshDateRowBound();
  mountGraphIfRecorded();
  graph?.repaint();
  paintHint();
}

/** The front page's own trail decisions (ADR-009): an ambient graph delivery
 * when the record has entries, a glance delivery when a glance exists. */
function markAmbientDeliveries(held: Document): Document {
  let marked = held;
  if (held.entries.length > 0) marked = markEvent(marked, "home.graph.shown", stampNow(app.clock));
  if (picture.glance !== null) marked = markEvent(marked, "trend.glance.shown", stampNow(app.clock));
  return marked;
}

async function save(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const request: SaveRequest = {
    weight: weightInput.value,
    date: dateInput.value || today(),
    today: today(),
    entry_ms: Math.round(performance.now()),
    now: stampNow(app.clock),
  };
  let outcome: SaveOutcome | undefined;
  let firstSave = false;
  await hold((held) => {
    outcome = applySave(held, request);
    if (outcome.outcome !== "saved") return held;
    firstSave = held.entries.length === 0;
    picture = app.pictureOrDegrade(outcome.document.entries);
    return picture.glance === null ? outcome.document : markEvent(outcome.document, "trend.glance.shown", stampNow(app.clock));
  });
  if (outcome === undefined) throw new Error("the working copy ran no step");
  feedback.hidden = false;
  if (outcome.outcome === "saved") {
    if (firstSave) void requestPersistentStorage();
    feedback.textContent = outcome.confirmation;
    weightInput.value = "";
    dateInput.value = today();
    repaint();
    void syncing.sync();
  } else {
    feedback.textContent = outcome.message;
    weightInput.value = outcome.echo;
  }
  weightInput.focus();
}

/** A sync may have changed the working copy under the page: re-read it and
 * repaint when it did. */
async function takeUpWhatSyncBrought(): Promise<void> {
  const fresh = await app.workingCopy.read();
  if (canonicalJson(fresh) === canonicalJson(workingCopy)) return;
  workingCopy = fresh;
  picture = app.pictureOrDegrade(fresh.entries);
  repaint();
}

/** The no-replica disclosure (ADR-016) gives way to where the record lives
 * once a replica is attached. */
function sayWhereTheRecordLives(): void {
  const disclosure = document.getElementById("replica-disclosure");
  const replica = app.replica();
  if (disclosure === null || replica === null) return;
  disclosure.textContent = `Your record and its trail live in this browser and in your ${replica.name}. Nothing the makers of this app operate ever holds them.`;
}

function showInstallNudgeOnIphone(): void {
  const nudge = document.getElementById("install-nudge");
  if (nudge === null) return;
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = matchMedia("(display-mode: standalone)").matches || "standalone" in navigator;
  nudge.hidden = !(iphone && !standalone);
}

async function boot(): Promise<void> {
  await hold((held) => {
    picture = app.pictureOrDegrade(held.entries);
    return markAmbientDeliveries(held);
  });
  refreshGlance();
  mountGraphIfRecorded();
  refreshRecentList();
  refreshDateRowBound();
  frameDateRowOnDeviceDay();
  dateInput.addEventListener("change", paintHint);
  paintHint();
  document.addEventListener("visibilitychange", reframeIfTheDeviceDayMovedOn);
  window.addEventListener("pageshow", reframeIfTheDeviceDayMovedOn);
  entryForm.addEventListener("submit", (event) => void save(event));
  showInstallNudgeOnIphone();
  sayWhereTheRecordLives();
  document.documentElement.dataset["ready"] = "true";
  registerServiceWorker();
  syncing = keepInSync(app, takeUpWhatSyncBrought);
}

void boot();
