// Settings: where the record lives, export, import (merged by the pure
// merge), the KPI report link. No replica yet (slice 1).
import { parseDocument, type DocumentProblem } from "../core/document";
import { merge } from "../core/merge";
import { deviceLocalDay } from "../shell/clock";
import { composeApp } from "../shell/composition";
import { downloadDocument, readJsonFile } from "../shell/files";
import { isStoragePersisted } from "../shell/working-copy";

const app = composeApp();
const exportButton = document.getElementById("export-document") as HTMLButtonElement;
const importInput = document.getElementById("import-document") as HTMLInputElement;
const importFeedback = document.getElementById("import-feedback")!;
const storageState = document.getElementById("storage-state")!;
const recordSummary = document.getElementById("record-summary")!;

const REFUSALS: Record<DocumentProblem, string> = {
  not_a_document: "That file is not a weight-tracker document. Nothing was changed.",
  newer_format: "That document was written by a newer version of the app. Nothing was changed.",
  malformed: "That document is damaged and cannot be read. Nothing was changed.",
};

function describeRecord(count: number): string {
  return count === 1 ? "1 entry" : `${count} entries`;
}

async function refreshSummary(): Promise<void> {
  const document = await app.workingCopy.read();
  recordSummary.textContent = `This browser holds ${describeRecord(document.entries.length)}.`;
  storageState.textContent = (await isStoragePersisted())
    ? "The browser has agreed to keep it."
    : "The browser has not yet promised to keep it; it may be cleared with site data.";
}

async function exportDocument(): Promise<void> {
  downloadDocument(await app.workingCopy.read(), deviceLocalDay(app.clock));
}

async function importDocument(): Promise<void> {
  const file = importInput.files?.[0];
  if (file === undefined) return;
  importFeedback.hidden = false;
  const raw = await readJsonFile(file);
  const parsed = parseDocument(raw);
  if (!parsed.ok) {
    importFeedback.textContent = REFUSALS[parsed.problem];
    importInput.value = "";
    return;
  }
  const held = await app.workingCopy.read();
  const merged = merge(held, parsed.document);
  await app.workingCopy.write(merged);
  const added = merged.entries.length - held.entries.length;
  importFeedback.textContent = `Imported ${describeRecord(parsed.document.entries.length)}; the record now holds ${describeRecord(merged.entries.length)} (${added} new).`;
  importInput.value = "";
  await refreshSummary();
}

exportButton.addEventListener("click", () => void exportDocument());
importInput.addEventListener("change", () => void importDocument());
void refreshSummary().then(() => {
  document.documentElement.dataset["ready"] = "true";
});
