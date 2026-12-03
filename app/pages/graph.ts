// The History page: the full-control graph on top and the COMPLETE record
// beneath it, newest first. Opening it is deliberate study (ADR-009). The
// page syncs on open like every page that reads the working copy.
import type { Document } from "../core/document";
import { canonicalJson } from "../core/merge";
import type { Picture } from "../core/picture";
import { markEvent } from "../core/trail-write";
import { parseTimeScale, parseViewMode } from "../core/types";
import { deviceLocalDay, stampNow } from "../shell/clock";
import { composeApp } from "../shell/composition";
import { graphControls, mountGraphSurface, studyInteraction } from "../shell/graph-surface";
import { keepInSync } from "../shell/keep-in-sync";
import { entriesTable, newestFirst } from "../shell/tables";

const app = composeApp();
const page = document.getElementById("graph-page")!;
const emptyInvite = document.getElementById("empty-invite")!;

let workingCopy: Document;
let picture: Picture;

/** Change the working copy by one pure step and hold what it now holds. */
async function hold(step: (held: Document) => Document): Promise<void> {
  workingCopy = await app.workingCopy.update(step);
}

function renderRecord(): void {
  document.getElementById("history-heading")?.remove();
  document.getElementById("history-entries")?.remove();
  const recorded = newestFirst(workingCopy.entries);
  if (recorded.length === 0) return;
  const heading = document.createElement("h2");
  heading.id = "history-heading";
  heading.textContent = "Complete record";
  emptyInvite.before(heading, entriesTable("history-entries", "Complete record", recorded, picture));
}

async function boot(): Promise<void> {
  await hold((held) => {
    picture = app.pictureOrDegrade(held.entries);
    return markEvent(held, "trend.study.opened", stampNow(app.clock));
  });

  const params = new URLSearchParams(location.search);
  page.dataset["view"] = parseViewMode(params.get("view") ?? "") ?? "trend";
  page.dataset["scale"] = parseTimeScale(params.get("scale") ?? "") ?? "3M";
  page.querySelector("h1")!.after(graphControls());
  renderRecord();

  const surface = mountGraphSurface(
    page,
    { entries: () => workingCopy.entries, picture: () => picture, today: () => deviceLocalDay(app.clock) },
    (signal) => void hold(studyInteraction(app.clock, signal)),
    emptyInvite,
  );
  document.documentElement.dataset["ready"] = "true";

  keepInSync(app, async () => {
    const fresh = await app.workingCopy.read();
    if (canonicalJson(fresh) === canonicalJson(workingCopy)) return;
    workingCopy = fresh;
    picture = app.pictureOrDegrade(fresh.entries);
    renderRecord();
    surface.repaint();
  });
}

void boot();
