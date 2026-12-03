// The History page: the full-control graph on top and the COMPLETE record
// beneath it, newest first. Opening it is deliberate study (ADR-009).
import { markEvent } from "../core/trail-write";
import type { StudySignal } from "../core/trail";
import { parseTimeScale, parseViewMode } from "../core/types";
import { deviceLocalDay, stampNow } from "../shell/clock";
import { composeApp } from "../shell/composition";
import { graphControls, mountGraphSurface } from "../shell/graph-surface";
import { entriesTable, newestFirst } from "../shell/tables";

const app = composeApp();
const page = document.getElementById("graph-page")!;
const emptyInvite = document.getElementById("empty-invite");

async function boot(): Promise<void> {
  let workingCopy = await app.workingCopy.read();
  const picture = app.pictureOrDegrade(workingCopy.entries);
  workingCopy = markEvent(workingCopy, "trend.study.opened", stampNow(app.clock));
  await app.workingCopy.write(workingCopy);

  const params = new URLSearchParams(location.search);
  page.dataset["view"] = parseViewMode(params.get("view") ?? "") ?? "trend";
  page.dataset["scale"] = parseTimeScale(params.get("scale") ?? "") ?? "3M";
  page.querySelector("h1")!.after(graphControls());

  const recorded = newestFirst(workingCopy.entries);
  if (recorded.length > 0) {
    const heading = document.createElement("h2");
    heading.textContent = "Complete record";
    const table = entriesTable("history-entries", "Complete record", recorded, picture);
    emptyInvite!.before(heading, table);
  }

  const noteStudy = async (signal: StudySignal) => {
    workingCopy = markEvent(workingCopy, "trend.study.interaction", stampNow(app.clock), signal);
    await app.workingCopy.write(workingCopy);
  };
  mountGraphSurface(
    page,
    { entries: () => workingCopy.entries, picture: () => picture, today: () => deviceLocalDay(app.clock) },
    (signal) => void noteStudy(signal),
    emptyInvite,
  );
  document.documentElement.dataset["ready"] = "true";
}

void boot();
