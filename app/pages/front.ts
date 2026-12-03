// The front page: the morning picture above the entry form, the glance line,
// the dated entry row with its one hint, the recent list below. Every read is
// the working copy; every save is the pure save flow written back once.
import { addDays } from "../core/days";
import type { Document } from "../core/document";
import type { Picture } from "../core/picture";
import { applySave } from "../core/save";
import { markEvent } from "../core/trail-write";
import type { StudySignal } from "../core/trail";
import { canonicalJson } from "../core/merge";
import { glanceDisplayText, hintFor } from "../core/views";
import { deviceLocalDay, stampNow } from "../shell/clock";
import { composeApp, registerServiceWorker } from "../shell/composition";
import { graphControls, mountGraphSurface, type GraphSurface } from "../shell/graph-surface";
import { syncOnce } from "../shell/sync";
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

async function noteStudy(signal: StudySignal): Promise<void> {
  workingCopy = markEvent(workingCopy, "trend.study.interaction", stampNow(app.clock), signal);
  await app.workingCopy.write(workingCopy);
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
  graph = mountGraphSurface(section, { entries: () => workingCopy.entries, picture: () => picture, today }, (signal) => void noteStudy(signal));
}

/** The front page's own trail decisions (ADR-009): an ambient graph delivery
 * when the record has entries, a glance delivery when a glance exists. */
function markAmbientDeliveries(): boolean {
  let marked = false;
  if (workingCopy.entries.length > 0) {
    workingCopy = markEvent(workingCopy, "home.graph.shown", stampNow(app.clock));
    marked = true;
  }
  if (picture.glance !== null) {
    workingCopy = markEvent(workingCopy, "trend.glance.shown", stampNow(app.clock));
    marked = true;
  }
  return marked;
}

async function save(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  const outcome = applySave(workingCopy, {
    weight: weightInput.value,
    date: dateInput.value || today(),
    today: today(),
    entry_ms: Math.round(performance.now()),
    now: stampNow(app.clock),
  });
  feedback.hidden = false;
  if (outcome.outcome === "saved") {
    const firstSave = workingCopy.entries.length === 0;
    workingCopy = outcome.document;
    picture = app.pictureOrDegrade(workingCopy.entries);
    if (picture.glance !== null) workingCopy = markEvent(workingCopy, "trend.glance.shown", stampNow(app.clock));
    await app.workingCopy.write(workingCopy);
    if (firstSave) void requestPersistentStorage();
    feedback.textContent = outcome.confirmation;
    refreshGlance();
    refreshRecentList();
    refreshDateRowBound();
    mountGraphIfRecorded();
    graph?.repaint();
    weightInput.value = "";
    dateInput.value = today();
    paintHint();
    void syncWithReplica();
  } else {
    feedback.textContent = outcome.message;
    weightInput.value = outcome.echo;
  }
  weightInput.focus();
}

/** Repaint everything the picture feeds after the working copy changed
 * under the page (a sync brought entries from the replica). */
function repaintFromWorkingCopy(): void {
  picture = app.pictureOrDegrade(workingCopy.entries);
  refreshGlance();
  refreshRecentList();
  refreshDateRowBound();
  mountGraphIfRecorded();
  graph?.repaint();
  paintHint();
}

// ---- sync with the replica (ADR-016): on open, after each save, on coming
// back online. Never awaited by a save; never blocks the morning entry. One
// sync at a time, the next queued behind it.
let syncing: Promise<void> = Promise.resolve();
function syncWithReplica(): Promise<void> {
  const replica = app.replica();
  if (replica === null) return Promise.resolve();
  syncing = syncing.then(async () => {
    const outcome = await syncOnce({ clock: app.clock, workingCopy: app.workingCopy, replica, inMemory: workingCopy });
    if (outcome.document !== null && canonicalJson(outcome.document) !== canonicalJson(workingCopy)) {
      workingCopy = outcome.document;
      repaintFromWorkingCopy();
    }
  });
  return syncing;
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
  workingCopy = await app.workingCopy.read();
  picture = app.pictureOrDegrade(workingCopy.entries);
  if (markAmbientDeliveries()) await app.workingCopy.write(workingCopy);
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
  window.addEventListener("online", () => void syncWithReplica());
  document.documentElement.dataset["ready"] = "true";
  registerServiceWorker();
  void syncWithReplica();
}

void boot();
